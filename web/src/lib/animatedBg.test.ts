import { describe, expect, it } from "vitest";
import { ANIMATED_BG_VARIANTS, animatedBgSeed, pickAnimatedBgVariant } from "./animatedBg";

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

  it("every category offers several clips starting with background", () => {
    for (const variants of Object.values(ANIMATED_BG_VARIANTS)) {
      expect(variants.length).toBeGreaterThanOrEqual(2);
      expect(variants[0]).toBe("background");
    }
  });
});
