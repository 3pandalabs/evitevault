import { describe, expect, it } from "vitest";
import {
  CATEGORY_LABELS,
  OCCASION_PLACEHOLDERS,
  occasionPlaceholders,
  pickStartTemplate,
  sortCategories,
  sortCategoriesFor,
  sortVideoOccasionsFor,
} from "./templateCategories";

const ALL = Object.keys(CATEGORY_LABELS);

describe("market category order", () => {
  it("keeps the curated order outside India (and while loading)", () => {
    expect(sortCategoriesFor(ALL, "US")).toEqual(sortCategories(ALL));
    expect(sortCategoriesFor(ALL, undefined)).toEqual(sortCategories(ALL));
    expect(sortCategoriesFor(ALL, null)).toEqual(ALL);
  });

  it("puts festivals next to weddings and the US-only holidays last for India", () => {
    const order = sortCategoriesFor(["christmas", "custom-thing", ...ALL], "IN");
    expect(order.slice(0, 3)).toEqual(["wedding", "festival", "baby"]);
    expect(order.slice(-2)).toEqual(["thanksgiving", "christmas"]);
    // An unknown host-made category still shows, before the US-only ones.
    expect(order.indexOf("custom-thing")).toBeLessThan(order.indexOf("thanksgiving"));
    expect(new Set(order).size).toBe(order.length);
    expect(order).toHaveLength(ALL.length + 1);
  });

  it("only returns categories that are present", () => {
    expect(sortCategoriesFor(["party", "christmas", "festival"], "IN")).toEqual(["festival", "party", "christmas"]);
  });
});

describe("market video occasion order", () => {
  const api = ["wedding", "birthday", "baby-shower", "anniversary", "graduation", "housewarming", "diwali", "holiday", "party", "thanksgiving"].map(
    (id) => ({ id, label: id }),
  );

  it("keeps the API order outside India", () => {
    expect(sortVideoOccasionsFor(api, "US")).toBe(api);
  });

  it("starts India on Diwali and ends on the US holidays", () => {
    const ids = sortVideoOccasionsFor(api, "IN").map((o) => o.id);
    expect(ids[0]).toBe("diwali");
    expect(ids.slice(-2)).toEqual(["holiday", "thanksgiving"]);
    expect(ids).toHaveLength(api.length);
  });

  it("keeps an unknown occasion, before the US-only ones", () => {
    const ids = sortVideoOccasionsFor([...api, { id: "new-one", label: "x" }], "IN").map((o) => o.id);
    expect(ids.indexOf("new-one")).toBeLessThan(ids.indexOf("holiday"));
  });
});

describe("Details step: starting design and example words", () => {
  const T = [
    { id: "b1", category: "birthday" },
    { id: "w1", category: "wedding" },
    { id: "w2", category: "wedding" },
    { id: "f1", category: "festival" },
  ];

  it("starts on the first chip shown, not the API's first design", () => {
    expect(pickStartTemplate(T, {})).toBe("w1");
    expect(pickStartTemplate(T, {}, "IN")).toBe("w1");
    expect(pickStartTemplate([{ id: "b1", category: "birthday" }, { id: "f1", category: "festival" }], {}, "IN")).toBe("f1");
    expect(pickStartTemplate([], {})).toBeNull();
  });

  it("keeps a remembered design, else falls back to the remembered occasion", () => {
    expect(pickStartTemplate(T, { templateId: "w2", occasion: "birthday" })).toBe("w2");
    expect(pickStartTemplate(T, { templateId: "gone", occasion: "festival" })).toBe("f1");
    expect(pickStartTemplate(T, { templateId: "gone" })).toBe("w1");
  });

  it("follows the occasion in the placeholders", () => {
    expect(occasionPlaceholders("birthday").title).not.toMatch(/thanksgiving/i);
    expect(occasionPlaceholders("thanksgiving").title).toMatch(/thanksgiving/i);
    expect(occasionPlaceholders(null)).toEqual(occasionPlaceholders("general"));
    for (const c of ALL) expect(OCCASION_PLACEHOLDERS[c], c).toBeDefined();
  });
});
