import { describe, expect, it } from "vitest";
import { ANIMATED_BACKGROUNDS, ANIMATED_BG_VARIANTS, animatedBgSeed, pickAnimatedBgVariant } from "./animatedBg";

describe("animatedBgSeed", () => {
  it("joins id and template id", () => {
    expect(animatedBgSeed("ev-1", "tpl-a")).toBe("ev-1:tpl-a");
  });

  it("drops a missing part instead of printing null", () => {
    expect(animatedBgSeed("ev-1", null)).toBe("ev-1");
    expect(animatedBgSeed(undefined, "tpl-a")).toBe("tpl-a");
    expect(animatedBgSeed(null, undefined)).toBe("");
  });
});

describe("pickAnimatedBgVariant", () => {
  it("is stable for the same seed", () => {
    expect(pickAnimatedBgVariant("party", "ev-1:tpl-a")).toBe(
      pickAnimatedBgVariant("party", "ev-1:tpl-a"),
    );
  });

  it("changing the template changes the clip for at least some templates", () => {
    // The whole point of putting the template in the seed: one greeting's
    // five party designs must not all land on the same clip. Not every pair
    // differs (5 buckets), but across several template ids more than one
    // variant must appear.
    const id = "f1c43aef-b6d3-468c-9c27-b739c12d221b";
    const seen = new Set(
      ["tpl-a", "tpl-b", "tpl-c", "tpl-d", "tpl-e", "tpl-f"].map((tpl) =>
        pickAnimatedBgVariant("party", animatedBgSeed(id, tpl)),
      ),
    );
    expect(seen.size).toBeGreaterThan(1);
  });

  it("falls back to the plain background for an unknown category", () => {
    expect(pickAnimatedBgVariant("nope", "anything")).toBe("background");
  });

  it("every category offers several named clips and no pandas", () => {
    for (const [cat, variants] of Object.entries(ANIMATED_BG_VARIANTS)) {
      expect(variants.length).toBeGreaterThanOrEqual(2);
      // "Keep panda videos aside": neither the parked panda `background`
      // clip nor the panda-N invitation clips may be in the backdrop pool.
      expect(variants).not.toContain("background");
      expect(variants.some((v) => v.startsWith("panda-"))).toBe(false);
      for (const clip of ANIMATED_BACKGROUNDS[cat]) {
        expect(clip.name.length).toBeGreaterThan(2);
      }
    }
  });
});
