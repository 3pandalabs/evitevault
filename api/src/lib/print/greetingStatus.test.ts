import assert from "node:assert/strict";
import { test } from "node:test";
import { greetingPrintBadges, type GreetingOrderRow } from "./greetingStatus.js";

const row = (o: Partial<GreetingOrderRow>): GreetingOrderRow => ({
  id: "o1",
  greetingId: "g1",
  parentOrderId: null,
  status: "submitted",
  refundNeeded: false,
  quantity: 1,
  mode: "mail_to_guests",
  sendDate: "2026-12-13",
  createdAt: new Date("2026-12-13T01:00:00Z"),
  ...o,
});

test("newest paid order per greeting, counting the rest", () => {
  const m = greetingPrintBadges([
    row({ id: "old", status: "delivered", createdAt: new Date("2026-12-01T00:00:00Z") }),
    row({ id: "new", quantity: 3 }),
    row({ id: "other", greetingId: "g2", status: "paid" }),
  ]);
  assert.deepEqual(m.get("g1"), { state: "at_printer", postcards: 3, packCards: 0, sendDate: "2026-12-13", orders: 2 });
  assert.equal(m.get("g2")?.state, "preparing");
});

test("a mixed order rolls up its hand-out pack part", () => {
  const m = greetingPrintBadges([
    row({ id: "top", quantity: 2 }),
    row({ id: "part", parentOrderId: "top", mode: "ship_to_host", quantity: 10, status: "paid" }),
  ]);
  const b = m.get("g1")!;
  assert.equal(b.postcards, 2);
  assert.equal(b.packCards, 10);
  assert.equal(b.orders, 1);
});

test("a pack-only order has no postcards", () => {
  const b = greetingPrintBadges([row({ mode: "ship_to_host", quantity: 20 })]).get("g1")!;
  assert.equal(b.postcards, 0);
  assert.equal(b.packCards, 20);
});
