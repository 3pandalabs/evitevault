import assert from "node:assert/strict";
import { test } from "node:test";
import { costPerSignupCents, parseInsightRow } from "./metaAdsPolicy.js";

test("an insights row becomes cents and counts", () => {
  const s = parseInsightRow({
    campaign_id: "1",
    campaign_name: "RsvpVault Holiday 2026 - Traffic",
    spend: "12.34",
    impressions: "2000",
    reach: "1500",
    inline_link_clicks: "40",
    actions: [
      { action_type: "link_click", value: "40" },
      { action_type: "landing_page_view", value: "25" },
    ],
    date_start: "2026-12-13",
    date_stop: "2026-12-20",
  });
  assert.equal(s.spendCents, 1234);
  assert.equal(s.impressions, 2000);
  assert.equal(s.linkClicks, 40);
  assert.equal(s.landingPageViews, 25);
  assert.equal(s.costPerLandingPageViewCents, 49);
});

test("no landing page views or sign-ups = no cost per result", () => {
  assert.equal(parseInsightRow({ spend: "1" }).costPerLandingPageViewCents, null);
  assert.equal(costPerSignupCents(500, 0), null);
  assert.equal(costPerSignupCents(3500, 7), 500);
});
