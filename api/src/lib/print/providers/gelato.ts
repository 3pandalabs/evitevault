import { createHash, timingSafeEqual } from "node:crypto";
import { requestJson } from "./http.js";
import { DEFAULT_SHIP_DELIVERY_DAYS, GELATO_CARDS_PER_PACK } from "../policy.js";
import {
  PrintProviderError,
  type CallOptions,
  type CreateOrderRequest,
  type PostalAddress,
  type PrintProvider,
  type ProviderDeps,
  type ProviderOrder,
  type PrintItem,
  type ProviderStatus,
  type Quote,
  type QuoteRequest,
  type ShippingOption,
  type WebhookInput,
  type WebhookResult,
} from "./types.js";

// Gelato Order API v4: a box of 5x7 flat cards + envelopes shipped to the HOST
// (infra/plans/printed-cards.md). One shipping address per order.
//
// - The product (GELATO_PRODUCT_UID_5X7, env only) is a PACK of 10 flat 5R
//   (5x7in) portrait cards, printed both sides (cl_4-4), with 10 envelopes.
//   Gelato's `quantity` counts PACKS: our requests carry CARDS (always a
//   multiple of 10, see policy.ts CARD_STEP) and are divided by 10 here.
// - Business cards (admin only, lib/print/businessCard.ts): the product is
//   GELATO_PRODUCT_UID_BUSINESS_CARD (3.5 x 2in "BX", two-sided). Its
//   `quantity` counts single CARDS, not packs (checked with orders:quote,
//   2026-12-09: 100 cards = quantity 100, $21.90).
// - Two-sided: the file is ONE 2-page PDF (page 1 front, page 2 back) sent as
//   {type: "default"}. UNVERIFIED against a real order (PRINTING.md).
//
// - One key (GELATO_API_KEY, header X-API-KEY). Test mode = orderType "draft":
//   Gelato stores the order and never produces it. There is no sandbox.
// - No idempotency header was found in Gelato's docs: our idempotency key goes
//   in orderReferenceId, so a retry after a timeout can be matched up by
//   reference. UNVERIFIED that Gelato rejects a duplicate reference.
// - Webhooks are NOT signed. We accept one only when the token in its URL
//   equals GELATO_WEBHOOK_TOKEN, and even then the body is only a hint:
//   parseWebhook returns mustRefetchStatus = true and the caller must GET the
//   order and use that status.
// - Docs returned 403 when researched; shapes come from Gelato's OpenAPI copy.

export const GELATO_API = "https://order.gelatoapis.com/v4";

/**
 * Gelato fulfillmentStatus -> normalized. UNVERIFIED list (from the OpenAPI
 * copy). Anything unknown is treated as still "submitted".
 */
export const GELATO_STATUS: Record<string, ProviderStatus> = {
  draft: "submitted",
  created: "submitted",
  uploading: "submitted",
  passed: "submitted",
  pending_approval: "submitted",
  on_hold: "submitted",
  in_production: "submitted",
  printed: "printed",
  shipped: "shipped",
  in_transit: "in_transit",
  delivered: "delivered",
  returned: "returned",
  canceled: "cancelled",
  cancelled: "cancelled",
  failed: "failed",
};

/** Before production a Gelato order can still be cancelled. */
const GELATO_CANCELLABLE = new Set(["draft", "created", "uploading", "passed", "pending_approval", "on_hold"]);

/** Our cost per pack of 10 (Gelato, 2026-12-07: US $5.84 before shipping). */
export const DEFAULT_GELATO_PACK_COST_CENTS = 584;

/** GELATO_PACK_COST_CENTS override when it is a sane integer (1..100000), else the default. */
export function gelatoPackCostCents(override: string | undefined): number {
  const n = Number((override ?? "").trim());
  if (!override || !override.trim() || !Number.isInteger(n) || n < 1 || n > 100_000) return DEFAULT_GELATO_PACK_COST_CENTS;
  return n;
}

/** Gelato packs for a card count: a whole number of packs of 10, else a permanent error. */
export function gelatoPacks(cards: number): number {
  if (!Number.isInteger(cards) || cards < GELATO_CARDS_PER_PACK || cards % GELATO_CARDS_PER_PACK !== 0) {
    throw new PrintProviderError("gelato", "permanent", `quantity ${String(cards)} is not a whole number of packs of ${GELATO_CARDS_PER_PACK}`);
  }
  return cards / GELATO_CARDS_PER_PACK;
}

/**
 * Our cost estimate without a live quote: packs x GELATO_PACK_COST_CENTS,
 * shipping not included (it needs the host's address). Delivery days are the
 * policy fallback.
 */
export function gelatoEstimate(cards: number, env: Record<string, string | undefined> = process.env): Quote {
  return {
    provider: "gelato",
    costCents: gelatoPacks(cards) * gelatoPackCostCents(env.GELATO_PACK_COST_CENTS),
    currency: "USD",
    minDays: DEFAULT_SHIP_DELIVERY_DAYS.min,
    maxDays: DEFAULT_SHIP_DELIVERY_DAYS.max,
    estimated: true,
  };
}

/** Largest business-card quantity we send in one order (Gelato's price list goes to 1000+). */
export const GELATO_MAX_BUSINESS_CARDS = 10_000;

/** Gelato's line quantity for an item: packs of 10 for the 5x7 cards, single cards for business cards. */
export function gelatoQuantity(item: PrintItem | undefined, cards: number): number {
  if ((item ?? "card") === "card") return gelatoPacks(cards);
  if (!Number.isInteger(cards) || cards < 1 || cards > GELATO_MAX_BUSINESS_CARDS) {
    throw new PrintProviderError("gelato", "permanent", `business card quantity ${String(cards)} is out of range`);
  }
  return cards;
}

/** The item reference on the Gelato line (kept stable: retries reuse it). */
export function gelatoItemReference(orderRef: string, item: PrintItem | undefined): string {
  return (item ?? "card") === "business_card" ? `${orderRef}-business-cards` : `${orderRef}-cards`;
}

export function gelatoStatus(fulfillmentStatus: string | undefined | null): ProviderStatus {
  return GELATO_STATUS[(fulfillmentStatus ?? "").trim().toLowerCase()] ?? "submitted";
}

export type GelatoAddress = {
  firstName: string;
  lastName: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  postCode: string;
  country: string;
  email?: string;
  phone?: string;
};

export function toGelatoAddress(a: PostalAddress): GelatoAddress {
  const parts = a.name.trim().split(/\s+/);
  const firstName = parts[0] ?? "";
  const lastName = parts.slice(1).join(" ") || firstName;
  return {
    firstName,
    lastName,
    addressLine1: a.line1,
    ...(a.line2 ? { addressLine2: a.line2 } : {}),
    city: a.city,
    state: a.region,
    postCode: a.postalCode,
    country: a.country.toUpperCase(),
    ...(a.email ? { email: a.email } : {}),
    ...(a.phone ? { phone: a.phone } : {}),
  };
}

/** Decimal money from Gelato (e.g. 12.34) -> integer cents. */
export function toCents(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  if (!Number.isFinite(n) || n < 0) throw new PrintProviderError("gelato", "permanent", `bad price ${String(v)}`);
  return Math.round(n * 100);
}

type GelatoOrder = {
  id: string;
  orderReferenceId?: string;
  fulfillmentStatus?: string;
  items?: { fulfillments?: { trackingUrl?: string; trackingCode?: string }[] }[];
  /** A real order's GET has shipment.packages[] (empty on a draft, 2026-12-07). */
  shipment?: { maxDeliveryDate?: string | null; packages?: { trackingUrl?: string | null; trackingCode?: string | null }[] | null } | null;
};

type GelatoQuoteResponse = {
  quotes?: {
    products?: { price?: number | string; currency?: string }[];
    shipmentMethods?: {
      shipmentMethodUid?: string;
      name?: string;
      type?: string;
      price?: number | string;
      currency?: string;
      minDeliveryDays?: number;
      maxDeliveryDays?: number;
    }[];
  }[];
};

export function createGelatoProvider(deps: ProviderDeps = {}): PrintProvider & {
  findByReference(reference: string, opts: CallOptions): Promise<ProviderOrder | null>;
} {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetch ?? fetch;

  function headers(extra: Record<string, string> = {}): Record<string, string> {
    const key = env.GELATO_API_KEY;
    if (!key) throw new PrintProviderError("gelato", "permanent", "not configured (GELATO_API_KEY)");
    return { "x-api-key": key, accept: "application/json", ...extra };
  }

  function productUid(item: PrintItem = "card"): string {
    // Env only, no default in code. Chosen products (PRINTING.md): the cards-us
    // pack of 10 5R cards, 350gsm silk, 4-4, with envelopes; and the 3.5 x 2in
    // business card.
    const name = item === "business_card" ? "GELATO_PRODUCT_UID_BUSINESS_CARD" : "GELATO_PRODUCT_UID_5X7";
    const uid = env[name];
    if (!uid) throw new PrintProviderError("gelato", "permanent", `not configured (${name})`);
    return uid;
  }

  function toOrder(o: GelatoOrder): ProviderOrder {
    const tracking =
      o.shipment?.packages?.find((pk) => pk.trackingUrl)?.trackingUrl ??
      o.items?.flatMap((i) => i.fulfillments ?? []).find((f) => f.trackingUrl)?.trackingUrl ??
      null;
    const raw = (o.fulfillmentStatus ?? "").toLowerCase();
    return {
      provider: "gelato",
      providerOrderId: o.id,
      status: gelatoStatus(o.fulfillmentStatus),
      sendDate: null,
      expectedDeliveryDate: o.shipment?.maxDeliveryDate?.slice(0, 10) ?? null,
      trackingUrl: tracking,
      cancellable: GELATO_CANCELLABLE.has(raw),
    };
  }

  return {
    name: "gelato",

    async getQuote(req: QuoteRequest): Promise<Quote> {
      if (req.mode !== "ship_to_host") throw new PrintProviderError("gelato", "permanent", "gelato only ships to the host");
      if (!req.to) throw new PrintProviderError("gelato", "permanent", "a shipping address is required for a quote");
      const item = req.item ?? "card";
      const quantity = gelatoQuantity(item, req.quantity);
      const ref = req.orderId ?? "quote";
      const body = {
        orderReferenceId: ref,
        customerReferenceId: ref,
        currency: "USD",
        allowMultipleQuotes: false,
        recipient: toGelatoAddress(req.to),
        products: [
          {
            itemReferenceId: gelatoItemReference(ref, item),
            productUid: productUid(item),
            quantity,
            ...(req.fileUrl ? { files: [{ type: "default", url: req.fileUrl }] } : {}),
          },
        ],
      };
      const r = await requestJson<GelatoQuoteResponse>("gelato", fetchImpl, `${GELATO_API}/orders:quote`, {
        method: "POST",
        headers: headers({ "content-type": "application/json" }),
        body: JSON.stringify(body),
      });
      const q = r.quotes?.[0];
      const methods = (q?.shipmentMethods ?? []).filter((m) => m.price !== undefined);
      if (!q || methods.length === 0) throw new PrintProviderError("gelato", "permanent", "no quote returned");
      for (const x of [...(q.products ?? []), ...methods]) {
        if (x.currency && x.currency.toUpperCase() !== "USD") {
          throw new PrintProviderError("gelato", "permanent", `quote in ${x.currency}, expected USD`);
        }
      }
      // The chosen shipping method when it is offered, else the cheapest.
      // The products' prices are for the whole quantity; when the quote has
      // none, packs x GELATO_PACK_COST_CENTS stands in (5x7 cards only).
      const cheapest = methods.reduce((a, b) => (toCents(b.price) < toCents(a.price) ? b : a));
      const ship = (req.shipmentMethodUid && methods.find((m) => m.shipmentMethodUid === req.shipmentMethodUid)) || cheapest;
      const quotedProductCents = (q.products ?? []).reduce((s, p) => s + toCents(p.price ?? 0), 0);
      if (quotedProductCents <= 0 && item !== "card") throw new PrintProviderError("gelato", "permanent", "no product price in the quote");
      const productCents = quotedProductCents > 0 ? quotedProductCents : quantity * gelatoPackCostCents(env.GELATO_PACK_COST_CENTS);
      const shippingCents = toCents(ship.price);
      const shippingOptions: ShippingOption[] = methods
        .filter((m) => m.shipmentMethodUid)
        .map((m) => ({
          shipmentMethodUid: m.shipmentMethodUid!,
          name: m.name?.trim() || m.shipmentMethodUid!,
          priceCents: toCents(m.price),
          minDays: m.minDeliveryDays ?? m.maxDeliveryDays ?? 0,
          maxDays: m.maxDeliveryDays ?? m.minDeliveryDays ?? 0,
          type: m.type ?? null,
        }))
        .sort((a, b) => a.priceCents - b.priceCents || a.maxDays - b.maxDays);
      return {
        provider: "gelato",
        costCents: productCents + shippingCents,
        currency: "USD",
        minDays: ship.minDeliveryDays ?? ship.maxDeliveryDays ?? 0,
        maxDays: ship.maxDeliveryDays ?? ship.minDeliveryDays ?? 0,
        estimated: false,
        ...(ship.shipmentMethodUid ? { shipmentMethodUid: ship.shipmentMethodUid } : {}),
        productCostCents: productCents,
        shippingCostCents: shippingCents,
        shippingOptions,
      };
    },

    async createOrder(req: CreateOrderRequest): Promise<ProviderOrder> {
      gelatoQuantity(req.item, req.quantity);
      if (!req.idempotencyKey) throw new PrintProviderError("gelato", "permanent", "idempotency key is required");
      const o = await requestJson<GelatoOrder>("gelato", fetchImpl, `${GELATO_API}/orders`, {
        method: "POST",
        headers: headers({ "content-type": "application/json" }),
        body: JSON.stringify(gelatoOrderBody(req, productUid(req.item ?? "card"))),
      });
      return toOrder(o);
    },

    async getOrderStatus(id: string, _opts: CallOptions): Promise<ProviderOrder> {
      const o = await requestJson<GelatoOrder>("gelato", fetchImpl, `${GELATO_API}/orders/${encodeURIComponent(id)}`, {
        method: "GET",
        headers: headers(),
      });
      return toOrder(o);
    },

    /**
     * The order a reference id created, if any. Called by the order job before
     * it retries a create that timed out, so a request that did land is not
     * made twice. Checked live 2026-12-07: orderReferenceIds finds a draft.
     */
    async findByReference(reference: string, _opts: CallOptions): Promise<ProviderOrder | null> {
      const r = await requestJson<{ orders?: GelatoOrder[] }>("gelato", fetchImpl, `${GELATO_API}/orders:search`, {
        method: "POST",
        headers: headers({ "content-type": "application/json" }),
        body: JSON.stringify({ orderReferenceIds: [reference], limit: 1 }),
      });
      const hit = (r.orders ?? []).find((o) => o.orderReferenceId === reference && o.id);
      return hit ? toOrder(hit) : null;
    },

    async cancelOrder(id: string, _opts: CallOptions): Promise<ProviderOrder> {
      await requestJson<unknown>("gelato", fetchImpl, `${GELATO_API}/orders/${encodeURIComponent(id)}:cancel`, {
        method: "POST",
        headers: headers(),
      });
      return { provider: "gelato", providerOrderId: id, status: "cancelled", cancellable: false };
    },

    parseWebhook(input: WebhookInput): WebhookResult {
      const expected = env.GELATO_WEBHOOK_TOKEN;
      if (!expected) return { ok: false, reason: "not_configured" };
      if (!gelatoTokenMatches(input.urlToken, expected)) return { ok: false, reason: "bad_token" };
      let body: { id?: unknown; event?: unknown; orderId?: unknown; fulfillmentStatus?: unknown; created?: unknown };
      try {
        body = JSON.parse(input.rawBody);
      } catch {
        return { ok: false, reason: "bad_body" };
      }
      if (typeof body?.orderId !== "string" || !body.orderId) return { ok: false, reason: "bad_body" };
      const at = typeof body.created === "string" ? new Date(body.created) : null;
      return {
        ok: true,
        mustRefetchStatus: true,
        events: [
          {
            provider: "gelato",
            providerEventId: typeof body.id === "string" ? body.id : null,
            providerOrderId: body.orderId,
            eventType: typeof body.event === "string" ? body.event : "unknown",
            // A hint only: unsigned. The caller re-reads with getOrderStatus().
            status: typeof body.fulfillmentStatus === "string" ? gelatoStatus(body.fulfillmentStatus) : null,
            occurredAt: at && !Number.isNaN(at.getTime()) ? at : null,
            unverifiedMapping: true,
          },
        ],
      };
    },
  };
}

/**
 * The JSON body for POST /orders (exported for tests). req.quantity is in
 * CARDS; Gelato gets packs for the 5x7 cards and cards for business cards.
 * req.frontUrl is the 2-page PDF (front, back).
 */
export function gelatoOrderBody(req: CreateOrderRequest, productUid: string): Record<string, unknown> {
  return {
    orderType: req.testMode ? "draft" : "order",
    orderReferenceId: req.idempotencyKey,
    customerReferenceId: req.orderId,
    currency: "USD",
    items: [
      {
        itemReferenceId: gelatoItemReference(req.orderId, req.item),
        productUid,
        quantity: gelatoQuantity(req.item, req.quantity),
        // One 2-page PDF: page 1 front, page 2 back. UNVERIFIED (PRINTING.md).
        files: [{ type: "default", url: req.frontUrl }],
      },
    ],
    shippingAddress: toGelatoAddress(req.to),
    ...(req.shipmentMethodUid ? { shipmentMethodUid: req.shipmentMethodUid } : {}),
    metadata: [
      { key: "app", value: "rsvpvault" },
      { key: "order_id", value: req.orderId },
      ...(req.testMode ? [{ key: "test_mode", value: "1" }] : []),
    ],
  };
}

/** Constant-time token check (both sides hashed first so lengths always match). */
export function gelatoTokenMatches(got: string | undefined, expected: string): boolean {
  if (!got || !expected) return false;
  const a = createHash("sha256").update(got).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
