// Printed cards (infra/plans/printed-cards.md, PR 3): the provider contract.
// Every print vendor (Lob for postcards mailed to each guest, Gelato for a box
// of cards shipped to the host) sits behind this one interface, so the order
// job and the webhooks never know which vendor they talk to.
//
// Pure types plus the shared error class and two tiny helpers. No env, no db.

export const PRINT_PROVIDERS = ["lob", "gelato"] as const;
export type PrintProviderName = (typeof PRINT_PROVIDERS)[number];

export const DELIVERY_MODES = ["mail_to_guests", "ship_to_host"] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

/**
 * What a provider says about one order or piece, normalized. `mailed` (Lob:
 * handed to USPS) and `shipped` (Gelato: left the printer) both mean "on its
 * way"; policy.ts folds them into the order status `shipped`.
 */
export const PROVIDER_STATUSES = [
  "submitted",
  "printed",
  "mailed",
  "shipped",
  "in_transit",
  "delivered",
  "returned",
  "cancelled",
  "failed",
] as const;
export type ProviderStatus = (typeof PROVIDER_STATUSES)[number];

export type PostalAddress = {
  name: string;
  line1: string;
  line2?: string | null;
  city: string;
  /** US state code for US addresses. */
  region: string;
  postalCode: string;
  /** ISO 3166-1 alpha-2. US only for now. */
  country: string;
  /** Gelato wants an email on the shipping address (the host's). */
  email?: string | null;
  phone?: string | null;
};

export type QuoteRequest = {
  testMode: boolean;
  mode: DeliveryMode;
  country: string;
  quantity: number;
  /** Ship-to-host: the host's address (Gelato quotes per destination). */
  to?: PostalAddress;
  /** Ship-to-host: a file URL improves Gelato's quote; optional. */
  fileUrl?: string;
  /** Our order id, used as the provider's reference where it has one. */
  orderId?: string;
};

export type Quote = {
  provider: PrintProviderName;
  /** Total provider cost for the whole quantity, shipping included, in cents. */
  costCents: number;
  currency: "USD";
  /** Business days from the send/production date. */
  minDays: number;
  maxDays: number;
  /** True when the cost is our configured estimate, not a live provider quote. */
  estimated: boolean;
  shipmentMethodUid?: string;
};

export type CreateOrderRequest = {
  testMode: boolean;
  /** Sent as the provider's idempotency key (Lob) or order reference (Gelato). */
  idempotencyKey: string;
  orderId: string;
  /** Lob: one postcard per guest. */
  guestId?: string;
  to: PostalAddress;
  /** Lob: optional return address. */
  from?: PostalAddress;
  quantity: number;
  /** Public (or presigned) PDF URLs. Lob needs both sides; Gelato uses front. */
  frontUrl: string;
  backUrl?: string;
  /** YYYY-MM-DD. Lob holds the piece until then; Gelato has no scheduling. */
  sendDate?: string;
  description?: string;
  shipmentMethodUid?: string;
};

export type ProviderOrder = {
  provider: PrintProviderName;
  providerOrderId: string;
  status: ProviderStatus;
  /** YYYY-MM-DD when the provider gives one. */
  sendDate?: string | null;
  expectedDeliveryDate?: string | null;
  trackingUrl?: string | null;
  /** Lob: false once the send date has passed. */
  cancellable?: boolean;
};

export type CallOptions = { testMode: boolean };

export type WebhookInput = {
  rawBody: string;
  headers: Record<string, string | string[] | undefined>;
  /** Gelato: the secret token from the webhook URL path. */
  urlToken?: string;
  now?: Date;
};

export type NormalizedEvent = {
  provider: PrintProviderName;
  providerEventId: string | null;
  /** Lob: the postcard id (one per guest). Gelato: the order id. */
  providerOrderId: string;
  /** Raw provider event name, kept for logs. */
  eventType: string;
  /** null = an event we accept but that changes no status (e.g. postcard.rendered_pdf). */
  status: ProviderStatus | null;
  occurredAt: Date | null;
  /** True when the event-name-to-status mapping is not confirmed in provider docs. */
  unverifiedMapping: boolean;
};

export type WebhookResult =
  | {
      ok: true;
      events: NormalizedEvent[];
      /**
       * Gelato webhooks are not signed: the body is only a hint. The caller MUST
       * re-read each order with getOrderStatus() and use that, never the body.
       */
      mustRefetchStatus: boolean;
    }
  | { ok: false; reason: "bad_signature" | "stale_timestamp" | "bad_token" | "not_configured" | "bad_body" };

export interface PrintProvider {
  readonly name: PrintProviderName;
  getQuote(req: QuoteRequest): Promise<Quote>;
  createOrder(req: CreateOrderRequest): Promise<ProviderOrder>;
  getOrderStatus(providerOrderId: string, opts: CallOptions): Promise<ProviderOrder>;
  cancelOrder(providerOrderId: string, opts: CallOptions): Promise<ProviderOrder>;
  parseWebhook(input: WebhookInput): WebhookResult;
}

/** Injected into the adapters so tests can mock HTTP and env. */
export type ProviderDeps = {
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
};

/**
 * transient = retry with backoff (network, timeout, 408/425/429, 5xx).
 * permanent = stop and mark the order failed (bad request, auth, not found,
 * not configured). The order job decides with this.
 */
export type PrintErrorKind = "transient" | "permanent";

export class PrintProviderError extends Error {
  readonly kind: PrintErrorKind;
  readonly provider: PrintProviderName;
  readonly httpStatus: number | null;
  constructor(provider: PrintProviderName, kind: PrintErrorKind, message: string, httpStatus: number | null = null) {
    super(`${provider}: ${message}`);
    this.name = "PrintProviderError";
    this.provider = provider;
    this.kind = kind;
    this.httpStatus = httpStatus;
  }
  get transient(): boolean {
    return this.kind === "transient";
  }
}

export function classifyHttpStatus(status: number): PrintErrorKind {
  if (status === 408 || status === 425 || status === 429 || status >= 500) return "transient";
  return "permanent";
}

/** Case-insensitive single header value (Fastify lowercases, tests may not). */
export function headerValue(headers: WebhookInput["headers"], name: string): string | undefined {
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== want) continue;
    return Array.isArray(v) ? v[0] : v;
  }
  return undefined;
}
