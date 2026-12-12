import assert from "node:assert/strict";
import { test } from "node:test";
import { gelatoPaymentProblems, lobFundingHolds, newIssues } from "./fundingPolicy.js";

test("Lob: only pieces on a funding hold", () => {
  const holds = lobFundingHolds([
    { id: "psc_1", lob_credits_funding_status: "funding_hold", metadata: { order_id: "o1" }, date_created: "2026-12-13T01:46:46Z" },
    { id: "psc_2", lob_credits_funding_status: "funded" },
    { id: "psc_3", lob_credits_funding_status: "funding_hold", deleted: true },
    { id: "psc_4" },
  ]);
  assert.deepEqual(holds, [{ id: "psc_1", orderId: "o1", createdAt: "2026-12-13T01:46:46Z", detail: "funding hold" }]);
});

test("Gelato: refused, on hold, or pending too long; never drafts or cancelled", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  const problems = gelatoPaymentProblems(
    [
      { id: "a", orderType: "order", financialStatus: "refused", orderReferenceId: "rsvpvault-o1", createdAt: "2026-12-13T11:59:00Z" },
      { id: "b", orderType: "order", financialStatus: "pending", createdAt: "2026-12-13T11:00:00Z" },
      { id: "c", orderType: "order", financialStatus: "pending", createdAt: "2026-12-13T08:00:00Z" },
      { id: "d", orderType: "draft", financialStatus: "refused" },
      { id: "e", orderType: "order", financialStatus: "paid", fulfillmentStatus: "on_hold" },
      { id: "f", orderType: "order", financialStatus: "canceled", fulfillmentStatus: "on_hold" },
      { id: "g", orderType: "order", financialStatus: "paid", fulfillmentStatus: "printed" },
    ],
    now,
  );
  assert.deepEqual(problems.map((p) => p.id), ["a", "c", "e"]);
  assert.equal(problems[0].orderId, "o1");
});

test("each issue is alerted once", () => {
  const alerted = new Set<string>();
  assert.deepEqual(newIssues([{ provider: "lob", id: "1" }], alerted), ["lob:1"]);
  assert.deepEqual(newIssues([{ provider: "lob", id: "1" }, { provider: "gelato", id: "1" }], alerted), ["gelato:1"]);
});
