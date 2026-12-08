import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  afterSubmitFailure,
  backoffMs,
  cancelPlan,
  checkoutGate,
  decidePrintPaid,
  defaultBackMessage,
  emailFor,
  gelatoReference,
  hostOrderState,
  isDue,
  itemUpdate,
  lobIdempotencyKey,
  lobSendDate,
  MAX_SUBMIT_ATTEMPTS,
  orderRollupMove,
  piecesToSubmit,
  rollupOrderStatus,
  routePrintEvent,
  sendDateProblem,
  splitGuestsByAddress,
} from "./orderPolicy.js";
import { createLobProvider } from "./providers/lob.js";
import { createGelatoProvider } from "./providers/gelato.js";
import { PrintProviderError } from "./providers/types.js";
import { printVisibleTo, selectProvider } from "./select.js";
import { printCheckoutForm } from "./stripe.js";
import { buildPrintAdminAlert, buildPrintEmail } from "../emails/print.js";

// --- Stripe routing ---------------------------------------------------------

const session = (over: Record<string, unknown> = {}, meta: Record<string, string> = {}) => ({
  type: "checkout.session.completed",
  data: {
    object: {
      id: "cs_1",
      payment_status: "paid",
      payment_intent: "pi_1",
      amount_total: 2490,
      metadata: { app: "rsvpvault", kind: "print", print_order_id: "ord-1", ...meta },
      ...over,
    },
  },
});

test("routePrintEvent: paid checkout routes to print_paid", () => {
  assert.deepEqual(routePrintEvent(session()), {
    kind: "print_paid",
    orderId: "ord-1",
    sessionId: "cs_1",
    paymentIntent: "pi_1",
    amountTotal: 2490,
  });
  assert.equal(routePrintEvent({ ...session(), type: "checkout.session.async_payment_succeeded" }).kind, "print_paid");
});

test("routePrintEvent: unpaid, foreign, other kinds and other events are none", () => {
  assert.equal(routePrintEvent(session({ payment_status: "unpaid" })).kind, "none");
  assert.equal(routePrintEvent(session({}, { app: "advault" })).kind, "none");
  assert.equal(routePrintEvent(session({}, { kind: "upgrade" })).kind, "none");
  assert.equal(routePrintEvent(session({}, { print_order_id: "" })).kind, "none");
  assert.equal(routePrintEvent({ ...session(), type: "charge.refunded" }).kind, "none");
  assert.equal(routePrintEvent({}).kind, "none");
});

test("routePrintEvent: expired session cleans up", () => {
  assert.deepEqual(routePrintEvent({ ...session(), type: "checkout.session.expired" }), { kind: "print_expired", orderId: "ord-1" });
});

test("decidePrintPaid: only pending_payment, amount must match", () => {
  assert.equal(decidePrintPaid({ status: "pending_payment", chargeCents: 2490 }, 2490), "pay");
  assert.equal(decidePrintPaid({ status: "pending_payment", chargeCents: 2490 }, null), "pay");
  assert.equal(decidePrintPaid({ status: "pending_payment", chargeCents: 2490 }, 50), "amount_mismatch");
  // Replays: Stripe retries, completed + async_succeeded.
  assert.equal(decidePrintPaid({ status: "paid", chargeCents: 2490 }, 2490), "already");
  assert.equal(decidePrintPaid({ status: "submitted", chargeCents: 2490 }, 2490), "already");
  assert.equal(decidePrintPaid({ status: "cancelled", chargeCents: 2490 }, 2490), "already");
});

test("printCheckoutForm: tagged kind=print on session and payment intent, one total line", () => {
  const f = printCheckoutForm(
    {
      orderId: "ord-1",
      eventId: "ev-1",
      hostEmail: "h@example.com",
      amountCents: 50,
      testMode: true,
      productName: "Postcards",
      successUrl: "https://x/s",
      cancelUrl: "https://x/c",
    },
    1_000_000,
  );
  assert.equal(f.get("metadata[kind]"), "print");
  assert.equal(f.get("metadata[app]"), "rsvpvault");
  assert.equal(f.get("metadata[print_order_id]"), "ord-1");
  assert.equal(f.get("payment_intent_data[metadata][print_order_id]"), "ord-1");
  assert.equal(f.get("metadata[test_mode]"), "1");
  assert.equal(f.get("line_items[0][price_data][unit_amount]"), "50");
  assert.equal(f.get("line_items[0][quantity]"), "1");
  assert.equal(f.get("expires_at"), String(1000 + 1800));
  // routePrintEvent reads exactly what the form writes.
  const meta = Object.fromEntries([...f.entries()].filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
  assert.equal(routePrintEvent({ type: "checkout.session.expired", data: { object: { id: "cs", metadata: meta } } }).kind, "print_expired");
});

// --- Pieces, roll-up, webhooks ------------------------------------------------

test("itemUpdate: forward moves apply, replays and stale events are no-ops", () => {
  assert.deepEqual(itemUpdate("pending", "submitted"), { decision: "apply", to: "submitted" });
  assert.deepEqual(itemUpdate("submitted", "mailed"), { decision: "apply", to: "shipped" });
  assert.deepEqual(itemUpdate("shipped", "in_transit"), { decision: "noop", to: "shipped" });
  assert.deepEqual(itemUpdate("shipped", "delivered"), { decision: "apply", to: "delivered" });
  assert.deepEqual(itemUpdate("delivered", "delivered"), { decision: "noop", to: "delivered" });
  assert.deepEqual(itemUpdate("delivered", "in_transit"), { decision: "noop", to: "shipped" });
  assert.equal(itemUpdate("shipped", "returned").decision, "apply");
  assert.equal(itemUpdate("pending", "delivered").decision, "reject");
  assert.equal(itemUpdate("cancelled", "mailed").decision, "reject");
});

test("rollupOrderStatus: the slowest live piece sets the pace", () => {
  assert.equal(rollupOrderStatus([]), null);
  assert.equal(rollupOrderStatus(["submitted", "shipped"]), "submitted");
  assert.equal(rollupOrderStatus(["shipped", "delivered"]), "shipped");
  assert.equal(rollupOrderStatus(["delivered", "delivered"]), "delivered");
  assert.equal(rollupOrderStatus(["delivered", "failed"]), "delivered");
  assert.equal(rollupOrderStatus(["pending", "submitted"]), "submitting");
  assert.equal(rollupOrderStatus(["cancelled", "cancelled"]), "cancelled");
  assert.equal(rollupOrderStatus(["cancelled", "returned"]), "returned");
  assert.equal(rollupOrderStatus(["failed", "failed"]), "failed");
});

test("orderRollupMove: moves forward only, never back", () => {
  assert.equal(orderRollupMove("submitted", ["shipped", "shipped"]), "shipped");
  assert.equal(orderRollupMove("shipped", ["shipped", "delivered"]), null);
  assert.equal(orderRollupMove("shipped", ["delivered", "delivered"]), "delivered");
  assert.equal(orderRollupMove("delivered", ["delivered"]), null);
  assert.equal(orderRollupMove("submitted", ["cancelled", "cancelled"]), "cancelled");
  // Still being submitted: the job owns the order.
  assert.equal(orderRollupMove("submitting", ["pending", "submitted"]), null);
});

test("emailFor: shipped and problems email the host", () => {
  assert.equal(emailFor("shipped"), "shipped");
  assert.equal(emailFor("failed"), "problem");
  assert.equal(emailFor("returned"), "problem");
  assert.equal(emailFor("delivered"), null);
});

test("Lob webhook: a signed event parses and applies once; the replay is a no-op", () => {
  const secret = "whsec_test";
  const lob = createLobProvider({ env: { LOB_WEBHOOK_SECRET: secret } });
  const body = JSON.stringify({ id: "evt_1", date_created: "2026-12-10T10:00:00Z", event_type: { id: "postcard.mailed" }, body: { id: "psc_1" } });
  const now = new Date("2026-12-10T10:01:00Z");
  const ts = String(Math.floor(now.getTime() / 1000));
  const sig = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  const parsed = lob.parseWebhook({ rawBody: body, headers: { "lob-signature": sig, "lob-signature-timestamp": ts }, now });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const ev = parsed.events[0];
  assert.equal(ev.providerOrderId, "psc_1");
  // First delivery: submitted -> shipped. Replay against the stored state: no-op.
  let stored = "submitted" as const as "submitted" | "shipped";
  const first = itemUpdate(stored, ev.status!);
  assert.equal(first.decision, "apply");
  stored = first.to as "shipped";
  assert.equal(itemUpdate(stored, ev.status!).decision, "noop");
  // A forged signature is refused before anything is looked up.
  const bad = lob.parseWebhook({ rawBody: body, headers: { "lob-signature": "0".repeat(64), "lob-signature-timestamp": ts }, now });
  assert.deepEqual(bad, { ok: false, reason: "bad_signature" });
});

test("Gelato webhook: wrong token refused; right token must be re-fetched", () => {
  const g = createGelatoProvider({ env: { GELATO_WEBHOOK_TOKEN: "tok" } });
  const body = JSON.stringify({ id: "e1", event: "order_status_updated", orderId: "g-1", fulfillmentStatus: "delivered" });
  assert.deepEqual(g.parseWebhook({ rawBody: body, headers: {}, urlToken: "nope" }), { ok: false, reason: "bad_token" });
  const ok = g.parseWebhook({ rawBody: body, headers: {}, urlToken: "tok" });
  assert.equal(ok.ok && ok.mustRefetchStatus, true);
});

test("Gelato findByReference: searches by reference, returns null when absent", async () => {
  const calls: { url: string; body: string }[] = [];
  const responses = [
    new Response(JSON.stringify({ orders: [{ id: "g-9", orderReferenceId: "rsvpvault-ord-1", fulfillmentStatus: "created" }] }), { status: 200 }),
    new Response(JSON.stringify({ orders: [] }), { status: 200 }),
  ];
  const fetchMock = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: String(init?.body ?? "") });
    return responses.shift()!;
  }) as typeof fetch;
  const g = createGelatoProvider({ env: { GELATO_API_KEY: "k" }, fetch: fetchMock });
  const hit = await g.findByReference(gelatoReference("ord-1"), { testMode: true });
  assert.equal(hit?.providerOrderId, "g-9");
  assert.match(calls[0].url, /orders:search$/);
  assert.match(calls[0].body, /rsvpvault-ord-1/);
  assert.equal(await g.findByReference(gelatoReference("ord-2"), { testMode: true }), null);
});

// --- The submit job ----------------------------------------------------------

test("idempotency keys are stable per order and guest", () => {
  assert.equal(lobIdempotencyKey("o1", "g1"), "o1:g1");
  assert.equal(lobIdempotencyKey("o1", "g1"), lobIdempotencyKey("o1", "g1"));
  assert.notEqual(lobIdempotencyKey("o1", "g1"), lobIdempotencyKey("o1", "g2"));
  assert.equal(gelatoReference("o1"), "rsvpvault-o1");
});

test("piecesToSubmit: a retry only creates the pieces still without one", () => {
  const items = [
    { id: "a", providerPieceId: "psc_a", status: "submitted" },
    { id: "b", providerPieceId: null, status: "pending" },
    { id: "c", providerPieceId: null, status: "failed" },
    { id: "d", providerPieceId: null, status: "cancelled" },
  ];
  assert.deepEqual(piecesToSubmit(items).map((i) => i.id), ["b"]);
});

test("afterSubmitFailure: transient retries with backoff, then fails for a refund", () => {
  const now = new Date("2026-12-07T00:00:00Z");
  const transient = new PrintProviderError("lob", "transient", "HTTP 503", 503);
  const r1 = afterSubmitFailure(1, transient, now);
  assert.equal(r1.status, "paid");
  assert.equal(r1.nextAttemptAt?.getTime(), now.getTime() + 60_000);
  assert.equal(afterSubmitFailure(2, transient, now).nextAttemptAt?.getTime(), now.getTime() + 4 * 60_000);
  const last = afterSubmitFailure(MAX_SUBMIT_ATTEMPTS, transient, now);
  assert.deepEqual([last.status, last.refundNeeded, last.alert], ["failed", true, true]);
  // Permanent: no retry at all.
  const perm = afterSubmitFailure(1, new PrintProviderError("lob", "permanent", "HTTP 422", 422), now);
  assert.deepEqual([perm.status, perm.refundNeeded], ["failed", true]);
  // A non-provider error (R2 hiccup) is treated as transient.
  assert.equal(afterSubmitFailure(1, new Error("socket hang up"), now).status, "paid");
  assert.equal(backoffMs(10), 2 * 60 * 60 * 1000);
});

test("isDue: Lob at once, Gelato on its send date, both after backoff", () => {
  const now = new Date("2026-12-07T10:00:00Z");
  assert.equal(isDue({ provider: "lob", sendDate: "2026-12-20", nextAttemptAt: null }, now), true);
  assert.equal(isDue({ provider: "gelato", sendDate: "2026-12-20", nextAttemptAt: null }, now), false);
  assert.equal(isDue({ provider: "gelato", sendDate: "2026-12-07", nextAttemptAt: null }, now), true);
  assert.equal(isDue({ provider: "lob", sendDate: "2026-12-07", nextAttemptAt: new Date("2026-12-07T10:05:00Z") }, now), false);
});

test("lobSendDate: future dates only", () => {
  const now = new Date("2026-12-07T10:00:00Z");
  assert.equal(lobSendDate("2026-12-07", now), undefined);
  assert.equal(lobSendDate("2026-12-08", now), "2026-12-08");
});

// --- Checkout inputs and gates ------------------------------------------------

test("sendDateProblem", () => {
  const now = new Date("2026-12-07T23:00:00Z");
  assert.equal(sendDateProblem("2026-12-07", now), null);
  assert.equal(sendDateProblem("2026-12-06", now), "send_date_past");
  assert.equal(sendDateProblem("2026-02-30", now), "bad_send_date");
  assert.equal(sendDateProblem("12/08/2026", now), "bad_send_date");
  assert.equal(sendDateProblem("2027-06-05", now), null);
  assert.equal(sendDateProblem("2027-06-06", now), "send_date_too_far");
});

test("splitGuestsByAddress: complete, missing, undeliverable; decliners left out", () => {
  const base = { addressLine2: null, country: "US", addressDeliverable: null, rsvpStatus: "attending" };
  const split = splitGuestsByAddress([
    { ...base, id: "1", name: "Ana", addressLine1: "1 Main St", city: "Newark", region: "nj", postalCode: "07102" },
    { ...base, id: "2", name: "Bo", addressLine1: null, city: null, region: null, postalCode: null },
    { ...base, id: "3", name: "Cy", addressLine1: "2 Elm", city: "X", region: "ZZ", postalCode: "07102" },
    { ...base, id: "4", name: "Di", addressLine1: "3 Oak", city: "Y", region: "NY", postalCode: "10001", addressDeliverable: false },
    { ...base, id: "5", name: "Ed", addressLine1: "4 Fir", city: "Z", region: "NY", postalCode: "10001", rsvpStatus: "declined" },
    { ...base, id: "6", name: "Fa", addressLine1: "5 Ash", city: "Z", region: "NY", postalCode: "100019999", addressDeliverable: true },
  ]);
  assert.deepEqual(split.ready.map((g) => g.id), ["1", "6"]);
  assert.equal(split.ready[0].address.region, "NJ");
  assert.equal(split.ready[1].verified, true);
  assert.equal(split.ready[1].address.postalCode, "10001-9999");
  assert.deepEqual(split.missing.map((g) => g.id), ["2", "3"]);
  assert.deepEqual(split.undeliverable.map((g) => g.id), ["4"]);
});

test("route gating: PRINT_US off = 404 for everyone; admins = admins only; provider switches", () => {
  const host = { realAdmin: false, adminTestHost: false };
  const admin = { realAdmin: true, adminTestHost: false };
  const testHost = { realAdmin: false, adminTestHost: true };
  assert.equal(printVisibleTo("US", admin, {}), false);
  assert.equal(printVisibleTo("US", admin, { PRINT_US: "off" }), false);
  assert.equal(printVisibleTo("US", host, { PRINT_US: "admins" }), false);
  assert.equal(printVisibleTo("US", admin, { PRINT_US: "admins" }), true);
  assert.equal(printVisibleTo("US", testHost, { PRINT_US: "admins" }), true);
  assert.equal(printVisibleTo("US", host, { PRINT_US: "on" }), true);
  assert.equal(printVisibleTo("IN", admin, { PRINT_US: "on" }), false);

  const env = { PRINT_US: "on", PRINT_PROVIDER_LOB: "on" };
  const lob = selectProvider({ country: "US", deliveryMode: "mail_to_guests", viewer: host, env });
  const gelato = selectProvider({ country: "US", deliveryMode: "ship_to_host", viewer: host, env });
  const off = selectProvider({ country: "US", deliveryMode: "mail_to_guests", viewer: host, env: {} });
  assert.equal(checkoutGate(lob, true), null);
  assert.deepEqual(checkoutGate(lob, false), { code: 503, error: "print_unavailable", reason: "payments_off" });
  assert.deepEqual(checkoutGate(gelato, true), { code: 503, error: "print_unavailable", reason: "provider_off" });
  assert.deepEqual(checkoutGate(off, true), { code: 404, error: "not_found" });
});

test("cancelPlan and host states", () => {
  assert.equal(cancelPlan("pending_payment"), "local");
  assert.equal(cancelPlan("paid"), "local");
  assert.equal(cancelPlan("submitting"), "busy");
  assert.equal(cancelPlan("submitted"), "provider");
  assert.equal(cancelPlan("shipped"), "no");
  assert.equal(cancelPlan("cancelled"), "no");
  assert.equal(hostOrderState("submitting", false), "preparing");
  assert.equal(hostOrderState("cancelled", true), "cancelled_refund_pending");
  assert.equal(hostOrderState("failed", true), "problem");
});

test("defaultBackMessage names the event and the RSVP link", () => {
  const m = defaultBackMessage({ title: "Ana's 30th", whenLine: "Saturday, January 9, 7:00 PM", rsvpUrl: "https://rsvpvault.3pandalabs.com/e/abc" });
  assert.match(m, /Ana's 30th/);
  assert.match(m, /e\/abc/);
});

// --- Emails --------------------------------------------------------------------

test("host emails: one per kind, escaped, test orders say so", () => {
  const base = {
    to: "h@example.com",
    eventTitle: "<b>Party</b>",
    mode: "mail_to_guests" as const,
    quantity: 12,
    totalCents: 2988,
    sendDate: "2026-12-20",
    orderUrl: "https://rsvpvault.3pandalabs.com/dashboard/events/e1",
  };
  const confirmed = buildPrintEmail({ ...base, kind: "confirmed", testMode: true });
  assert.match(confirmed.subject, /ordered/);
  assert.match(confirmed.text, /\$29\.88/);
  assert.match(confirmed.text, /test order/);
  assert.doesNotMatch(confirmed.html, /<b>Party<\/b>/);
  assert.match(buildPrintEmail({ ...base, kind: "submitted" }).subject, /at the printer/);
  assert.match(buildPrintEmail({ ...base, kind: "shipped" }).subject, /in the mail/);
  const shipped = buildPrintEmail({ ...base, mode: "ship_to_host", kind: "shipped", trackingUrl: "https://track/1" });
  assert.match(shipped.subject, /shipped/);
  assert.match(shipped.text, /https:\/\/track\/1/);
  assert.match(buildPrintEmail({ ...base, kind: "problem" }).text, /refund/);
  const alert = buildPrintAdminAlert("ops@example.com", {
    orderId: "o1",
    provider: "lob",
    mode: "mail_to_guests",
    quantity: 3,
    chargeCents: 747,
    testMode: false,
    paymentIntent: "pi_1",
    error: "HTTP 500",
  });
  assert.match(alert.subject, /REFUND NEEDED/);
  assert.match(alert.text, /pi_1/);
});
