// Printed cards, PR 4 (infra/plans/printed-cards.md): the pure rules for
// orders. Stripe routing, per-guest piece status, the order roll-up, the
// submit job's retry and idempotency rules, cancel rules and send dates. No
// db, no env, no network: orderPolicy.test.ts imports this directly.

import { PrintProviderError, type DeliveryMode, type PrintProviderName, type ProviderStatus } from "./providers/types.js";
import { normalizeUsAddress, type UsAddress } from "./address.js";
import { orderStatusFor, transitionDecision, type PrintOrderStatus } from "./policy.js";

// ---------------------------------------------------------------------------
// Stripe: Checkout sessions tagged app=rsvpvault, kind=print.
// ---------------------------------------------------------------------------

export type PrintStripeEvent = {
  type?: string;
  data?: {
    object?: {
      id?: string;
      payment_status?: string;
      payment_intent?: string | null;
      amount_total?: number | null;
      metadata?: Record<string, string> | null;
    };
  };
};

export type PrintWebhookAction =
  | { kind: "none" }
  | { kind: "print_paid"; orderId: string; sessionId: string; paymentIntent: string | null; amountTotal: number | null }
  | { kind: "print_expired"; orderId: string };

/** Only Checkout sessions tagged app=rsvpvault, kind=print are ours. */
export function routePrintEvent(event: PrintStripeEvent): PrintWebhookAction {
  const obj = event.data?.object;
  const meta = obj?.metadata ?? {};
  if (!obj?.id || meta.app !== "rsvpvault" || meta.kind !== "print" || !meta.print_order_id) return { kind: "none" };
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    // "completed" also fires for delayed methods before the money arrives.
    if (obj.payment_status !== "paid") return { kind: "none" };
    return {
      kind: "print_paid",
      orderId: meta.print_order_id,
      sessionId: obj.id,
      paymentIntent: obj.payment_intent ?? null,
      amountTotal: obj.amount_total ?? null,
    };
  }
  if (event.type === "checkout.session.expired") return { kind: "print_expired", orderId: meta.print_order_id };
  return { kind: "none" };
}

/** pay = make it paid; already = a replay or a later state; amount_mismatch = refuse. */
export function decidePrintPaid(
  row: { status: string; chargeCents: number },
  amountTotal: number | null,
): "pay" | "already" | "amount_mismatch" {
  if (row.status !== "pending_payment") return "already";
  if (amountTotal !== null && amountTotal !== row.chargeCents) return "amount_mismatch";
  return "pay";
}

// ---------------------------------------------------------------------------
// Pieces (one per guest for Lob) and the order roll-up.
// ---------------------------------------------------------------------------

export const ITEM_STATUSES = ["pending", "submitted", "printed", "shipped", "delivered", "failed", "cancelled", "returned"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

/**
 * What a provider event does to one piece. Same rules as the order
 * (transitionDecision): a replay or a stale event is a no-op, never an error.
 * A piece still `pending` (not yet created at the provider) can only become
 * submitted, failed or cancelled.
 */
export function itemUpdate(from: ItemStatus, providerStatus: ProviderStatus): { decision: "apply" | "noop" | "reject"; to: ItemStatus } {
  const to = orderStatusFor(providerStatus) as ItemStatus;
  if (from === "pending") {
    return { decision: to === "submitted" || to === "failed" || to === "cancelled" ? "apply" : "reject", to };
  }
  return { decision: transitionDecision(from as PrintOrderStatus, to as PrintOrderStatus), to };
}

const ITEM_PROGRESS: Partial<Record<ItemStatus, number>> = { pending: 0, submitted: 1, printed: 2, shipped: 3, delivered: 4 };

/**
 * The order status its pieces add up to (Lob: one piece per guest). The
 * slowest live piece sets the pace, so "delivered" means every card arrived.
 * Pieces that dropped out (failed, cancelled, returned) only decide the
 * status when no piece is still live. null = no pieces.
 */
export function rollupOrderStatus(items: readonly ItemStatus[]): PrintOrderStatus | null {
  if (items.length === 0) return null;
  const live = items.filter((s) => ITEM_PROGRESS[s] !== undefined);
  if (live.length > 0) {
    const min = Math.min(...live.map((s) => ITEM_PROGRESS[s]!));
    if (min === 0) return "submitting";
    return (["submitted", "submitted", "printed", "shipped", "delivered"] as const)[min];
  }
  if (items.every((s) => s === "cancelled")) return "cancelled";
  if (items.some((s) => s === "returned")) return "returned";
  if (items.some((s) => s === "failed")) return "failed";
  return "cancelled";
}

/** Whether a roll-up should move the order, by the same transition rules. */
export function orderRollupMove(current: PrintOrderStatus, items: readonly ItemStatus[]): PrintOrderStatus | null {
  const next = rollupOrderStatus(items);
  if (!next || next === "submitting") return null;
  return transitionDecision(current, next) === "apply" ? next : null;
}

/** Order statuses that trigger a host email, and which one. */
export function emailFor(to: PrintOrderStatus): "shipped" | "problem" | null {
  if (to === "shipped") return "shipped";
  if (to === "failed" || to === "returned") return "problem";
  return null;
}

// ---------------------------------------------------------------------------
// The submit job: due orders, idempotency, retries.
// ---------------------------------------------------------------------------

export const MAX_SUBMIT_ATTEMPTS = 5;
/** A `submitting` row older than this was left by a dead process: hand it back. */
export const STALE_SUBMITTING_MS = 15 * 60 * 1000;

/** Lob: one key per guest postcard, stable across retries. */
export function lobIdempotencyKey(orderId: string, guestOrItemId: string): string {
  return `${orderId}:${guestOrItemId}`;
}

/** Gelato: our order id is the orderReferenceId, so a retry can find what landed. */
export function gelatoReference(orderId: string): string {
  return `rsvpvault-${orderId}`;
}

/** Exponential backoff after the Nth failed attempt: 1, 4, 16, 64 minutes (capped at 2h). */
export function backoffMs(attempts: number): number {
  const n = Math.max(1, attempts);
  return Math.min(60_000 * 4 ** (n - 1), 2 * 60 * 60 * 1000);
}

export type FailureOutcome =
  | { status: "paid"; nextAttemptAt: Date; refundNeeded: false; alert: false }
  | { status: "failed"; nextAttemptAt: null; refundNeeded: true; alert: true };

/**
 * After a failed submit attempt (attempts = attempts so far, this one
 * included): a transient error goes back to `paid` with backoff until the
 * cap; a permanent one, or the 5th attempt, fails the order for a refund.
 */
export function afterSubmitFailure(attempts: number, err: unknown, now: Date): FailureOutcome {
  const transient = err instanceof PrintProviderError ? err.transient : true;
  if (transient && attempts < MAX_SUBMIT_ATTEMPTS) {
    return { status: "paid", nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)), refundNeeded: false, alert: false };
  }
  return { status: "failed", nextAttemptAt: null, refundNeeded: true, alert: true };
}

/** YYYY-MM-DD of a date's UTC day. */
export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Is a paid order due for submission? Lob holds the postcards itself until
 * send_date, so a Lob order goes at once; Gelato has no scheduling, so we
 * hold the order until its send date.
 */
export function isDue(order: { provider: string; sendDate: string; nextAttemptAt: Date | null }, now: Date): boolean {
  if (order.nextAttemptAt && order.nextAttemptAt.getTime() > now.getTime()) return false;
  if (order.provider === "gelato") return order.sendDate <= isoDay(now);
  return true;
}

/** Lob's send_date: only when it is in the future (today or past = mail now). */
export function lobSendDate(sendDate: string, now: Date): string | undefined {
  return sendDate > isoDay(now) ? sendDate : undefined;
}

/** The pieces still to create: items without a provider piece and not given up on. */
export function piecesToSubmit<T extends { providerPieceId: string | null; status: string }>(items: readonly T[]): T[] {
  return items.filter((i) => !i.providerPieceId && i.status === "pending");
}

// ---------------------------------------------------------------------------
// Checkout inputs.
// ---------------------------------------------------------------------------

/** Lob holds a postcard up to 180 days; we allow the same for both modes. */
export const MAX_SEND_AHEAD_DAYS = 180;

/** A send date is YYYY-MM-DD, not in the past (UTC), at most 180 days ahead. */
export function sendDateProblem(sendDate: string, now: Date): null | "bad_send_date" | "send_date_past" | "send_date_too_far" {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sendDate)) return "bad_send_date";
  const t = Date.parse(`${sendDate}T00:00:00Z`);
  if (Number.isNaN(t) || isoDay(new Date(t)) !== sendDate) return "bad_send_date";
  const today = isoDay(now);
  if (sendDate < today) return "send_date_past";
  const max = isoDay(new Date(Date.parse(`${today}T00:00:00Z`) + MAX_SEND_AHEAD_DAYS * 86_400_000));
  if (sendDate > max) return "send_date_too_far";
  return null;
}

/** Which print products each mode sells. */
export const MODE_PRODUCTS: Record<DeliveryMode, readonly string[]> = {
  mail_to_guests: ["print-6x9", "print-6x9-landscape"],
  ship_to_host: ["print-5x7"],
};

export const MODE_PROVIDER: Record<DeliveryMode, PrintProviderName> = { mail_to_guests: "lob", ship_to_host: "gelato" };

/** The default postcard back: the event, when, and where to reply. */
export function defaultBackMessage(e: { title: string; whenLine: string; rsvpUrl: string }): string {
  return `You're invited: ${e.title}\n${e.whenLine}\n\nPlease RSVP at ${e.rsvpUrl}`;
}

// ---------------------------------------------------------------------------
// Cancel.
// ---------------------------------------------------------------------------

/**
 * local    = nothing at a provider yet: cancel here (refund if it was paid).
 * provider = submitted: ask the provider to cancel each piece / the order.
 * busy     = the job is submitting right now: try again in a minute.
 * no       = too late.
 */
export function cancelPlan(status: PrintOrderStatus): "local" | "provider" | "busy" | "no" {
  if (status === "pending_payment" || status === "paid") return "local";
  if (status === "submitted") return "provider";
  if (status === "submitting") return "busy";
  return "no";
}

/** Host-facing order state (never the internal error). */
export function hostOrderState(status: PrintOrderStatus, refundNeeded: boolean): string {
  switch (status) {
    case "pending_payment":
      return "awaiting_payment";
    case "paid":
    case "submitting":
      return "preparing";
    case "submitted":
    case "printed":
      return "at_printer";
    case "shipped":
      return "on_the_way";
    case "delivered":
      return "delivered";
    case "returned":
      return "returned";
    case "cancelled":
      return refundNeeded ? "cancelled_refund_pending" : "cancelled";
    case "failed":
    case "refund_needed":
      return "problem";
  }
}

// ---------------------------------------------------------------------------
// Who can be mailed, and route gates.
// ---------------------------------------------------------------------------

export type GuestAddressRow = {
  id: string;
  name: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  addressDeliverable: boolean | null;
  rsvpStatus?: string | null;
};

export type ReadyGuest = { id: string; name: string; address: UsAddress; verified: boolean };

/**
 * ready       = a complete US address (Lob's verify did not call it undeliverable)
 * missing     = no address, or a partial / malformed one: the host fixes these
 * undeliverable = Lob's check said it cannot be delivered
 * Guests who declined are left out: nobody mails an invitation to a "no".
 */
export function splitGuestsByAddress(rows: readonly GuestAddressRow[]): {
  ready: ReadyGuest[];
  missing: { id: string; name: string }[];
  undeliverable: { id: string; name: string }[];
} {
  const ready: ReadyGuest[] = [];
  const missing: { id: string; name: string }[] = [];
  const undeliverable: { id: string; name: string }[] = [];
  for (const g of rows) {
    if (g.rsvpStatus === "declined") continue;
    const r = normalizeUsAddress({
      line1: g.addressLine1,
      line2: g.addressLine2,
      city: g.city,
      region: g.region,
      postalCode: g.postalCode,
      country: g.country,
    });
    if (!r.ok || !r.address) {
      missing.push({ id: g.id, name: g.name });
      continue;
    }
    if (g.addressDeliverable === false) {
      undeliverable.push({ id: g.id, name: g.name });
      continue;
    }
    ready.push({ id: g.id, name: g.name, address: r.address, verified: g.addressDeliverable === true });
  }
  return { ready, missing, undeliverable };
}

/** The HTTP answer when a mode cannot be ordered right now (null = go ahead). */
export function checkoutGate(
  select: { ok: true } | { ok: false; reason: string },
  stripeConfigured: boolean,
): null | { code: 404 | 503; error: string; reason?: string } {
  if (!select.ok) {
    // Feature off for this viewer: indistinguishable from no such route.
    if (select.reason === "feature_off") return { code: 404, error: "not_found" };
    return { code: 503, error: "print_unavailable", reason: select.reason };
  }
  if (!stripeConfigured) return { code: 503, error: "print_unavailable", reason: "payments_off" };
  return null;
}

// ---------------------------------------------------------------------------
// Where an order came from (migration 0027): an event's invitation, or a
// greeting mailed as holiday cards to the host's contacts.
// ---------------------------------------------------------------------------

export type PrintSource = "event" | "greeting" | "business_card";

/** The host's page for an order, and who its postcards go to (for emails). */
export function printOrderLinks(
  order: { id: string; source: string; eventId: string | null; greetingId: string | null },
  origin: string,
): { orderUrl: string; audience: "guests" | "contacts" } {
  if (order.source === "business_card") {
    // Admin-only business cards: their own page, shipped to one address.
    return { orderUrl: `${origin}/dashboard/print/business-cards?order=${order.id}`, audience: "contacts" };
  }
  if (order.source === "greeting") {
    return {
      orderUrl: order.greetingId
        ? `${origin}/dashboard/greetings/${order.greetingId}/print?order=${order.id}`
        : `${origin}/dashboard/greetings`,
      audience: "contacts",
    };
  }
  return { orderUrl: `${origin}/dashboard/events/${order.eventId}?tab=invitation#print`, audience: "guests" };
}

/** The default back of a holiday card: the greeting's words and who it's from. */
export function defaultGreetingBackMessage(g: { title: string; message: string | null; from: string | null }): string {
  const parts = [g.title.trim(), (g.message ?? "").trim(), g.from?.trim() ? `From ${g.from.trim()}` : ""].filter(Boolean);
  return parts.join("\n\n").slice(0, 500);
}

/**
 * One Lob postcard request for one order item (the order job). Guest items
 * keep the historic key orderId:guestId; contact items use orderId:contactId;
 * an item whose person was deleted falls back to its own id. Stable across
 * retries, so a retry never mails twice.
 */
export function lobPieceRequest(
  order: { id: string; testMode: boolean; source?: string | null },
  item: {
    id: string;
    guestId: string | null;
    contactId?: string | null;
    name: string;
    line1: string;
    line2: string | null;
    city: string;
    region: string;
    postalCode: string;
    country: string;
  },
  files: { frontUrl: string; backUrl: string },
  sendDate: string | undefined,
) {
  const person = item.guestId ?? item.contactId ?? item.id;
  return {
    testMode: order.testMode,
    idempotencyKey: lobIdempotencyKey(order.id, person),
    orderId: order.id,
    guestId: item.guestId ?? undefined,
    ...(order.source === "greeting" ? { description: `RsvpVault holiday cards ${order.id}` } : {}),
    to: {
      name: item.name,
      line1: item.line1,
      line2: item.line2,
      city: item.city,
      region: item.region,
      postalCode: item.postalCode,
      country: item.country,
    },
    quantity: 1,
    frontUrl: files.frontUrl,
    backUrl: files.backUrl,
    sendDate,
  };
}
