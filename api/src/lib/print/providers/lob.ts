import { createHmac, timingSafeEqual } from "node:crypto";
import { requestJson } from "./http.js";
import {
  PrintProviderError,
  headerValue,
  type CallOptions,
  type CreateOrderRequest,
  type NormalizedEvent,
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

// Lob: US mail-to-each-guest as a 6x9 postcard, USPS First Class
// (infra/plans/printed-cards.md). One Lob postcard per guest; our order id +
// guest id go in the Idempotency-Key and in metadata.
//
// Keys follow the order's test mode, like the 50-cent payments: test orders
// use LOB_API_KEY_TEST (pieces appear in Lob's dashboard, never mailed), real
// orders LOB_API_KEY_LIVE. A missing key is a permanent error, never a
// fallback to the other key.

export const LOB_API = "https://api.lob.com/v1";
export const LOB_POSTCARD_SIZE = "6x9";
export const LOB_MAIL_TYPE = "usps_first_class";
/** Lob Developer plan price for a 6x9 First Class postcard (2026-12-07). */
export const DEFAULT_LOB_POSTCARD_COST_CENTS = 103;
/** First Class: 4-6 business days after the send date. */
export const LOB_MIN_DAYS = 4;
export const LOB_MAX_DAYS = 6;
/** Webhook clock skew we accept, both directions. */
export const LOB_WEBHOOK_TOLERANCE_MS = 5 * 60 * 1000;

/**
 * Lob event type -> normalized status. Checked against GET /v1/event_types
 * with the test key (2026-12-07): every postcard.* type there is listed here
 * except billed, viewed, international_exit and informed_delivery.*, which
 * move nothing. `postcard.failed` / `postcard.rejected` come AFTER a 200 on
 * create (Lob renders asynchronously: a bad file is only found then), so they
 * must fail the piece. There is no `postcard.mailed` type in that list; it is
 * kept in case Lob sends it (the GET's "Mailed" tracking event still counts).
 */
export const LOB_EVENT_STATUS: Record<string, ProviderStatus | null> = {
  "postcard.created": "submitted",
  "postcard.rendered_pdf": null,
  "postcard.rendered_thumbnails": null,
  "postcard.failed": "failed",
  "postcard.rejected": "failed",
  "postcard.deleted": "cancelled",
  "postcard.mailed": "mailed",
  "postcard.in_transit": "in_transit",
  "postcard.in_local_area": "in_transit",
  "postcard.processed_for_delivery": "in_transit",
  "postcard.re-routed": "in_transit",
  "postcard.delivered": "delivered",
  "postcard.returned_to_sender": "returned",
};

/** Tracking event names on GET /postcards/{id} (title case) -> status. */
const LOB_TRACKING_STATUS: Record<string, ProviderStatus> = {
  mailed: "mailed",
  "in transit": "in_transit",
  "in local area": "in_transit",
  "processed for delivery": "in_transit",
  "re-routed": "in_transit",
  delivered: "delivered",
  "returned to sender": "returned",
};

export type LobAddress = {
  name: string;
  address_line1: string;
  address_line2?: string;
  address_city: string;
  address_state: string;
  address_zip: string;
  address_country: string;
};

export function toLobAddress(a: PostalAddress): LobAddress {
  return {
    name: a.name,
    address_line1: a.line1,
    ...(a.line2 ? { address_line2: a.line2 } : {}),
    address_city: a.city,
    address_state: a.region,
    address_zip: a.postalCode,
    address_country: a.country.toUpperCase(),
  };
}

/** The JSON body for POST /postcards (exported for tests). */
export function lobPostcardBody(req: CreateOrderRequest): Record<string, unknown> {
  return {
    description: req.description ?? `RsvpVault print order ${req.orderId}`,
    to: toLobAddress(req.to),
    ...(req.from ? { from: toLobAddress(req.from) } : {}),
    front: req.frontUrl,
    back: req.backUrl,
    size: LOB_POSTCARD_SIZE,
    mail_type: LOB_MAIL_TYPE,
    // UNVERIFIED: Lob asks every mail piece for a use_type; an invitation is
    // personal correspondence, not marketing.
    use_type: "operational",
    ...(req.sendDate ? { send_date: req.sendDate } : {}),
    metadata: {
      app: "rsvpvault",
      order_id: req.orderId,
      ...(req.guestId ? { guest_id: req.guestId } : {}),
      ...(req.testMode ? { test_mode: "1" } : {}),
    },
  };
}

type LobPostcard = {
  id: string;
  /** processed -> rendered, or failed (bad file; reason in failure_reason). */
  status?: string | null;
  send_date?: string | null;
  expected_delivery_date?: string | null;
  deleted?: boolean;
  tracking_events?: { name?: string; time?: string; date_created?: string }[];
};

export type UsVerification = {
  deliverable: boolean;
  /** Lob's raw value: deliverable, deliverable_missing_unit, undeliverable, ... */
  deliverability: string;
  /** Lob's corrected address. */
  address: Omit<PostalAddress, "name">;
};

export function createLobProvider(deps: ProviderDeps = {}): PrintProvider & {
  verifyUsAddress(a: PostalAddress, opts: CallOptions): Promise<UsVerification>;
} {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetch ?? fetch;

  function apiKey(testMode: boolean): string {
    const key = testMode ? env.LOB_API_KEY_TEST : env.LOB_API_KEY_LIVE;
    if (!key) {
      throw new PrintProviderError("lob", "permanent", `not configured (${testMode ? "LOB_API_KEY_TEST" : "LOB_API_KEY_LIVE"})`);
    }
    return key;
  }

  function headers(testMode: boolean, extra: Record<string, string> = {}): Record<string, string> {
    return {
      authorization: `Basic ${Buffer.from(`${apiKey(testMode)}:`).toString("base64")}`,
      accept: "application/json",
      ...extra,
    };
  }

  function toOrder(p: LobPostcard): ProviderOrder {
    const today = new Date().toISOString().slice(0, 10);
    return {
      provider: "lob",
      providerOrderId: p.id,
      status: lobPostcardStatus(p),
      sendDate: p.send_date ? p.send_date.slice(0, 10) : null,
      expectedDeliveryDate: p.expected_delivery_date ?? null,
      trackingUrl: null,
      cancellable: !p.deleted && !!p.send_date && p.send_date.slice(0, 10) >= today && lobPostcardStatus(p) === "submitted",
    };
  }

  return {
    name: "lob",

    async getQuote(req: QuoteRequest): Promise<Quote> {
      // Lob has no quote endpoint: postcard prices are a published rate card.
      if (req.mode !== "mail_to_guests") throw new PrintProviderError("lob", "permanent", "lob only mails postcards to guests");
      if (req.country.toUpperCase() !== "US") throw new PrintProviderError("lob", "permanent", "lob: US addresses only");
      if (!Number.isInteger(req.quantity) || req.quantity < 1) throw new PrintProviderError("lob", "permanent", "bad quantity");
      return {
        provider: "lob",
        costCents: lobPieceCostCents(env.LOB_POSTCARD_COST_CENTS) * req.quantity,
        currency: "USD",
        minDays: LOB_MIN_DAYS,
        maxDays: LOB_MAX_DAYS,
        estimated: true,
      };
    },

    async createOrder(req: CreateOrderRequest): Promise<ProviderOrder> {
      if (req.quantity !== 1) throw new PrintProviderError("lob", "permanent", "one postcard per guest (quantity must be 1)");
      if (!req.backUrl) throw new PrintProviderError("lob", "permanent", "postcard back is required");
      if (!req.idempotencyKey) throw new PrintProviderError("lob", "permanent", "idempotency key is required");
      const p = await requestJson<LobPostcard>("lob", fetchImpl, `${LOB_API}/postcards`, {
        method: "POST",
        headers: headers(req.testMode, { "content-type": "application/json", "idempotency-key": req.idempotencyKey }),
        body: JSON.stringify(lobPostcardBody(req)),
      });
      return toOrder(p);
    },

    async getOrderStatus(id: string, opts: CallOptions): Promise<ProviderOrder> {
      const p = await requestJson<LobPostcard>("lob", fetchImpl, `${LOB_API}/postcards/${encodeURIComponent(id)}`, {
        method: "GET",
        headers: headers(opts.testMode),
      });
      return toOrder(p);
    },

    async cancelOrder(id: string, opts: CallOptions): Promise<ProviderOrder> {
      // Lob cancels a postcard only before its send_date; after that this is a 4xx (permanent).
      const r = await requestJson<{ id?: string; deleted?: boolean }>("lob", fetchImpl, `${LOB_API}/postcards/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: headers(opts.testMode),
      });
      return { provider: "lob", providerOrderId: r.id ?? id, status: "cancelled", cancellable: false };
    },

    async verifyUsAddress(a: PostalAddress, opts: CallOptions): Promise<UsVerification> {
      const r = await requestJson<{
        deliverability?: string;
        primary_line?: string;
        secondary_line?: string;
        components?: { city?: string; state?: string; zip_code?: string; zip_code_plus_4?: string };
      }>("lob", fetchImpl, `${LOB_API}/us_verifications`, {
        method: "POST",
        headers: headers(opts.testMode, { "content-type": "application/json" }),
        body: JSON.stringify({
          primary_line: a.line1,
          ...(a.line2 ? { secondary_line: a.line2 } : {}),
          city: a.city,
          state: a.region,
          zip_code: a.postalCode,
        }),
      });
      const deliverability = r.deliverability ?? "unknown";
      const c = r.components ?? {};
      return {
        deliverable: deliverability.startsWith("deliverable"),
        deliverability,
        address: {
          line1: r.primary_line ?? a.line1,
          line2: r.secondary_line || null,
          city: c.city ?? a.city,
          region: c.state ?? a.region,
          postalCode: c.zip_code ? (c.zip_code_plus_4 ? `${c.zip_code}-${c.zip_code_plus_4}` : c.zip_code) : a.postalCode,
          country: "US",
        },
      };
    },

    parseWebhook(input: WebhookInput): WebhookResult {
      const secret = env.LOB_WEBHOOK_SECRET;
      if (!secret) return { ok: false, reason: "not_configured" };
      const check = verifyLobSignature(
        input.rawBody,
        headerValue(input.headers, "lob-signature"),
        headerValue(input.headers, "lob-signature-timestamp"),
        secret,
        input.now ?? new Date(),
      );
      if (check !== "ok") return { ok: false, reason: check };
      const event = parseLobEvent(input.rawBody);
      if (!event) return { ok: false, reason: "bad_body" };
      return { ok: true, events: [event], mustRefetchStatus: false };
    },
  };
}

/** LOB_POSTCARD_COST_CENTS override, else the Developer-plan 6x9 price. */
export function lobPieceCostCents(override: string | undefined): number {
  const n = Number((override ?? "").trim());
  if (!override || !override.trim() || !Number.isInteger(n) || n < 1 || n > 10_000) return DEFAULT_LOB_POSTCARD_COST_CENTS;
  return n;
}

export function lobPostcardStatus(p: LobPostcard): ProviderStatus {
  if (p.deleted) return "cancelled";
  if ((p.status ?? "").toLowerCase() === "failed") return "failed";
  const events = p.tracking_events ?? [];
  let status: ProviderStatus = "submitted";
  for (const e of events) {
    const s = LOB_TRACKING_STATUS[(e.name ?? "").trim().toLowerCase()];
    if (s) status = s; // Lob lists them oldest first: the last known one wins.
  }
  return status;
}

/**
 * Lob webhook signature: hex HMAC-SHA256 of `${timestamp}.${rawBody}` with
 * the webhook secret, from the Lob-Signature / Lob-Signature-Timestamp
 * headers. Refused when the timestamp is more than 5 minutes off our clock.
 * UNVERIFIED: whether Lob sends the timestamp in seconds or milliseconds; both
 * are accepted (a value above 1e12 is read as milliseconds).
 */
export function verifyLobSignature(
  rawBody: string,
  signature: string | undefined,
  timestamp: string | undefined,
  secret: string,
  now: Date,
): "ok" | "bad_signature" | "stale_timestamp" {
  if (!signature || !timestamp || !secret) return "bad_signature";
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || tsNum <= 0) return "bad_signature";
  const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
  if (Math.abs(now.getTime() - tsMs) > LOB_WEBHOOK_TOLERANCE_MS) return "stale_timestamp";
  const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex"));
  const got = Buffer.from(signature.trim().toLowerCase());
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return "bad_signature";
  return "ok";
}

export function parseLobEvent(rawBody: string): NormalizedEvent | null {
  let body: { id?: unknown; date_created?: unknown; event_type?: { id?: unknown }; body?: { id?: unknown } };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const type = typeof body?.event_type?.id === "string" ? body.event_type.id : null;
  const pieceId = typeof body?.body?.id === "string" ? body.body.id : null;
  if (!type || !pieceId) return null;
  const at = typeof body.date_created === "string" ? new Date(body.date_created) : null;
  return {
    provider: "lob",
    providerEventId: typeof body.id === "string" ? body.id : null,
    providerOrderId: pieceId,
    eventType: type,
    status: LOB_EVENT_STATUS[type] ?? null,
    occurredAt: at && !Number.isNaN(at.getTime()) ? at : null,
    unverifiedMapping: false,
  };
}
