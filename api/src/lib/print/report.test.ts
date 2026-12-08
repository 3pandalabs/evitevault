import { test } from "node:test";
import assert from "node:assert/strict";
import { PRINT_ORDER_STATUSES } from "./policy.js";
import { BILLABLE_PRINT_STATUSES, attachRate, orderMarginCents, printCountry, summarizePrint } from "./report.js";

test("orderMarginCents: retail minus cost, null without a cost", () => {
  assert.equal(orderMarginCents(14940, 5460), 9480);
  assert.equal(orderMarginCents(500, 700), -200);
  assert.equal(orderMarginCents(14940, null), null);
});

test("attachRate: fraction of events, null with none, capped at 1", () => {
  assert.equal(attachRate(5, 100), 0.05);
  assert.equal(attachRate(0, 10), 0);
  assert.equal(attachRate(3, 0), null);
  assert.equal(attachRate(4, 2), 1);
});

test("summarizePrint: the plan's model reproduces $1.58 a card", () => {
  // 2 orders x 60 cards at $2.49 retail and $0.91 cost.
  const s = summarizePrint({
    orders: 2,
    cards: 120,
    retailCents: 29880,
    costedOrders: 2,
    costedRetailCents: 29880,
    costCents: 10920,
    eventsCreated: 40,
    eventsWithPrint: 2,
  });
  assert.equal(s.marginCents, 18960);
  assert.equal(s.marginPerOrderCents, 9480);
  assert.equal(s.marginPerCardCents, 158);
  assert.equal(s.attachRate, 0.05);
  assert.equal(s.cardsPerOrder, 60);
  assert.equal(s.uncostedOrders, 0);
});

test("summarizePrint: uncosted orders stay out of margin", () => {
  const s = summarizePrint({
    orders: 3,
    cards: 90,
    retailCents: 22410,
    costedOrders: 2,
    costedRetailCents: 14940,
    costCents: 5460,
    eventsCreated: 0,
    eventsWithPrint: 0,
  });
  assert.equal(s.marginCents, 9480);
  assert.equal(s.marginPerOrderCents, 4740);
  assert.equal(s.uncostedOrders, 1);
  assert.equal(s.attachRate, null);
  assert.equal(s.cardsPerOrder, 30);
});

test("summarizePrint: nothing sold yet gives nulls, not NaN", () => {
  const s = summarizePrint({
    orders: 0,
    cards: 0,
    retailCents: 0,
    costedOrders: 0,
    costedRetailCents: 0,
    costCents: 0,
    eventsCreated: 12,
    eventsWithPrint: 0,
  });
  assert.equal(s.marginCents, 0);
  assert.equal(s.marginPerOrderCents, null);
  assert.equal(s.marginPerCardCents, null);
  assert.equal(s.cardsPerOrder, null);
  assert.equal(s.attachRate, 0);
});

test("printCountry: ship-to, then item, then US", () => {
  assert.equal(printCountry("ca", "US"), "CA");
  assert.equal(printCountry(null, "us"), "US");
  assert.equal(printCountry(undefined, null), "US");
  assert.equal(printCountry("", ""), "US");
});

test("billable statuses are real statuses and leave out unpaid and refunded ends", () => {
  for (const s of BILLABLE_PRINT_STATUSES) assert.ok((PRINT_ORDER_STATUSES as readonly string[]).includes(s));
  for (const s of ["pending_payment", "cancelled", "failed", "returned", "refund_needed"]) {
    assert.ok(!(BILLABLE_PRINT_STATUSES as readonly string[]).includes(s));
  }
});
