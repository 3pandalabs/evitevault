// Printed cards (infra/plans/printed-cards.md): the pure rules. No db, no env
// reads (overrides are passed in), so the tests import this directly.
//
//   mail_to_guests  Lob 6x9 postcard to each guest     $2.49 a card
//   ship_to_host    Gelato 5x7 card + envelope, boxed  $1.99 a card, packs of 10
//
// Prices are TAX-INCLUSIVE (Anil, 2026-12-07: absorb sales tax for now, no
// Stripe Tax): the host pays exactly retail x quantity, no tax line. Test mode
// charges the 50-cent TEST_PRICE_CENTS through chargeCents(), as every paid
// feature does.

import { chargeCents } from "../testMode/policy.js";
import type { DeliveryMode, ProviderStatus } from "./providers/types.js";

export const DEFAULT_PRINT_PRICE_CENTS: Record<DeliveryMode, number> = {
  mail_to_guests: 249,
  ship_to_host: 199,
};

/** The env var that overrides each mode's per-card price. */
export const PRINT_PRICE_ENV: Record<DeliveryMode, string> = {
  mail_to_guests: "PRINT_PRICE_MAIL_CENTS",
  ship_to_host: "PRINT_PRICE_SHIP_CENTS",
};

export const MIN_CARDS: Record<DeliveryMode, number> = { mail_to_guests: 1, ship_to_host: 10 };
/**
 * Cards come in multiples of this. Gelato's 5x7 product is a PACK of 10 cards
 * + 10 envelopes and its order `quantity` counts packs, so ship-to-host is
 * sold in 10s (10, 20, 30...). Lob is one postcard per guest.
 */
export const CARD_STEP: Record<DeliveryMode, number> = { mail_to_guests: 1, ship_to_host: 10 };
export const GELATO_CARDS_PER_PACK = 10;
/** A sanity cap per order (well above any real guest list). */
export const MAX_CARDS = 2000;

/** Per-card price from the env override when it is a sane integer (50..10000 cents), else the default. */
export function printPriceCents(mode: DeliveryMode, override: string | undefined): number {
  const n = Number((override ?? "").trim());
  if (!override || !override.trim() || !Number.isInteger(n) || n < 50 || n > 10_000) {
    return DEFAULT_PRINT_PRICE_CENTS[mode];
  }
  return n;
}

export type PricedOrder =
  | {
      ok: true;
      unitCents: number;
      quantity: number;
      /** What the order is worth at real prices (tax included). */
      retailCents: number;
      /** What Stripe actually charges: retail, or 50 cents in test mode. */
      chargeCents: number;
      taxCents: 0;
      taxInclusive: true;
      testMode: boolean;
    }
  | { ok: false; reason: "bad_quantity" | "below_minimum" | "above_maximum" | "not_pack_multiple"; min: number; max: number; step: number };

export function priceOrder(args: { mode: DeliveryMode; quantity: number; unitCents: number; testMode: boolean }): PricedOrder {
  const min = MIN_CARDS[args.mode];
  const step = CARD_STEP[args.mode];
  const q = args.quantity;
  const no = (reason: "bad_quantity" | "below_minimum" | "above_maximum" | "not_pack_multiple") =>
    ({ ok: false, reason, min, max: MAX_CARDS, step }) as const;
  if (!Number.isInteger(q) || q < 1) return no("bad_quantity");
  if (q < min) return no("below_minimum");
  if (q > MAX_CARDS) return no("above_maximum");
  if (q % step !== 0) return no("not_pack_multiple");
  const retailCents = args.unitCents * q;
  return {
    ok: true,
    unitCents: args.unitCents,
    quantity: q,
    retailCents,
    chargeCents: chargeCents(retailCents, args.testMode),
    taxCents: 0,
    taxInclusive: true,
    testMode: args.testMode,
  };
}

/** Margin = retail - provider cost. marginBps is of retail; 0 retail = 0 bps. */
export function margin(retailCents: number, providerCostCents: number): { marginCents: number; marginBps: number } {
  const marginCents = retailCents - providerCostCents;
  const marginBps = retailCents > 0 ? Math.round((marginCents * 10_000) / retailCents) : 0;
  return { marginCents, marginBps };
}

/** Markup over cost in basis points (cost 103, retail 249 -> 14175). 0 cost = 0. */
export function markupBps(retailCents: number, providerCostCents: number): number {
  if (providerCostCents <= 0) return 0;
  return Math.round(((retailCents - providerCostCents) * 10_000) / providerCostCents);
}

/** Retail from a provider cost plus a markup, rounded UP to the cent (never under the markup). */
export function retailFromCost(providerCostCents: number, bps: number): number {
  return Math.ceil((providerCostCents * (10_000 + bps)) / 10_000);
}

// ---------------------------------------------------------------------------
// Cutoffs and delivery windows.
// ---------------------------------------------------------------------------

export const DEFAULT_CUTOFF_DAYS: Record<DeliveryMode, number> = { mail_to_guests: 7, ship_to_host: 5 };
export const CUTOFF_ENV: Record<DeliveryMode, string> = {
  mail_to_guests: "PRINT_CUTOFF_MAIL_DAYS",
  ship_to_host: "PRINT_CUTOFF_SHIP_DAYS",
};
/** Lob First Class: send date + 4-6 business days. */
export const LOB_DELIVERY_DAYS = { min: 4, max: 6 } as const;
/** Ship-to-host fallback when no Gelato quote is at hand (UNVERIFIED estimate). */
export const DEFAULT_SHIP_DELIVERY_DAYS = { min: 3, max: 7 } as const;
/** Arriving fewer than this many days before the event is a warning. */
export const WARN_BUFFER_DAYS = 3;

export function cutoffDays(mode: DeliveryMode, override: string | undefined): number {
  const n = Number((override ?? "").trim());
  if (!override || !override.trim() || !Number.isInteger(n) || n < 0 || n > 90) return DEFAULT_CUTOFF_DAYS[mode];
  return n;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** Adds business days (Mon-Fri; US holidays are NOT skipped) to a date's UTC day. */
export function addBusinessDays(from: Date, days: number): Date {
  let t = utcDay(from);
  let left = days;
  while (left > 0) {
    t += DAY_MS;
    const dow = new Date(t).getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return new Date(t);
}

// Holiday calendar (UNVERIFIED estimates, 2026-12-08). Lob does not produce
// mail on Dec 24-25 and Dec 31-Jan 1; USPS does not deliver on its fixed-date
// holidays. Floating holidays (Thanksgiving, MLK...) are not modelled.
/** MM-DD days Lob does not produce. */
export const LOB_CLOSED_DAYS: readonly string[] = ["12-24", "12-25", "12-31", "01-01"];
/** MM-DD fixed-date USPS holidays (no delivery). */
export const USPS_HOLIDAYS: readonly string[] = ["01-01", "07-04", "11-11", "12-25"];
/** The first business days of a postcard's window are Lob's production. */
export const LOB_PRODUCTION_DAYS = 2;

const mmdd = (t: number) => new Date(t).toISOString().slice(5, 10);

/**
 * Adds delivery business days to a send date: weekends and USPS holidays never
 * count, and for mailed postcards the first LOB_PRODUCTION_DAYS also skip
 * Lob's closed days. Ship-to-host (Gelato) only skips weekends and USPS
 * holidays. Same as addBusinessDays outside the holidays.
 */
export function addDeliveryDays(from: Date, days: number, mode: DeliveryMode): Date {
  let t = utcDay(from);
  let counted = 0;
  while (counted < days) {
    t += DAY_MS;
    const dow = new Date(t).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const md = mmdd(t);
    if (USPS_HOLIDAYS.includes(md)) continue;
    if (mode === "mail_to_guests" && counted < LOB_PRODUCTION_DAYS && LOB_CLOSED_DAYS.includes(md)) continue;
    counted++;
  }
  return new Date(t);
}

export type CutoffCheck = {
  result: "ok" | "warn" | "block";
  reason: null | "send_after_event" | "inside_cutoff" | "arrives_too_late" | "tight";
  earliestArrival: Date;
  latestArrival: Date;
  /** Whole UTC days from the send date to the event day. */
  daysBeforeEvent: number;
};

/**
 * Can an order sent on `sendDate` arrive before the event? Days compare as
 * UTC calendar days. Blocks when the send date is not before the event, when
 * it is inside the mode's cutoff, or when the latest estimated arrival is on
 * or after the event day; warns when it lands within WARN_BUFFER_DAYS.
 * `providerMaxDays` (business days) comes from the quote; Lob's is 6.
 */
export function checkCutoff(
  eventStart: Date,
  sendDate: Date,
  mode: DeliveryMode,
  providerMaxDays?: number | null,
  opts: { providerMinDays?: number | null; cutoffDays?: number } = {},
): CutoffCheck {
  const fallback = mode === "mail_to_guests" ? LOB_DELIVERY_DAYS : DEFAULT_SHIP_DELIVERY_DAYS;
  const maxDays = providerMaxDays ?? fallback.max;
  const minDays = Math.min(opts.providerMinDays ?? fallback.min, maxDays);
  const earliestArrival = addDeliveryDays(sendDate, minDays, mode);
  const latestArrival = addDeliveryDays(sendDate, maxDays, mode);
  const eventDay = utcDay(eventStart);
  const daysBeforeEvent = Math.round((eventDay - utcDay(sendDate)) / DAY_MS);
  const base = { earliestArrival, latestArrival, daysBeforeEvent };
  const cutoff = opts.cutoffDays ?? DEFAULT_CUTOFF_DAYS[mode];

  if (daysBeforeEvent <= 0) return { result: "block", reason: "send_after_event", ...base };
  if (daysBeforeEvent < cutoff) return { result: "block", reason: "inside_cutoff", ...base };
  if (latestArrival.getTime() >= eventDay) return { result: "block", reason: "arrives_too_late", ...base };
  if (eventDay - latestArrival.getTime() < WARN_BUFFER_DAYS * DAY_MS) return { result: "warn", reason: "tight", ...base };
  return { result: "ok", reason: null, ...base };
}

// ---------------------------------------------------------------------------
// Holiday cards: an optional "arrive by" date instead of an event.
// ---------------------------------------------------------------------------

export type ArriveByCheck = {
  result: "ok" | "warn" | "block";
  reason: null | "arrive_by_before_send" | "arrives_too_late" | "tight";
  earliestArrival: Date;
  latestArrival: Date;
};

/**
 * Can cards sent on `sendDate` arrive by `arriveBy` (inclusive)? No date = no
 * deadline, only the window. Blocks when the latest estimated arrival is after
 * it; warns when it lands on the day itself.
 */
export function checkArriveBy(
  sendDate: Date,
  mode: DeliveryMode,
  arriveBy: Date | null,
  providerMaxDays?: number | null,
  providerMinDays?: number | null,
): ArriveByCheck {
  const fallback = mode === "mail_to_guests" ? LOB_DELIVERY_DAYS : DEFAULT_SHIP_DELIVERY_DAYS;
  const maxDays = providerMaxDays ?? fallback.max;
  const minDays = Math.min(providerMinDays ?? fallback.min, maxDays);
  const earliestArrival = addDeliveryDays(sendDate, minDays, mode);
  const latestArrival = addDeliveryDays(sendDate, maxDays, mode);
  const base = { earliestArrival, latestArrival };
  if (!arriveBy) return { result: "ok", reason: null, ...base };
  const by = utcDay(arriveBy);
  if (by <= utcDay(sendDate)) return { result: "block", reason: "arrive_by_before_send", ...base };
  if (latestArrival.getTime() > by) return { result: "block", reason: "arrives_too_late", ...base };
  if (latestArrival.getTime() === by) return { result: "warn", reason: "tight", ...base };
  return { result: "ok", reason: null, ...base };
}

/**
 * The last send date whose latest estimated arrival is on or before
 * `arriveBy` (null when none in the 60 days before it).
 */
export function latestSendDate(arriveBy: Date, mode: DeliveryMode, providerMaxDays?: number | null): Date | null {
  const max = providerMaxDays ?? (mode === "mail_to_guests" ? LOB_DELIVERY_DAYS.max : DEFAULT_SHIP_DELIVERY_DAYS.max);
  const by = utcDay(arriveBy);
  for (let t = by - DAY_MS; t >= by - 60 * DAY_MS; t -= DAY_MS) {
    if (addDeliveryDays(new Date(t), max, mode).getTime() <= by) return new Date(t);
  }
  return null;
}

export type HolidaySeason = {
  occasion: "new_year";
  label: string;
  /** YYYY-MM-DD the cards should arrive by. */
  arriveBy: string;
  /** YYYY-MM-DD: the last day to order (send) postcards for that, an estimate. */
  orderBy: string;
  estimated: true;
};

/**
 * The seasonal "Mail Happy New Year cards" banner: from November 1 until the
 * last day an order can still make January 1 (computed from the delivery
 * window, not a fixed date). null outside that.
 */
export function holidaySeason(today: Date): HolidaySeason | null {
  const month = today.getUTCMonth();
  if (month !== 10 && month !== 11) return null;
  const arriveBy = new Date(Date.UTC(today.getUTCFullYear() + 1, 0, 1));
  const orderBy = latestSendDate(arriveBy, "mail_to_guests");
  if (!orderBy || orderBy.getTime() < utcDay(today)) return null;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { occasion: "new_year", label: "Happy New Year", arriveBy: iso(arriveBy), orderBy: iso(orderBy), estimated: true };
}

// ---------------------------------------------------------------------------
// Order status transitions.
// ---------------------------------------------------------------------------

export const PRINT_ORDER_STATUSES = [
  "pending_payment",
  "paid",
  "submitting",
  "submitted",
  "printed",
  "shipped",
  "delivered",
  "failed",
  "cancelled",
  "returned",
  "refund_needed",
] as const;
export type PrintOrderStatus = (typeof PRINT_ORDER_STATUSES)[number];

const ALLOWED: Record<PrintOrderStatus, readonly PrintOrderStatus[]> = {
  pending_payment: ["paid", "cancelled"],
  paid: ["submitting", "cancelled", "refund_needed"],
  // submitting -> paid = a transient failure released back for a retry.
  submitting: ["submitted", "paid", "failed"],
  // Provider events can skip steps (a postcard has no "printed" event).
  submitted: ["printed", "shipped", "delivered", "returned", "cancelled", "failed"],
  printed: ["shipped", "delivered", "returned", "failed"],
  shipped: ["delivered", "returned"],
  delivered: [],
  failed: ["refund_needed"],
  cancelled: ["refund_needed"],
  returned: ["refund_needed"],
  refund_needed: [],
};

/** Forward progress after submission; a late event for an earlier step is a no-op, not an error. */
const PROGRESS: Partial<Record<PrintOrderStatus, number>> = { submitted: 1, printed: 2, shipped: 3, delivered: 4 };

/**
 * apply  = make the move.
 * noop   = a replay (same status) or a stale provider event for a step already
 *          passed (in_transit after delivered): answer 200, change nothing.
 * reject = not a legal move.
 */
export function transitionDecision(from: PrintOrderStatus, to: PrintOrderStatus): "apply" | "noop" | "reject" {
  if (from === to) return "noop";
  if (ALLOWED[from].includes(to)) return "apply";
  const a = PROGRESS[from];
  const b = PROGRESS[to];
  if (a !== undefined && b !== undefined && b < a) return "noop";
  return "reject";
}

export function canTransition(from: PrintOrderStatus, to: PrintOrderStatus): boolean {
  return transitionDecision(from, to) === "apply";
}

/** A provider's normalized status as an order status (mailed / in transit = shipped). */
export function orderStatusFor(s: ProviderStatus): PrintOrderStatus {
  switch (s) {
    case "submitted":
      return "submitted";
    case "printed":
      return "printed";
    case "mailed":
    case "shipped":
    case "in_transit":
      return "shipped";
    case "delivered":
      return "delivered";
    case "returned":
      return "returned";
    case "cancelled":
      return "cancelled";
    case "failed":
      return "failed";
  }
}
