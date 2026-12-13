import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanTag, signupAttribution } from "./attribution.js";

test("tags are cleaned or dropped", () => {
  assert.equal(cleanTag("Facebook"), "facebook");
  assert.equal(cleanTag(" holiday 2026 "), "holiday-2026");
  assert.equal(cleanTag("holiday-2026"), "holiday-2026");
  assert.equal(cleanTag("<script>"), null);
  assert.equal(cleanTag("x".repeat(65)), null);
  assert.equal(cleanTag(""), null);
  assert.equal(cleanTag(42), null);
});

test("medium and campaign only count with a source", () => {
  assert.deepEqual(signupAttribution({ utm_source: "facebook", utm_medium: "paid", utm_campaign: "holiday-2026" }), {
    signupSource: "facebook",
    signupMedium: "paid",
    signupCampaign: "holiday-2026",
  });
  assert.deepEqual(signupAttribution({ utm_medium: "paid" }), { signupSource: null, signupMedium: null, signupCampaign: null });
});
