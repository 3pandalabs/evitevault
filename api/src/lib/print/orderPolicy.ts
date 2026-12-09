// Printed cards, PR 4 (infra/plans/printed-cards.md): the pure rules for
// orders. Stripe routing, per-guest piece status, the order roll-up, the
// submit job's retry and idempotency rules, cancel rules and send dates. No
// db, no env, no network: orderPolicy.test.ts imports this directly.

import { PrintProviderError, type DeliveryMode, type PrintProviderName, type ProviderStatus } from "./providers/types.js";
import { normalizeUsAddress, type UsAddress } from "./address.js";
import { orderStatusFor, priceOrder, transitionDecision, type PrintOrderStatus } from "./policy.js";
import { chargeCents } from "../testMode/policy.js";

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

/** What is stored now (maybe partial): the print page pre-fills its "add address" form with it. */
export type StoredAddress = {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
};

/** A person who can't be mailed (yet), with what is stored for them. */
export type UnmailablePerson = { id: string; name: string; address: StoredAddress };

/**
 * ready       = a complete US address (Lob's verify did not call it undeliverable)
 * missing     = no address, or a partial / malformed one: the host fixes these
 * undeliverable = Lob's check said it cannot be delivered
 * Guests who declined are left out: nobody mails an invitation to a "no".
 */
export function splitGuestsByAddress(rows: readonly GuestAddressRow[]): {
  ready: ReadyGuest[];
  missing: UnmailablePerson[];
  undeliverable: UnmailablePerson[];
} {
  const ready: ReadyGuest[] = [];
  const missing: UnmailablePerson[] = [];
  const undeliverable: UnmailablePerson[] = [];
  for (const g of rows) {
    if (g.rsvpStatus === "declined") continue;
    const stored: StoredAddress = {
      addressLine1: g.addressLine1,
      addressLine2: g.addressLine2,
      city: g.city,
      region: g.region,
      postalCode: g.postalCode,
    };
    const r = normalizeUsAddress({
      line1: g.addressLine1,
      line2: g.addressLine2,
      city: g.city,
      region: g.region,
      postalCode: g.postalCode,
      country: g.country,
    });
    if (!r.ok || !r.address) {
      missing.push({ id: g.id, name: g.name, address: stored });
      continue;
    }
    if (g.addressDeliverable === false) {
      undeliverable.push({ id: g.id, name: g.name, address: stored });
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

// ---------------------------------------------------------------------------
// Mixed orders (migration 0029): in ONE checkout the host picks, per person,
// "Mail it" (a Lob postcard) or "Digital only" (no paper; the digital invite
// or greeting is not touched), and may add packs of cards shipped to
// themselves to hand out (Gelato). Stored as two print_orders rows: the
// postcards order, and its pack PART (parent_order_id = the order). With only
// one of the two it is a plain single-mode order. Each row keeps its own
// status, retries, idempotency and webhooks; these rules add them up.
// ---------------------------------------------------------------------------

export type MixedRequest = { postcards: number; packCards: number };

/** At least one postcard or one pack; counts are whole and not negative. */
export function mixedOrderProblem(r: MixedRequest): null | "nothing_to_print" | "bad_quantity" {
  const whole = (n: number) => Number.isInteger(n) && n >= 0;
  if (!whole(r.postcards) || !whole(r.packCards)) return "bad_quantity";
  if (r.postcards === 0 && r.packCards === 0) return "nothing_to_print";
  return null;
}

/** The parts an order has, postcards first (the first one holds the Stripe session). */
export function mixedModes(r: MixedRequest): DeliveryMode[] {
  const modes: DeliveryMode[] = [];
  if (r.postcards > 0) modes.push("mail_to_guests");
  if (r.packCards > 0) modes.push("ship_to_host");
  return modes;
}

export type MixedLine = {
  mode: DeliveryMode;
  /** Postcards, or cards in the packs. */
  quantity: number;
  /** Packs of 10 (ship to me); null for postcards. */
  packs: number | null;
  unitCents: number;
  /** Price of one pack; null for postcards. */
  packCents: number | null;
  retailCents: number;
  /** This part's share of the one Stripe charge (test mode: all of it on the first part). */
  chargeCents: number;
};

export type MixedPrice =
  | { ok: true; lines: MixedLine[]; retailCents: number; chargeCents: number; testMode: boolean }
  | { ok: false; reason: string; mode?: DeliveryMode; min?: number; max?: number; step?: number };

/**
 * One price for the whole order: postcards x price + packs x pack price.
 * Each part is priced by priceOrder (minimums, packs of 10), so a pack count
 * that is not whole packs is refused exactly as before. Test mode charges
 * 50 cents for the WHOLE order, booked on the first part.
 */
export function priceMixedOrder(args: {
  postcards: number;
  packCards: number;
  unitCents: Record<DeliveryMode, number>;
  testMode: boolean;
  cardsPerPack: number;
}): MixedPrice {
  const problem = mixedOrderProblem({ postcards: args.postcards, packCards: args.packCards });
  if (problem) return { ok: false, reason: problem };
  const lines: MixedLine[] = [];
  for (const mode of mixedModes({ postcards: args.postcards, packCards: args.packCards })) {
    const quantity = mode === "mail_to_guests" ? args.postcards : args.packCards;
    const p = priceOrder({ mode, quantity, unitCents: args.unitCents[mode], testMode: false });
    if (!p.ok) return { ok: false, reason: p.reason, mode, min: p.min, max: p.max, step: p.step };
    const ship = mode === "ship_to_host";
    lines.push({
      mode,
      quantity,
      packs: ship ? quantity / args.cardsPerPack : null,
      unitCents: p.unitCents,
      packCents: ship ? p.unitCents * args.cardsPerPack : null,
      retailCents: p.retailCents,
      chargeCents: p.retailCents,
    });
  }
  const retailCents = lines.reduce((n, l) => n + l.retailCents, 0);
  const charge = chargeCents(retailCents, args.testMode);
  if (args.testMode) lines.forEach((l, i) => (l.chargeCents = i === 0 ? charge : 0));
  return { ok: true, lines, retailCents, chargeCents: charge, testMode: args.testMode };
}

const CUTOFF_RANK = { ok: 0, warn: 1, block: 2 } as const;

/** The worst of the parts' cutoff checks (block > warn > ok); null for none. */
export function worstCutoff<T extends { result: "ok" | "warn" | "block" }>(checks: readonly T[]): T | null {
  let worst: T | null = null;
  for (const c of checks) if (!worst || CUTOFF_RANK[c.result] > CUTOFF_RANK[worst.result]) worst = c;
  return worst;
}

const PART_PROGRESS: Partial<Record<PrintOrderStatus, number>> = {
  paid: 0,
  submitting: 1,
  submitted: 2,
  printed: 3,
  shipped: 4,
  delivered: 5,
};

/**
 * The status of a whole order from its parts' statuses (the postcards and
 * the pack). Unpaid while any part is unpaid; otherwise the slowest live part
 * sets the pace (like pieces in rollupOrderStatus), and a part that dropped
 * out (cancelled, failed, returned) only decides when nothing is live. Each
 * part's own status is still shown next to it. null = no parts.
 */
export function rollupPartsStatus(parts: readonly PrintOrderStatus[]): PrintOrderStatus | null {
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  if (parts.includes("pending_payment")) return "pending_payment";
  const live = parts.filter((s) => PART_PROGRESS[s] !== undefined);
  if (live.length > 0) return live.reduce((a, b) => (PART_PROGRESS[b]! < PART_PROGRESS[a]! ? b : a));
  if (parts.every((s) => s === "cancelled")) return "cancelled";
  if (parts.includes("failed")) return "failed";
  if (parts.includes("refund_needed")) return "refund_needed";
  if (parts.includes("returned")) return "returned";
  return "cancelled";
}

/** The host-facing state of a whole order (refund pending if any part needs one). */
export function mixedHostState(parts: readonly { status: PrintOrderStatus; refundNeeded: boolean }[]): string | null {
  const status = rollupPartsStatus(parts.map((p) => p.status));
  if (!status) return null;
  return hostOrderState(status, parts.some((p) => p.refundNeeded));
}

/**
 * Cancelling a whole order: each part by the existing rules (cancelPlan).
 * busy = a part is being sent right now, try again (nothing is touched);
 * no = no part can be cancelled any more; go = cancel the parts that can be.
 */
export function mixedCancelPlan(parts: readonly PrintOrderStatus[]): "go" | "busy" | "no" {
  const plans = parts.map(cancelPlan);
  if (plans.some((p) => p === "busy")) return "busy";
  if (plans.every((p) => p === "no")) return "no";
  return "go";
}

/** What one Stripe Checkout pays for: the order plus its part. */
export function groupChargeCents(rows: readonly { chargeCents: number }[]): number {
  return rows.reduce((n, r) => n + r.chargeCents, 0);
}

/**
 * Which part of a mixed order a row is, for the ops alert (null = a plain
 * single-mode order): refunds of a mixed order are per part.
 */
export function mixedPartLabel(order: { id: string; deliveryMode: string; parentOrderId: string | null }, partId: string | null): string | null {
  if (order.parentOrderId) return `Cards to hand out (Gelato pack part) of mixed order ${order.parentOrderId}. The postcards part is separate: refund only this part.`;
  if (partId) return `Postcards (Lob) of mixed order ${order.id}. Its cards-to-hand-out part ${partId} is separate: refund only this part.`;
  return null;
}
