import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { referralActionCounts, type ReferredUserFacts } from "./policy.js";
import { shapeNudgeCounts, shapeReferralRows } from "./shape.js";

describe("/metrics referral section", () => {
  const zero = { event_created: 0, invites_sent: 0, got_5_rsvps: 0 };

  it("has exactly code + four counts + actions per row, numbers coerced, sorted", () => {
    const rows = shapeReferralRows([
      { code: "ZED9", signups: "4", activated: 3, qualified: 1, flagged: "1", user_id: "leak", email: "a@b.c" },
      { code: "ABC1", signups: 2, activated: 0, qualified: 0, flagged: 0 },
    ]);
    assert.deepEqual(rows, [
      { code: "ABC1", signups: 2, activated: 0, qualified: 0, flagged: 0, actions: zero },
      { code: "ZED9", signups: 4, activated: 3, qualified: 1, flagged: 1, actions: zero },
    ]);
    for (const r of rows) {
      assert.deepEqual(Object.keys(r), ["code", "signups", "activated", "qualified", "flagged", "actions"]);
      assert.deepEqual(Object.keys(r.actions), ["event_created", "invites_sent", "got_5_rsvps"]);
    }
  });

  it("attaches each code's own action counts, zeros for a code with none", () => {
    const actions = new Map([["ZED9", { event_created: 3, invites_sent: 2, got_5_rsvps: 1 }]]);
    const rows = shapeReferralRows(
      [
        { code: "ZED9", signups: 4, activated: 3, qualified: 1, flagged: 1 },
        { code: "ABC1", signups: 2, activated: 0, qualified: 0, flagged: 0 },
      ],
      actions,
    );
    assert.deepEqual(rows[0].actions, zero);
    assert.deepEqual(rows[1].actions, { event_created: 3, invites_sent: 2, got_5_rsvps: 1 });
  });

  it("nudges = {due, nudged, converted}, zeros when empty", () => {
    assert.deepEqual(shapeNudgeCounts({ due: "5", nudged: 3, converted: 1, extra: 9 }), { due: 5, nudged: 3, converted: 1 });
    assert.deepEqual(shapeNudgeCounts(undefined), { due: 0, nudged: 0, converted: 0 });
  });
});

describe("/metrics referral actions (distinct referred users per action)", () => {
  const f = (code: string, events: number, invitesSent: number, topEventRsvps: number, flagged = false): ReferredUserFacts => ({
    code,
    flagged,
    events,
    invitesSent,
    topEventRsvps,
  });

  it("counts each user once per action, at the thresholds", () => {
    const m = referralActionCounts([
      f("ABC1", 7, 40, 12), // many events/guests: still one user for each action
      f("ABC1", 1, 5, 5), // exactly at both thresholds
      f("ABC1", 1, 4, 4), // just under: event only
      f("ABC1", 0, 0, 0), // signed up, did nothing
    ]);
    assert.deepEqual(m.get("ABC1"), { event_created: 3, invites_sent: 2, got_5_rsvps: 2 });
  });

  it("excludes flagged users from every action", () => {
    const m = referralActionCounts([f("ABC1", 3, 20, 9, true), f("ABC1", 1, 6, 0)]);
    assert.deepEqual(m.get("ABC1"), { event_created: 1, invites_sent: 1, got_5_rsvps: 0 });
    assert.equal(referralActionCounts([f("ONLYBAD", 3, 20, 9, true)]).has("ONLYBAD"), false);
  });

  it("keeps codes apart", () => {
    const m = referralActionCounts([f("ABC1", 1, 5, 0), f("ZED9", 1, 0, 5), f("ZED9", 2, 9, 9)]);
    assert.deepEqual(m.get("ABC1"), { event_created: 1, invites_sent: 1, got_5_rsvps: 0 });
    assert.deepEqual(m.get("ZED9"), { event_created: 2, invites_sent: 1, got_5_rsvps: 2 });
    const rows = shapeReferralRows(
      [
        { code: "ABC1", signups: 1, activated: 1, qualified: 0, flagged: 0 },
        { code: "ZED9", signups: 2, activated: 2, qualified: 0, flagged: 0 },
        { code: "NONE", signups: 1, activated: 0, qualified: 0, flagged: 0 },
      ],
      m,
    );
    assert.deepEqual(
      rows.map((r) => [r.code, r.actions]),
      [
        ["ABC1", { event_created: 1, invites_sent: 1, got_5_rsvps: 0 }],
        ["NONE", { event_created: 0, invites_sent: 0, got_5_rsvps: 0 }],
        ["ZED9", { event_created: 2, invites_sent: 1, got_5_rsvps: 2 }],
      ],
    );
  });
});

it("shapeReferralRows: a failed action query (null) leaves `actions` out, never zeros", () => {
  const rows = shapeReferralRows([{ code: "AB12", signups: 2, activated: 1, qualified: 1, flagged: 0 }], null);
  assert.equal(rows.length, 1);
  assert.equal("actions" in rows[0], false);
  assert.equal(rows[0].qualified, 1);
});
