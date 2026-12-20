import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveTheme, themeOverridesSchema } from "./theme.js";

const KEY = "events/7b1e0c9a-1111-2222-3333-444455556666/own-card/abc.jpg";

test("ownCard: defaults fill in the layout and toggles", () => {
  const parsed = themeOverridesSchema.parse({ ownCard: { key: KEY, width: 1500, height: 2100 } });
  assert.deepEqual(parsed.ownCard, {
    key: KEY,
    width: 1500,
    height: 2100,
    layout: "strip",
    corner: "bottom-right",
    showDate: true,
    showTime: true,
    showPlace: true,
  });
});

test("ownCard: null clears, bad layout/corner are refused", () => {
  assert.equal(themeOverridesSchema.parse({ ownCard: null }).ownCard, null);
  assert.equal(themeOverridesSchema.safeParse({ ownCard: { key: KEY, width: 1, height: 1, layout: "x" } }).success, false);
  assert.equal(themeOverridesSchema.safeParse({ ownCard: { key: KEY, width: 1, height: 1, corner: "middle" } }).success, false);
  assert.equal(themeOverridesSchema.safeParse({ ownCard: { key: "", width: 1, height: 1 } }).success, false);
});

test("ownCard never leaks into the resolved public theme", () => {
  const theme = resolveTheme(null, { ownCard: { key: KEY, width: 1500, height: 2100 } });
  assert.equal("ownCard" in theme, false);
});
