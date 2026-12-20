import { test } from "node:test";
import assert from "node:assert/strict";
import { clampFontScale, resolveTheme, themeOverridesSchema } from "./theme.js";

test("clampFontScale keeps 0.7-1.5 and rounds to hundredths", () => {
  assert.equal(clampFontScale(1), 1);
  assert.equal(clampFontScale(0.7), 0.7);
  assert.equal(clampFontScale(1.5), 1.5);
  assert.equal(clampFontScale(0.2), 0.7);
  assert.equal(clampFontScale(9), 1.5);
  assert.equal(clampFontScale(1.234), 1.23);
});

test("themeOverrides accepts and clamps fonts.headingScale / bodyScale", () => {
  const parsed = themeOverridesSchema.parse({
    fonts: { heading: "lora", headingScale: 3, bodyScale: 0.1 },
  });
  assert.deepEqual(parsed.fonts, { heading: "lora", headingScale: 1.5, bodyScale: 0.7 });
});

test("themeOverrides rejects a non-number scale", () => {
  assert.equal(themeOverridesSchema.safeParse({ fonts: { headingScale: "big" } }).success, false);
  assert.equal(themeOverridesSchema.safeParse({ fonts: { bodyScale: Number.NaN } }).success, false);
});

test("absent scales leave the resolved fonts unchanged", () => {
  const theme = resolveTheme(undefined, { fonts: { heading: "lora" } });
  assert.deepEqual(theme.fonts, { heading: "lora", body: "inter" });
});

test("resolveTheme carries the saved scales through", () => {
  const theme = resolveTheme(undefined, { fonts: { headingScale: 1.25, bodyScale: 0.9 } });
  assert.equal(theme.fonts.headingScale, 1.25);
  assert.equal(theme.fonts.bodyScale, 0.9);
});
