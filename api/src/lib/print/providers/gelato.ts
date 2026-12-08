import { createHash, timingSafeEqual } from "node:crypto";
import { requestJson } from "./http.js";
import {
  PrintProviderError,
  type CallOptions,
  type CreateOrderRequest,
  type PostalAddress,
  type PrintProvider,
  type ProviderDeps,
  type ProviderOrder,
  type ProviderStatus,
  type Quote,
  type QuoteRequest,
  type WebhookInput,
  type WebhookResult,
} from "./types.js";

// Gelato Order API v4: a box of 5x7 flat cards + envelopes shipped to the HOST
// (infra/plans/printed-cards.md). One shipping address per order.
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
  shipment?: { maxDeliveryDate?: string };
};

type GelatoQuoteResponse = {
  quotes?: {
    products?: { price?: number | string; currency?: string }[];
    shipmentMethods?: {
      shipmentMethodUid?: string;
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

  function productUid(): string {
    // TODO(printed cards PR 5): the 5x7 flat card + envelope product UID needs a
    // logged-in Gelato product lookup; until then it must be set in env.
    const uid = env.GELATO_PRODUCT_UID_5X7;
    if (!uid) throw new PrintProviderError("gelato", "permanent", "not configured (GELATO_PRODUCT_UID_5X7)");
    return uid;
  }

  function toOrder(o: GelatoOrder): ProviderOrder {
    const tracking = o.items?.flatMap((i) => i.fulfillments ?? []).find((f) => f.trackingUrl)?.trackingUrl ?? null;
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
      if (!Number.isInteger(req.quantity) || req.quantity < 1) throw new PrintProviderError("gelato", "permanent", "bad quantity");
      const ref = req.orderId ?? "quote";
      const body = {
        orderReferenceId: ref,
        customerReferenceId: ref,
        currency: "USD",
        allowMultipleQuotes: false,
        recipient: toGelatoAddress(req.to),
        products: [
          {
            itemReferenceId: `${ref}-cards`,
            productUid: productUid(),
            quantity: req.quantity,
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
      // Cheapest shipping; the products' prices are for the whole quantity.
      const ship = methods.reduce((a, b) => (toCents(b.price) < toCents(a.price) ? b : a));
      const productCents = (q.products ?? []).reduce((s, p) => s + toCents(p.price ?? 0), 0);
      return {
        provider: "gelato",
        costCents: productCents + toCents(ship.price),
        currency: "USD",
        minDays: ship.minDeliveryDays ?? ship.maxDeliveryDays ?? 0,
        maxDays: ship.maxDeliveryDays ?? ship.minDeliveryDays ?? 0,
        estimated: false,
        ...(ship.shipmentMethodUid ? { shipmentMethodUid: ship.shipmentMethodUid } : {}),
      };
    },

    async createOrder(req: CreateOrderRequest): Promise<ProviderOrder> {
      if (!Number.isInteger(req.quantity) || req.quantity < 1) throw new PrintProviderError("gelato", "permanent", "bad quantity");
      if (!req.idempotencyKey) throw new PrintProviderError("gelato", "permanent", "idempotency key is required");
      const o = await requestJson<GelatoOrder>("gelato", fetchImpl, `${GELATO_API}/orders`, {
        method: "POST",
        headers: headers({ "content-type": "application/json" }),
        body: JSON.stringify(gelatoOrderBody(req, productUid())),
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
     * made twice. UNVERIFIED: the search body shape (orderReferenceIds) comes
     * from Gelato's OpenAPI copy, not a live call.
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

/** The JSON body for POST /orders (exported for tests). */
export function gelatoOrderBody(req: CreateOrderRequest, productUid: string): Record<string, unknown> {
  return {
    orderType: req.testMode ? "draft" : "order",
    orderReferenceId: req.idempotencyKey,
    customerReferenceId: req.orderId,
    currency: "USD",
    items: [
      {
        itemReferenceId: `${req.orderId}-cards`,
        productUid,
        quantity: req.quantity,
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
