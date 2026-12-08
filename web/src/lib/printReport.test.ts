import { describe, expect, it } from "vitest";
import { PRINT_PLAN, costPerCardCents, formatPlanValue, planVsActual } from "./printReport";

const onPlan = {
  orders: 2,
  cards: 120,
  retailCents: 29880,
  costedRetailCents: 29880,
  costCents: 10920,
  attachRate: 0.05,
  cardsPerOrder: 60,
  marginPerCardCents: 158,
  marginPerOrderCents: 9480,
};

describe("PRINT_PLAN", () => {
  it("margin per card is retail minus cost", () => {
    expect(PRINT_PLAN.retailPerCardCents - PRINT_PLAN.costPerCardCents).toBe(PRINT_PLAN.marginPerCardCents);
  });
});

describe("costPerCardCents", () => {
  it("divides cost by cards", () => {
    expect(costPerCardCents(onPlan)).toBe(91);
  });
  it("weights cards by the costed share of retail", () => {
    // 3 orders of 60, one without a cost: 120 costed cards.
    expect(costPerCardCents({ cards: 180, retailCents: 44820, costedRetailCents: 29880, costCents: 10920 })).toBe(91);
  });
  it("is null without costed sales", () => {
    expect(costPerCardCents({ cards: 0, retailCents: 0, costedRetailCents: 0, costCents: 0 })).toBeNull();
    expect(costPerCardCents({ cards: 60, retailCents: 14940, costedRetailCents: 0, costCents: 0 })).toBeNull();
  });
});

describe("planVsActual", () => {
  it("the plan's own numbers are on plan everywhere", () => {
    const rows = planVsActual(onPlan);
    expect(rows.map((r) => r.verdict)).toEqual(Array(6).fill("on_plan"));
    expect(rows.find((r) => r.key === "margin_order")?.plan).toBe(9480);
  });

  it("no sales: every money row has no data, attach can still be 0", () => {
    const rows = planVsActual({ ...onPlan, orders: 0, cards: 0, retailCents: 0, costedRetailCents: 0, costCents: 0, attachRate: 0, cardsPerOrder: null, marginPerCardCents: null, marginPerOrderCents: null });
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.attach.verdict).toBe("behind");
    expect(by.attach.actual).toBe(0);
    for (const k of ["cards", "retail", "cost", "margin_card", "margin_order"]) expect(by[k].verdict).toBe("no_data");
  });

  it("lower cost is ahead, smaller orders are behind", () => {
    const rows = planVsActual({ ...onPlan, cards: 60, cardsPerOrder: 30, costCents: 4800, retailCents: 14940, costedRetailCents: 14940 });
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.cost.actual).toBe(80);
    expect(by.cost.verdict).toBe("ahead");
    expect(by.cards.verdict).toBe("behind");
  });
});

describe("formatPlanValue", () => {
  it("formats each unit", () => {
    expect(formatPlanValue("percent", 0.05)).toBe("5.0%");
    expect(formatPlanValue("cents", 158)).toBe("$1.58");
    expect(formatPlanValue("count", 60)).toBe("60");
    expect(formatPlanValue("count", 42.5)).toBe("42.5");
    expect(formatPlanValue("cents", null)).toBe("—");
  });
});
