import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createLobProvider, lobPostcardStatus, verifyLobSignature } from "./lob.js";
import { PrintProviderError, type CreateOrderRequest } from "./types.js";

type Call = { url: string; init: RequestInit };

function mockFetch(responses: (Response | Error)[]): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const r = responses.shift();
    if (!r) throw new Error("no more mock responses");
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;
  return { fetch: f, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const env = {
  LOB_API_KEY_TEST: "test_abc",
  LOB_API_KEY_LIVE: "live_xyz",
  LOB_WEBHOOK_SECRET: "whsec_lob",
};

const to = { name: "Ana Guest", line1: "1 Main St", line2: "Apt 2", city: "Newark", region: "NJ", postalCode: "07102", country: "us" };

function req(over: Partial<CreateOrderRequest> = {}): CreateOrderRequest {
  return {
    testMode: true,
    idempotencyKey: "order-1:guest-1",
    orderId: "order-1",
    guestId: "guest-1",
    to,
    quantity: 1,
    frontUrl: "https://media.example/front.pdf",
    backUrl: "https://media.example/back.pdf",
    sendDate: "2026-12-20",
    ...over,
  };
}

const header = (c: Call, name: string) => (c.init.headers as Record<string, string>)[name];
const basic = (key: string) => `Basic ${Buffer.from(`${key}:`).toString("base64")}`;

test("createOrder posts a 6x9 First Class postcard with idempotency key, send_date and metadata", async () => {
  const m = mockFetch([json(200, { id: "psc_1", send_date: "2026-12-20T00:00:00Z", expected_delivery_date: "2026-12-28" })]);
  const lob = createLobProvider({ fetch: m.fetch, env });
  const order = await lob.createOrder(req());
  assert.equal(m.calls.length, 1);
  const c = m.calls[0]!;
  assert.equal(c.url, "https://api.lob.com/v1/postcards");
  assert.equal(c.init.method, "POST");
  assert.equal(header(c, "authorization"), basic("test_abc"));
  assert.equal(header(c, "idempotency-key"), "order-1:guest-1");
  assert.equal(header(c, "content-type"), "application/json");
  const body = JSON.parse(String(c.init.body));
  assert.equal(body.size, "6x9");
  assert.equal(body.mail_type, "usps_first_class");
  assert.equal(body.send_date, "2026-12-20");
  assert.equal(body.front, "https://media.example/front.pdf");
  assert.equal(body.back, "https://media.example/back.pdf");
  assert.deepEqual(body.to, {
    name: "Ana Guest",
    address_line1: "1 Main St",
    address_line2: "Apt 2",
    address_city: "Newark",
    address_state: "NJ",
    address_zip: "07102",
    address_country: "US",
  });
  assert.deepEqual(body.metadata, { app: "rsvpvault", order_id: "order-1", guest_id: "guest-1", test_mode: "1" });
  assert.equal(order.providerOrderId, "psc_1");
  assert.equal(order.status, "submitted");
  assert.equal(order.sendDate, "2026-12-20");
  assert.equal(order.expectedDeliveryDate, "2026-12-28");
});

test("live orders use the live key and no test_mode tag", async () => {
  const m = mockFetch([json(200, { id: "psc_2" })]);
  await createLobProvider({ fetch: m.fetch, env }).createOrder(req({ testMode: false }));
  assert.equal(header(m.calls[0]!, "authorization"), basic("live_xyz"));
  assert.equal(JSON.parse(String(m.calls[0]!.init.body)).metadata.test_mode, undefined);
});

test("a missing key is permanent and never falls back to the other key", async () => {
  const m = mockFetch([]);
  const lob = createLobProvider({ fetch: m.fetch, env: { LOB_API_KEY_LIVE: "live_xyz" } });
  await assert.rejects(lob.createOrder(req({ testMode: true })), (e: unknown) => e instanceof PrintProviderError && e.kind === "permanent");
  assert.equal(m.calls.length, 0);
});

test("errors: 5xx, 429 and network are transient; 4xx is permanent", async () => {
  const cases: [Response | Error, "transient" | "permanent"][] = [
    [json(500, { error: { message: "boom" } }), "transient"],
    [json(503, {}), "transient"],
    [json(429, { error: { message: "slow down" } }), "transient"],
    [new TypeError("fetch failed"), "transient"],
    [json(422, { error: { message: "address invalid" } }), "permanent"],
    [json(401, { error: { message: "bad key" } }), "permanent"],
  ];
  for (const [res, kind] of cases) {
    const m = mockFetch([res]);
    await assert.rejects(createLobProvider({ fetch: m.fetch, env }).createOrder(req()), (e: unknown) => {
      assert.ok(e instanceof PrintProviderError);
      assert.equal(e.kind, kind);
      return true;
    });
  }
});

test("createOrder refuses quantity != 1 and a missing back", async () => {
  const lob = createLobProvider({ fetch: mockFetch([]).fetch, env });
  await assert.rejects(lob.createOrder(req({ quantity: 2 })), PrintProviderError);
  await assert.rejects(lob.createOrder(req({ backUrl: undefined })), PrintProviderError);
});

test("getOrderStatus reads tracking events; cancel is DELETE /postcards/{id}", async () => {
  const m = mockFetch([
    json(200, { id: "psc_1", tracking_events: [{ name: "Mailed" }, { name: "In Local Area" }] }),
    json(200, { id: "psc_1", deleted: true }),
  ]);
  const lob = createLobProvider({ fetch: m.fetch, env });
  const s = await lob.getOrderStatus("psc_1", { testMode: false });
  assert.equal(m.calls[0]!.url, "https://api.lob.com/v1/postcards/psc_1");
  assert.equal(m.calls[0]!.init.method, "GET");
  assert.equal(s.status, "in_transit");
  const c = await lob.cancelOrder("psc_1", { testMode: false });
  assert.equal(m.calls[1]!.init.method, "DELETE");
  assert.equal(m.calls[1]!.url, "https://api.lob.com/v1/postcards/psc_1");
  assert.equal(c.status, "cancelled");
});

test("lobPostcardStatus: deleted, none, delivered, returned", () => {
  assert.equal(lobPostcardStatus({ id: "x", deleted: true }), "cancelled");
  assert.equal(lobPostcardStatus({ id: "x" }), "submitted");
  assert.equal(lobPostcardStatus({ id: "x", tracking_events: [{ name: "Mailed" }, { name: "Delivered" }] }), "delivered");
  assert.equal(lobPostcardStatus({ id: "x", tracking_events: [{ name: "Returned to Sender" }] }), "returned");
  // Lob renders after the 200: a bad file shows up as status "failed".
  assert.equal(lobPostcardStatus({ id: "x", status: "failed" }), "failed");
  assert.equal(lobPostcardStatus({ id: "x", status: "rendered" }), "submitted");
});

test("getQuote: rate-card estimate, 4-6 business days, env override", async () => {
  const lob = createLobProvider({ fetch: mockFetch([]).fetch, env });
  const q = await lob.getQuote({ testMode: false, mode: "mail_to_guests", country: "US", quantity: 60 });
  assert.equal(q.costCents, 60 * 103);
  assert.equal(q.minDays, 4);
  assert.equal(q.maxDays, 6);
  assert.equal(q.estimated, true);
  const lob2 = createLobProvider({ fetch: mockFetch([]).fetch, env: { ...env, LOB_POSTCARD_COST_CENTS: "71" } });
  assert.equal((await lob2.getQuote({ testMode: false, mode: "mail_to_guests", country: "US", quantity: 10 })).costCents, 710);
  await assert.rejects(lob.getQuote({ testMode: false, mode: "ship_to_host", country: "US", quantity: 10 }), PrintProviderError);
  await assert.rejects(lob.getQuote({ testMode: false, mode: "mail_to_guests", country: "IN", quantity: 10 }), PrintProviderError);
});

test("verifyUsAddress posts to /us_verifications and reads deliverability", async () => {
  const m = mockFetch([
    json(200, {
      deliverability: "deliverable",
      primary_line: "1 MAIN ST",
      secondary_line: "APT 2",
      components: { city: "NEWARK", state: "NJ", zip_code: "07102", zip_code_plus_4: "1234" },
    }),
    json(200, { deliverability: "undeliverable" }),
  ]);
  const lob = createLobProvider({ fetch: m.fetch, env });
  const v = await lob.verifyUsAddress(to, { testMode: true });
  assert.equal(m.calls[0]!.url, "https://api.lob.com/v1/us_verifications");
  assert.deepEqual(JSON.parse(String(m.calls[0]!.init.body)), {
    primary_line: "1 Main St",
    secondary_line: "Apt 2",
    city: "Newark",
    state: "NJ",
    zip_code: "07102",
  });
  assert.equal(v.deliverable, true);
  assert.equal(v.address.postalCode, "07102-1234");
  assert.equal((await lob.verifyUsAddress(to, { testMode: true })).deliverable, false);
});

// --- webhooks ---------------------------------------------------------------

const now = new Date("2026-12-07T12:00:00Z");
const tsSec = String(Math.floor(now.getTime() / 1000));
const event = JSON.stringify({
  id: "evt_1",
  date_created: "2026-12-07T11:59:00Z",
  event_type: { id: "postcard.mailed" },
  body: { id: "psc_1", metadata: { order_id: "order-1" } },
});
const sign = (ts: string, body: string, secret = "whsec_lob") => createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");

test("webhook: a valid signature yields the normalized event", () => {
  const lob = createLobProvider({ env });
  const r = lob.parseWebhook({
    rawBody: event,
    headers: { "lob-signature": sign(tsSec, event), "lob-signature-timestamp": tsSec },
    now,
  });
  assert.ok(r.ok);
  assert.equal(r.mustRefetchStatus, false);
  assert.equal(r.events[0]!.providerOrderId, "psc_1");
  assert.equal(r.events[0]!.status, "mailed");
  assert.equal(r.events[0]!.providerEventId, "evt_1");
  assert.equal(r.events[0]!.unverifiedMapping, false);
});

test("webhook: millisecond timestamps are accepted too; header case does not matter", () => {
  const tsMs = String(now.getTime());
  const r = createLobProvider({ env }).parseWebhook({
    rawBody: event,
    headers: { "Lob-Signature": sign(tsMs, event), "Lob-Signature-Timestamp": tsMs },
    now,
  });
  assert.equal(r.ok, true);
});

test("webhook: a bad signature, a tampered body or a wrong secret is refused", () => {
  const lob = createLobProvider({ env });
  const bad = lob.parseWebhook({ rawBody: event, headers: { "lob-signature": "00".repeat(32), "lob-signature-timestamp": tsSec }, now });
  assert.deepEqual(bad, { ok: false, reason: "bad_signature" });
  const tampered = lob.parseWebhook({
    rawBody: event.replace("mailed", "delivered"),
    headers: { "lob-signature": sign(tsSec, event), "lob-signature-timestamp": tsSec },
    now,
  });
  assert.deepEqual(tampered, { ok: false, reason: "bad_signature" });
  const other = lob.parseWebhook({ rawBody: event, headers: { "lob-signature": sign(tsSec, event, "nope"), "lob-signature-timestamp": tsSec }, now });
  assert.deepEqual(other, { ok: false, reason: "bad_signature" });
  const missing = lob.parseWebhook({ rawBody: event, headers: {}, now });
  assert.deepEqual(missing, { ok: false, reason: "bad_signature" });
});

test("webhook: a timestamp more than 5 minutes off is stale (both directions)", () => {
  for (const offset of [-301, 301]) {
    const ts = String(Number(tsSec) + offset);
    assert.equal(verifyLobSignature(event, sign(ts, event), ts, "whsec_lob", now), "stale_timestamp");
  }
  const ok = String(Number(tsSec) - 299);
  assert.equal(verifyLobSignature(event, sign(ok, event), ok, "whsec_lob", now), "ok");
});

test("webhook: not configured without a secret", () => {
  const r = createLobProvider({ env: {} }).parseWebhook({ rawBody: event, headers: {}, now });
  assert.deepEqual(r, { ok: false, reason: "not_configured" });
});

test("webhook: event types map (failed/rejected fail the piece); unknown is status null", () => {
  const lob = createLobProvider({ env });
  const cases: [string, string | null, boolean][] = [
    ["postcard.in_transit", "in_transit", false],
    ["postcard.in_local_area", "in_transit", false],
    ["postcard.processed_for_delivery", "in_transit", false],
    ["postcard.re-routed", "in_transit", false],
    ["postcard.delivered", "delivered", false],
    ["postcard.returned_to_sender", "returned", false],
    ["postcard.failed", "failed", false],
    ["postcard.rejected", "failed", false],
    ["postcard.rendered_pdf", null, false],
    ["postcard.something_new", null, false],
  ];
  for (const [type, status, unverified] of cases) {
    const body = JSON.stringify({ id: "e", event_type: { id: type }, body: { id: "psc_9" } });
    const r = lob.parseWebhook({ rawBody: body, headers: { "lob-signature": sign(tsSec, body), "lob-signature-timestamp": tsSec }, now });
    assert.ok(r.ok, type);
    assert.equal(r.events[0]!.status, status, type);
    assert.equal(r.events[0]!.unverifiedMapping, unverified, type);
  }
  const junk = "not json";
  assert.deepEqual(
    lob.parseWebhook({ rawBody: junk, headers: { "lob-signature": sign(tsSec, junk), "lob-signature-timestamp": tsSec }, now }),
    { ok: false, reason: "bad_body" },
  );
});
