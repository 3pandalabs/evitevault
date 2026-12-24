import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shapeNudgeCounts, shapeReferralRows } from "./shape.js";

describe("/metrics referral section", () => {
  it("has exactly code + four counts per row, numbers coerced, sorted", () => {
    const rows = shapeReferralRows([
      { code: "ZED9", signups: "4", activated: 3, qualified: 1, flagged: "1", user_id: "leak", email: "a@b.c" },
      { code: "ABC1", signups: 2, activated: 0, qualified: 0, flagged: 0 },
    ]);
    assert.deepEqual(rows, [
      { code: "ABC1", signups: 2, activated: 0, qualified: 0, flagged: 0 },
      { code: "ZED9", signups: 4, activated: 3, qualified: 1, flagged: 1 },
    ]);
    for (const r of rows) assert.deepEqual(Object.keys(r), ["code", "signups", "activated", "qualified", "flagged"]);
  });

  it("nudges = {due, nudged, converted}, zeros when empty", () => {
    assert.deepEqual(shapeNudgeCounts({ due: "5", nudged: 3, converted: 1, extra: 9 }), { due: 5, nudged: 3, converted: 1 });
    assert.deepEqual(shapeNudgeCounts(undefined), { due: 0, nudged: 0, converted: 0 });
  });
});
