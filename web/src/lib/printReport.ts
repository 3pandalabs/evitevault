// Admin "Planning vs actual" for printed cards (infra/plans/printed-cards.md
// section 7): the plan's model next to what the real numbers say.

export const PRINT_PLAN = {
  attachRate: 0.05,
  cardsPerOrder: 60,
  retailPerCardCents: 249,
  costPerCardCents: 91,
  marginPerCardCents: 158,
} as const;

export type PrintActuals = {
  orders: number;
  cards: number;
  retailCents: number;
  costedRetailCents: number;
  costCents: number;
  attachRate: number | null;
  cardsPerOrder: number | null;
  marginPerCardCents: number | null;
  marginPerOrderCents: number | null;
};

export type PlanRow = {
  key: string;
  label: string;
  unit: "percent" | "cents" | "count";
  plan: number;
  actual: number | null;
  /** "ahead" = better than plan, "behind" = worse, "on_plan" within 5%, "no_data". */
  verdict: "ahead" | "behind" | "on_plan" | "no_data";
};

function verdict(plan: number, actual: number | null, lowerIsBetter = false): PlanRow["verdict"] {
  if (actual === null) return "no_data";
  if (plan !== 0 && Math.abs(actual - plan) / Math.abs(plan) <= 0.05) return "on_plan";
  const better = lowerIsBetter ? actual < plan : actual > plan;
  return better ? "ahead" : "behind";
}

/**
 * Average cost per card over orders with a known cost. Cards on costed orders
 * are estimated from the costed share of retail (exact when every order has a
 * cost, the normal case).
 */
export function costPerCardCents(a: Pick<PrintActuals, "cards" | "retailCents" | "costedRetailCents" | "costCents">): number | null {
  if (a.retailCents <= 0 || a.costedRetailCents <= 0) return null;
  const costedCards = (a.cards * a.costedRetailCents) / a.retailCents;
  return costedCards > 0 ? Math.round(a.costCents / costedCards) : null;
}

export function planVsActual(a: PrintActuals): PlanRow[] {
  const sold = a.orders > 0;
  const retailPerCard = sold && a.cards > 0 ? Math.round(a.retailCents / a.cards) : null;
  const cost = sold ? costPerCardCents(a) : null;
  const planMarginPerOrder = PRINT_PLAN.cardsPerOrder * PRINT_PLAN.marginPerCardCents;
  return [
    { key: "attach", label: "Attach rate", unit: "percent", plan: PRINT_PLAN.attachRate, actual: a.attachRate, verdict: verdict(PRINT_PLAN.attachRate, a.attachRate) },
    { key: "cards", label: "Cards per order", unit: "count", plan: PRINT_PLAN.cardsPerOrder, actual: a.cardsPerOrder, verdict: verdict(PRINT_PLAN.cardsPerOrder, a.cardsPerOrder) },
    { key: "retail", label: "Retail per card", unit: "cents", plan: PRINT_PLAN.retailPerCardCents, actual: retailPerCard, verdict: verdict(PRINT_PLAN.retailPerCardCents, retailPerCard) },
    { key: "cost", label: "Provider cost per card", unit: "cents", plan: PRINT_PLAN.costPerCardCents, actual: cost, verdict: verdict(PRINT_PLAN.costPerCardCents, cost, true) },
    { key: "margin_card", label: "Margin per card", unit: "cents", plan: PRINT_PLAN.marginPerCardCents, actual: a.marginPerCardCents, verdict: verdict(PRINT_PLAN.marginPerCardCents, a.marginPerCardCents) },
    { key: "margin_order", label: "Margin per order", unit: "cents", plan: planMarginPerOrder, actual: a.marginPerOrderCents, verdict: verdict(planMarginPerOrder, a.marginPerOrderCents) },
  ];
}

export function formatPlanValue(unit: PlanRow["unit"], v: number | null): string {
  if (v === null) return "—";
  if (unit === "percent") return `${(v * 100).toFixed(1)}%`;
  if (unit === "cents") return `$${(v / 100).toFixed(2)}`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
