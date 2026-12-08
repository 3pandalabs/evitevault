// Holiday cards (greetings mailed to contacts): event-less orders. Pricing,
// routing, the arrive-by window and holiday calendar, the seasonal banner and
// the order job's request for contact items (Lob with mocked HTTP).
import { test } from "node:test";
import assert from "node:assert/strict";
import { contactOrderItems, splitContacts } from "./contacts.js";
import { defaultGreetingBackMessage, lobPieceRequest, MODE_PROVIDER, routePrintEvent } from "./orderPolicy.js";
import { addBusinessDays, addDeliveryDays, checkArriveBy, checkCutoff, holidaySeason, latestSendDate, priceOrder } from "./policy.js";
import { createLobProvider } from "./providers/lob.js";
import { printCheckoutForm } from "./stripe.js";

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);

test("addDeliveryDays: same as business days outside holidays", () => {
  assert.equal(iso(addDeliveryDays(d("2026-12-07"), 6, "mail_to_guests")), iso(addBusinessDays(d("2026-12-07"), 6)));
  assert.equal(iso(addDeliveryDays(d("2026-11-02"), 4, "ship_to_host")), iso(addBusinessDays(d("2026-11-02"), 4)));
});

test("addDeliveryDays: Lob production skips Dec 24-25 and Dec 31-Jan 1, USPS skips Dec 25 and Jan 1", () => {
  // Mon Dec 21: production Dec 22, 23; mail Dec 24, (25 holiday) 28, 29, 30.
  assert.equal(iso(addDeliveryDays(d("2026-12-21"), 6, "mail_to_guests")), "2026-12-30");
  // Tue Dec 22: production Dec 23, (24, 25 closed) 28; mail 29, 30, 31, (Jan 1) Jan 4.
  assert.equal(iso(addDeliveryDays(d("2026-12-22"), 6, "mail_to_guests")), "2027-01-04");
  // Ship to host: no Lob closures, only USPS holidays.
  assert.equal(iso(addDeliveryDays(d("2026-12-23"), 2, "ship_to_host")), "2026-12-28");
  // Event cutoffs use the same calendar.
  assert.equal(iso(checkCutoff(d("2027-01-15"), d("2026-12-22"), "mail_to_guests", 6).latestArrival), "2027-01-04");
});

test("checkArriveBy: no date = only the window; too late blocks; on the day warns", () => {
  const free = checkArriveBy(d("2026-12-14"), "mail_to_guests", null);
  assert.equal(free.result, "ok");
  assert.equal(iso(free.earliestArrival), "2026-12-18");
  assert.equal(iso(free.latestArrival), "2026-12-22");
  assert.deepEqual(
    [checkArriveBy(d("2026-12-22"), "mail_to_guests", d("2027-01-01")).result, checkArriveBy(d("2026-12-22"), "mail_to_guests", d("2027-01-01")).reason],
    ["block", "arrives_too_late"],
  );
  assert.equal(checkArriveBy(d("2026-12-21"), "mail_to_guests", d("2027-01-01")).result, "ok");
  assert.equal(checkArriveBy(d("2026-12-14"), "mail_to_guests", d("2026-12-22")).reason, "tight");
  assert.equal(checkArriveBy(d("2026-12-14"), "mail_to_guests", d("2026-12-14")).reason, "arrive_by_before_send");
  // A Gelato quote's days win over the fallback.
  assert.equal(iso(checkArriveBy(d("2026-12-14"), "ship_to_host", null, 2, 1).latestArrival), "2026-12-16");
});

test("latestSendDate + holidaySeason: the New Year banner is computed, not hardcoded", () => {
  assert.equal(iso(latestSendDate(d("2027-01-01"), "mail_to_guests")!), "2026-12-21");
  assert.deepEqual(holidaySeason(d("2026-12-08")), {
    occasion: "new_year",
    label: "Happy New Year",
    arriveBy: "2027-01-01",
    orderBy: "2026-12-21",
    estimated: true,
  });
  assert.equal(holidaySeason(d("2026-12-21"))?.orderBy, "2026-12-21");
  assert.equal(holidaySeason(d("2026-12-22")), null); // too late
  assert.equal(holidaySeason(d("2026-10-30")), null); // not the season
  assert.equal(holidaySeason(d("2027-11-01"))?.arriveBy, "2028-01-01");
});

const contactRows = [
  { id: "c1", name: "Ann", addressLine1: "1 Main St", addressLine2: null, city: "Austin", region: "TX", postalCode: "78701", country: "US", addressDeliverable: null },
  { id: "c2", name: "Bo", addressLine1: "2 Main St", addressLine2: null, city: "Austin", region: "TX", postalCode: "78701", country: "US", addressDeliverable: true },
  { id: "c3", name: "Cy", addressLine1: null, addressLine2: null, city: null, region: null, postalCode: null, country: null, addressDeliverable: null },
];

test("event-less order pricing: one postcard per ready contact, same prices, Lob for mail and Gelato for ship", () => {
  const ready = splitContacts(contactRows).ready;
  const p = priceOrder({ mode: "mail_to_guests", quantity: ready.length, unitCents: 249, testMode: false });
  assert.ok(p.ok);
  assert.equal(p.retailCents, 498);
  assert.equal(p.chargeCents, 498);
  const test50 = priceOrder({ mode: "mail_to_guests", quantity: ready.length, unitCents: 249, testMode: true });
  assert.ok(test50.ok);
  assert.equal(test50.chargeCents, 50);
  assert.equal(priceOrder({ mode: "ship_to_host", quantity: 15, unitCents: 199, testMode: false }).ok, false);
  assert.equal(MODE_PROVIDER.mail_to_guests, "lob");
  assert.equal(MODE_PROVIDER.ship_to_host, "gelato");
});

test("event-less checkout: tagged with the greeting, no event id, and routed by the same webhook", () => {
  const f = printCheckoutForm({
    orderId: "o1",
    greetingId: "g1",
    hostEmail: null,
    amountCents: 498,
    testMode: false,
    productName: "RsvpVault holiday cards",
    successUrl: "https://x/ok",
    cancelUrl: "https://x/no",
  });
  assert.equal(f.get("metadata[kind]"), "print");
  assert.equal(f.get("metadata[greeting_id]"), "g1");
  assert.equal(f.get("metadata[source]"), "greeting");
  assert.equal(f.get("metadata[event_id]"), null);
  assert.equal(f.get("payment_intent_data[metadata][greeting_id]"), "g1");
  const meta = Object.fromEntries([...f.entries()].filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
  const action = routePrintEvent({
    type: "checkout.session.completed",
    data: { object: { id: "cs_1", payment_status: "paid", payment_intent: "pi_1", amount_total: 498, metadata: meta } },
  });
  assert.deepEqual(action, { kind: "print_paid", orderId: "o1", sessionId: "cs_1", paymentIntent: "pi_1", amountTotal: 498 });
  // An event checkout keeps event_id.
  assert.equal(printCheckoutForm({ orderId: "o2", eventId: "e1", hostEmail: null, amountCents: 1, testMode: false, productName: "x", successUrl: "s", cancelUrl: "c" }).get("metadata[event_id]"), "e1");
});

test("defaultGreetingBackMessage: title, words and who it's from, capped", () => {
  assert.equal(defaultGreetingBackMessage({ title: "Happy New Year", message: "Love to all", from: "The Iyers" }), "Happy New Year\n\nLove to all\n\nFrom The Iyers");
  assert.equal(defaultGreetingBackMessage({ title: "Hi", message: null, from: " " }), "Hi");
  assert.equal(defaultGreetingBackMessage({ title: "x", message: "y".repeat(900), from: null }).length, 500);
});

test("order job: a contact item becomes one Lob postcard keyed orderId:contactId (mocked HTTP)", async () => {
  const items = contactOrderItems("order-9", splitContacts(contactRows).ready).map((i, n) => ({ ...i, id: `item-${n}` }));
  const reqs = items.map((i) => lobPieceRequest({ id: "order-9", testMode: true, source: "greeting" }, i, { frontUrl: "https://m/f.pdf", backUrl: "https://m/b.pdf" }, "2026-12-14"));
  assert.equal(reqs[0].idempotencyKey, "order-9:c1");
  assert.equal(reqs[1].idempotencyKey, "order-9:c2");
  assert.equal(reqs[0].guestId, undefined);
  // A guest item keeps the historic key; a deleted person falls back to the item id.
  const guestItem = { ...items[0], contactId: null, guestId: "g7" };
  assert.equal(lobPieceRequest({ id: "o", testMode: false }, guestItem, { frontUrl: "f", backUrl: "b" }, undefined).idempotencyKey, "o:g7");
  assert.equal(lobPieceRequest({ id: "o", testMode: false }, { ...items[0], contactId: null }, { frontUrl: "f", backUrl: "b" }, undefined).idempotencyKey, "o:item-0");

  const calls: { url: string; init: RequestInit }[] = [];
  const fetchMock = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify({ id: "psc_c1", send_date: "2026-12-14T00:00:00Z" }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const lob = createLobProvider({ fetch: fetchMock, env: { LOB_API_KEY_TEST: "test_abc" } });
  const piece = await lob.createOrder(reqs[0]);
  assert.equal(piece.providerOrderId, "psc_c1");
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers["idempotency-key"], "order-9:c1");
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.description, "RsvpVault holiday cards order-9");
  assert.equal(body.to.name, "Ann");
  assert.equal(body.to.address_zip, "78701");
  assert.equal(body.send_date, "2026-12-14");
  assert.deepEqual(body.metadata, { app: "rsvpvault", order_id: "order-9", test_mode: "1" });
});
