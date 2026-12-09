// Admin print reporting (GET /admin/print, /metrics): the pure arithmetic on
// top of the SQL sums, so it is tested without a database.
//
// What counts: an order is "billable" when it was paid, is not test mode,
// belongs to a real customer (REAL_HOST in routes/admin.ts) and did not end up
// refunded as a whole (cancelled, failed, returned, refund_needed). An order
// with refund_needed set but still in flight (one guest's postcard returned)
// stays billable and is highlighted for ops instead.
//
// Margin is retail minus provider cost, summed only over orders whose provider
// cost is known: an order without a quote would otherwise count its whole
// retail as margin.

/** Statuses whose money we keep. Everything else is unpaid or refunded. */
export const BILLABLE_PRINT_STATUSES = ["paid", "submitting", "submitted", "printed", "shipped", "delivered"] as const;

export type PrintTotals = {
  orders: number;
  cards: number;
  retailCents: number;
  /** Orders with a known provider cost, and their retail and cost. */
  costedOrders: number;
  costedRetailCents: number;
  costCents: number;
  /** Real-customer events created in the period... */
  eventsCreated: number;
  /** ...and how many of those have a billable print order. */
  eventsWithPrint: number;
};

export type PrintSummary = PrintTotals & {
  marginCents: number;
  /** null when no order has a known cost yet. */
  marginPerOrderCents: number | null;
  marginPerCardCents: number | null;
  /** 0..1; null when no events were created in the period. */
  attachRate: number | null;
  cardsPerOrder: number | null;
  /** Billable orders with no provider cost (left out of margin). */
  uncostedOrders: number;
};

/** Margin on one order; null when the provider cost is unknown. */
export function orderMarginCents(retailCents: number, providerCostCents: number | null): number | null {
  return providerCostCents === null ? null : retailCents - providerCostCents;
}

/** Attach rate as a 0..1 fraction; null with no events. Never above 1. */
export function attachRate(eventsWithPrint: number, eventsCreated: number): number | null {
  if (eventsCreated <= 0) return null;
  return Math.min(1, Math.max(0, eventsWithPrint) / eventsCreated);
}

export function summarizePrint(t: PrintTotals): PrintSummary {
  const marginCents = t.costedRetailCents - t.costCents;
  // Cards on costed orders are not tracked separately; per-card margin uses
  // the costed share of retail as the weight, which is exact when every order
  // is costed (the normal case) and an estimate otherwise.
  const costedCards = t.retailCents > 0 ? (t.cards * t.costedRetailCents) / t.retailCents : 0;
  return {
    ...t,
    marginCents,
    marginPerOrderCents: t.costedOrders > 0 ? Math.round(marginCents / t.costedOrders) : null,
    marginPerCardCents: costedCards > 0 ? Math.round(marginCents / costedCards) : null,
    attachRate: attachRate(t.eventsWithPrint, t.eventsCreated),
    cardsPerOrder: t.orders > 0 ? Math.round((t.cards / t.orders) * 10) / 10 : null,
    uncostedOrders: Math.max(0, t.orders - t.costedOrders),
  };
}

/**
 * The country an order is reported under: the ship-to country for
 * ship-to-host, else the guests' (item) country, else US (the only country
 * printing is sold in today).
 */
export function printCountry(shipToCountry: string | null | undefined, itemCountry: string | null | undefined): string {
  const c = (shipToCountry || itemCountry || "US").trim().toUpperCase();
  return c || "US";
}

// ---------------------------------------------------------------------------
// Holiday cards (print_orders.source = 'greeting', migration 0027). They count
// in the revenue and margin totals above, and are ALSO reported on their own.
// The attach rate stays events-only: a holiday order has no event.
// ---------------------------------------------------------------------------

export type HolidayTotals = {
  orders: number;
  cards: number;
  retailCents: number;
  costedRetailCents: number;
  costCents: number;
};

export type HolidaySummary = HolidayTotals & {
  marginCents: number;
  /** Share of all billable print retail that came from holiday cards (0..1); null with no retail. */
  shareOfRetail: number | null;
};

export function summarizeHoliday(h: HolidayTotals, allRetailCents: number): HolidaySummary {
  return {
    ...h,
    marginCents: h.costedRetailCents - h.costCents,
    shareOfRetail: allRetailCents > 0 ? Math.min(1, Math.max(0, h.retailCents) / allRetailCents) : null,
  };
}

/** How the admin list labels an order: the event's title, or the greeting's ("Holiday cards" if deleted). */
export function printOrderLabel(source: string, eventTitle: string | null, greetingTitle: string | null): string {
  if (source === "business_card") return "Business cards";
  if (source === "greeting") return greetingTitle ? `Holiday cards: ${greetingTitle}` : "Holiday cards";
  return eventTitle ?? "(deleted event)";
}
