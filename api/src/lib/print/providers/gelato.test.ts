import { test } from "node:test";
import assert from "node:assert/strict";
import { createGelatoProvider, gelatoEstimate, gelatoPackCostCents, gelatoPacks, gelatoQuantity, gelatoStatus, gelatoTokenMatches, toCents } from "./gelato.js";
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

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const env = { GELATO_API_KEY: "gk_1", GELATO_WEBHOOK_TOKEN: "tok_secret", GELATO_PRODUCT_UID_5X7: "cards_pf_5x7_flat_env" };
const host = { name: "Hana Host Smith", line1: "9 Elm Rd", city: "Austin", region: "TX", postalCode: "78701", country: "US", email: "h@example.com" };
const header = (c: Call, name: string) => (c.init.headers as Record<string, string>)[name];

function req(over: Partial<CreateOrderRequest> = {}): CreateOrderRequest {
  return {
    testMode: false,
    idempotencyKey: "order-7",
    orderId: "order-7",
    to: host,
    quantity: 30,
    frontUrl: "https://media.example/card.pdf",
    ...over,
  };
}

test("createOrder: POST /v4/orders with X-API-KEY, one shipping address, file item", async () => {
  const m = mockFetch([json(200, { id: "g_1", fulfillmentStatus: "created" })]);
  const o = await createGelatoProvider({ fetch: m.fetch, env }).createOrder(req());
  const c = m.calls[0]!;
  assert.equal(c.url, "https://order.gelatoapis.com/v4/orders");
  assert.equal(c.init.method, "POST");
  assert.equal(header(c, "x-api-key"), "gk_1");
  const body = JSON.parse(String(c.init.body));
  assert.equal(body.orderType, "order");
  assert.equal(body.orderReferenceId, "order-7");
  assert.equal(body.currency, "USD");
  assert.deepEqual(body.items, [
    { itemReferenceId: "order-7-cards", productUid: "cards_pf_5x7_flat_env", quantity: 3, files: [{ type: "default", url: "https://media.example/card.pdf" }] },
  ]);
  assert.deepEqual(body.shippingAddress, {
    firstName: "Hana",
    lastName: "Host Smith",
    addressLine1: "9 Elm Rd",
    city: "Austin",
    state: "TX",
    postCode: "78701",
    country: "US",
    email: "h@example.com",
  });
  assert.equal(o.providerOrderId, "g_1");
  assert.equal(o.status, "submitted");
  assert.equal(o.cancellable, true);
});

test("test mode makes a draft order (never produced) with the same key", async () => {
  const m = mockFetch([json(200, { id: "g_2", fulfillmentStatus: "draft" })]);
  await createGelatoProvider({ fetch: m.fetch, env }).createOrder(req({ testMode: true }));
  const body = JSON.parse(String(m.calls[0]!.init.body));
  assert.equal(body.orderType, "draft");
  assert.deepEqual(body.metadata.at(-1), { key: "test_mode", value: "1" });
  assert.equal(header(m.calls[0]!, "x-api-key"), "gk_1");
});

test("not configured: missing key or product UID is permanent, no HTTP call", async () => {
  for (const e of [{ GELATO_PRODUCT_UID_5X7: "x" }, { GELATO_API_KEY: "k" }]) {
    const m = mockFetch([]);
    await assert.rejects(createGelatoProvider({ fetch: m.fetch, env: e }).createOrder(req()), (err: unknown) => {
      return err instanceof PrintProviderError && err.kind === "permanent";
    });
    assert.equal(m.calls.length, 0);
  }
});

test("errors classify transient vs permanent", async () => {
  const cases: [Response | Error, "transient" | "permanent"][] = [
    [json(502, {}), "transient"],
    [json(429, { message: "rate" }), "transient"],
    [new Error("socket hang up"), "transient"],
    [json(400, { message: "bad address" }), "permanent"],
    [json(404, {}), "permanent"],
  ];
  for (const [r, kind] of cases) {
    const m = mockFetch([r]);
    await assert.rejects(createGelatoProvider({ fetch: m.fetch, env }).createOrder(req()), (e: unknown) => {
      assert.ok(e instanceof PrintProviderError);
      assert.equal(e.kind, kind);
      return true;
    });
  }
});

test("getQuote: POST /orders:quote, products + cheapest shipping in cents", async () => {
  const m = mockFetch([
    json(200, {
      quotes: [
        {
          products: [{ price: 21.5, currency: "USD" }],
          shipmentMethods: [
            { shipmentMethodUid: "express", price: 14.99, currency: "USD", minDeliveryDays: 2, maxDeliveryDays: 3 },
            { shipmentMethodUid: "standard", price: "5.10", currency: "USD", minDeliveryDays: 4, maxDeliveryDays: 7 },
          ],
        },
      ],
    }),
  ]);
  const q = await createGelatoProvider({ fetch: m.fetch, env }).getQuote({
    testMode: false,
    mode: "ship_to_host",
    country: "US",
    quantity: 30,
    to: host,
    orderId: "order-7",
  });
  assert.equal(m.calls[0]!.url, "https://order.gelatoapis.com/v4/orders:quote");
  const body = JSON.parse(String(m.calls[0]!.init.body));
  assert.equal(body.products[0].quantity, 3); // 30 cards = 3 packs of 10
  assert.equal(body.products[0].productUid, "cards_pf_5x7_flat_env");
  assert.equal(body.recipient.postCode, "78701");
  assert.equal(q.costCents, 2150 + 510);
  assert.equal(q.minDays, 4);
  assert.equal(q.maxDays, 7);
  assert.equal(q.shipmentMethodUid, "standard");
  assert.equal(q.estimated, false);
});

test("packs of 10: cards -> Gelato packs, anything else is permanent", () => {
  assert.equal(gelatoPacks(10), 1);
  assert.equal(gelatoPacks(20), 2);
  assert.equal(gelatoPacks(2000), 200);
  for (const n of [0, 5, 9, 15, 25, 10.5, NaN]) {
    assert.throws(() => gelatoPacks(n), (e: unknown) => e instanceof PrintProviderError && e.kind === "permanent");
  }
});

test("createOrder and getQuote refuse a card count that is not whole packs, no HTTP call", async () => {
  const m = mockFetch([]);
  const g = createGelatoProvider({ fetch: m.fetch, env });
  await assert.rejects(g.createOrder(req({ quantity: 25 })), PrintProviderError);
  await assert.rejects(g.getQuote({ testMode: false, mode: "ship_to_host", country: "US", quantity: 15, to: host }), PrintProviderError);
  assert.equal(m.calls.length, 0);
});

test("pack cost: GELATO_PACK_COST_CENTS, default 584; estimate = packs x pack cost", () => {
  assert.equal(gelatoPackCostCents(undefined), 584);
  assert.equal(gelatoPackCostCents("600"), 600);
  for (const bad of ["", "abc", "0", "-5", "5.5", "1000000"]) assert.equal(gelatoPackCostCents(bad), 584);
  const e = gelatoEstimate(20, {});
  assert.equal(e.costCents, 1168); // $11.68 for 2 packs, before shipping
  assert.equal(e.estimated, true);
  assert.equal(gelatoEstimate(10, { GELATO_PACK_COST_CENTS: "700" }).costCents, 700);
});

test("getQuote: without a product price, packs x pack cost + shipping", async () => {
  const m = mockFetch([json(200, { quotes: [{ products: [], shipmentMethods: [{ shipmentMethodUid: "std", price: 4, currency: "USD", minDeliveryDays: 3, maxDeliveryDays: 5 }] }] })]);
  const q = await createGelatoProvider({ fetch: m.fetch, env }).getQuote({ testMode: false, mode: "ship_to_host", country: "US", quantity: 20, to: host });
  assert.equal(q.costCents, 2 * 584 + 400);
});

test("getQuote refuses a non-USD quote, no quote, and mail_to_guests", async () => {
  const g = (r: Response) => createGelatoProvider({ fetch: mockFetch([r]).fetch, env });
  const q = { testMode: false, mode: "ship_to_host" as const, country: "US", quantity: 10, to: host };
  await assert.rejects(g(json(200, { quotes: [{ products: [{ price: 1, currency: "EUR" }], shipmentMethods: [{ price: 1, currency: "EUR" }] }] })).getQuote(q), PrintProviderError);
  await assert.rejects(g(json(200, { quotes: [] })).getQuote(q), PrintProviderError);
  await assert.rejects(g(json(200, {})).getQuote({ ...q, mode: "mail_to_guests" }), PrintProviderError);
});

test("getOrderStatus and cancelOrder hit the v4 paths", async () => {
  const m = mockFetch([
    json(200, { id: "g_1", fulfillmentStatus: "shipped", items: [{ fulfillments: [{ trackingUrl: "https://track/1" }] }] }),
    new Response("", { status: 200 }),
  ]);
  const g = createGelatoProvider({ fetch: m.fetch, env });
  const s = await g.getOrderStatus("g_1", { testMode: false });
  assert.equal(m.calls[0]!.url, "https://order.gelatoapis.com/v4/orders/g_1");
  assert.equal(s.status, "shipped");
  assert.equal(s.trackingUrl, "https://track/1");
  assert.equal(s.cancellable, false);
  const c = await g.cancelOrder("g_1", { testMode: false });
  assert.equal(m.calls[1]!.url, "https://order.gelatoapis.com/v4/orders/g_1:cancel");
  assert.equal(m.calls[1]!.init.method, "POST");
  assert.equal(c.status, "cancelled");
});

test("getOrderStatus: tracking from shipment.packages; a draft (live shape) is submitted and cancellable", async () => {
  const m = mockFetch([
    json(200, { id: "g_2", fulfillmentStatus: "shipped", shipment: { packages: [{ trackingCode: "1Z", trackingUrl: "https://track/2" }] } }),
    json(200, { id: "g_3", fulfillmentStatus: "draft", items: [{ fulfillmentStatus: "created" }], shipment: { maxDeliveryDate: null, packages: [] } }),
  ]);
  const g = createGelatoProvider({ fetch: m.fetch, env });
  assert.equal((await g.getOrderStatus("g_2", { testMode: false })).trackingUrl, "https://track/2");
  const d = await g.getOrderStatus("g_3", { testMode: true });
  assert.equal(d.status, "submitted");
  assert.equal(d.cancellable, true);
  assert.equal(d.trackingUrl, null);
  assert.equal(d.expectedDeliveryDate, null);
});

test("gelatoStatus maps known statuses; unknown stays submitted", () => {
  assert.equal(gelatoStatus("printed"), "printed");
  assert.equal(gelatoStatus("canceled"), "cancelled");
  assert.equal(gelatoStatus("delivered"), "delivered");
  assert.equal(gelatoStatus("failed"), "failed");
  assert.equal(gelatoStatus("whatever"), "submitted");
  assert.equal(gelatoStatus(undefined), "submitted");
});

test("toCents rounds decimals and refuses junk", () => {
  assert.equal(toCents(0.29), 29); // 0.29 * 100 = 28.999999999999996
  assert.equal(toCents("19.90"), 1990);
  assert.equal(toCents(0), 0);
  assert.throws(() => toCents("abc"), PrintProviderError);
  assert.throws(() => toCents(-1), PrintProviderError);
});

test("webhook: only the right URL token is accepted, and the caller must re-read status", () => {
  const g = createGelatoProvider({ env });
  const body = JSON.stringify({ id: "ev_1", event: "order_status_updated", orderId: "g_1", fulfillmentStatus: "shipped" });
  const r = g.parseWebhook({ rawBody: body, headers: {}, urlToken: "tok_secret" });
  assert.ok(r.ok);
  assert.equal(r.mustRefetchStatus, true);
  assert.equal(r.events[0]!.providerOrderId, "g_1");
  assert.equal(r.events[0]!.status, "shipped");
  assert.deepEqual(g.parseWebhook({ rawBody: body, headers: {}, urlToken: "tok_secreT" }), { ok: false, reason: "bad_token" });
  assert.deepEqual(g.parseWebhook({ rawBody: body, headers: {}, urlToken: "" }), { ok: false, reason: "bad_token" });
  assert.deepEqual(g.parseWebhook({ rawBody: body, headers: {} }), { ok: false, reason: "bad_token" });
  assert.deepEqual(g.parseWebhook({ rawBody: "{}", headers: {}, urlToken: "tok_secret" }), { ok: false, reason: "bad_body" });
  assert.deepEqual(createGelatoProvider({ env: {} }).parseWebhook({ rawBody: body, headers: {}, urlToken: "x" }), { ok: false, reason: "not_configured" });
});

test("gelatoTokenMatches is exact and length-independent", () => {
  assert.equal(gelatoTokenMatches("abc", "abc"), true);
  assert.equal(gelatoTokenMatches("abcd", "abc"), false);
  assert.equal(gelatoTokenMatches(undefined, "abc"), false);
  assert.equal(gelatoTokenMatches("abc", ""), false);
});

// --- Business cards (admin only) --------------------------------------------

const bcEnv = { ...env, GELATO_PRODUCT_UID_BUSINESS_CARD: "cards_pf_bx_test" };

test("business cards: quantity counts CARDS, the business card product, its own item reference", async () => {
  const m = mockFetch([json(200, { id: "g_bc", fulfillmentStatus: "created" })]);
  await createGelatoProvider({ fetch: m.fetch, env: bcEnv }).createOrder(req({ quantity: 250, item: "business_card" }));
  const body = JSON.parse(String(m.calls[0]!.init.body));
  assert.deepEqual(body.items, [
    { itemReferenceId: "order-7-business-cards", productUid: "cards_pf_bx_test", quantity: 250, files: [{ type: "default", url: "https://media.example/card.pdf" }] },
  ]);
  assert.equal(gelatoQuantity("business_card", 50), 50);
  assert.equal(gelatoQuantity("card", 50), 5);
  assert.equal(gelatoQuantity(undefined, 20), 2);
  assert.throws(() => gelatoQuantity("business_card", 0), PrintProviderError);
  assert.throws(() => gelatoQuantity("business_card", 2.5), PrintProviderError);
  assert.throws(() => gelatoQuantity("business_card", 10_001), PrintProviderError);
});

test("business cards: no product UID configured is permanent, no HTTP call", async () => {
  const m = mockFetch([]);
  await assert.rejects(createGelatoProvider({ fetch: m.fetch, env }).createOrder(req({ quantity: 100, item: "business_card" })), (err: unknown) => {
    return err instanceof PrintProviderError && err.kind === "permanent" && /GELATO_PRODUCT_UID_BUSINESS_CARD/.test(err.message);
  });
  assert.equal(m.calls.length, 0);
});

const bcQuote = {
  quotes: [
    {
      products: [{ price: 21.9, currency: "USD", quantity: 100 }],
      shipmentMethods: [
        { shipmentMethodUid: "usps_priority_mail_standard", name: "USPS Priority Mail", price: 9.59, currency: "USD", minDeliveryDays: 5, maxDeliveryDays: 6, type: "express" },
        { shipmentMethodUid: "usps_ground_advantage", name: "USPS Ground Advantage", price: 5.73, currency: "USD", minDeliveryDays: 6, maxDeliveryDays: 7, type: "normal" },
      ],
    },
  ],
};

test("business card quote: cheapest by default, every option listed cheapest first, product + shipping split", async () => {
  const m = mockFetch([json(200, bcQuote)]);
  const q = await createGelatoProvider({ fetch: m.fetch, env: bcEnv }).getQuote({
    testMode: false,
    mode: "ship_to_host",
    country: "US",
    quantity: 100,
    item: "business_card",
    to: host,
  });
  const sent = JSON.parse(String(m.calls[0]!.init.body));
  assert.deepEqual(sent.products, [{ itemReferenceId: "quote-business-cards", productUid: "cards_pf_bx_test", quantity: 100 }]);
  assert.equal(q.costCents, 2190 + 573);
  assert.equal(q.productCostCents, 2190);
  assert.equal(q.shippingCostCents, 573);
  assert.equal(q.shipmentMethodUid, "usps_ground_advantage");
  assert.deepEqual(
    q.shippingOptions?.map((o) => [o.shipmentMethodUid, o.name, o.priceCents, o.minDays, o.maxDays, o.type]),
    [
      ["usps_ground_advantage", "USPS Ground Advantage", 573, 6, 7, "normal"],
      ["usps_priority_mail_standard", "USPS Priority Mail", 959, 5, 6, "express"],
    ],
  );
});

test("business card quote: a chosen shipping method is priced; an unknown one falls back to the cheapest", async () => {
  const g = (r: Response) => createGelatoProvider({ fetch: mockFetch([r]).fetch, env: bcEnv });
  const base = { testMode: false, mode: "ship_to_host" as const, country: "US", quantity: 100, item: "business_card" as const, to: host };
  const fast = await g(json(200, bcQuote)).getQuote({ ...base, shipmentMethodUid: "usps_priority_mail_standard" });
  assert.equal(fast.costCents, 2190 + 959);
  assert.equal(fast.maxDays, 6);
  const unknown = await g(json(200, bcQuote)).getQuote({ ...base, shipmentMethodUid: "teleport" });
  assert.equal(unknown.shipmentMethodUid, "usps_ground_advantage");
  // No product price: refused (business cards never fall back to an estimate).
  const noPrice = { quotes: [{ products: [], shipmentMethods: bcQuote.quotes[0]!.shipmentMethods }] };
  await assert.rejects(g(json(200, noPrice)).getQuote(base), PrintProviderError);
});
