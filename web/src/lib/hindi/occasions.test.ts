import { describe, expect, it } from "vitest";
import { CATEGORY_LABELS } from "../templateCategories";
import { greetingOccasionCategory, WORDING_OCCASIONS, wordingsForOccasion } from "./occasions";
import { HINDI_GREETINGS, HINDI_INVITES } from "./wording";

const ids = (occasion: string | null, words = HINDI_INVITES) => wordingsForOccasion(words, occasion).map((w) => w.id);

describe("ready-made Hindi words follow the chosen occasion", () => {
  it("has a row for every wording, naming only real occasions", () => {
    for (const w of [...HINDI_INVITES, ...HINDI_GREETINGS]) {
      expect(WORDING_OCCASIONS[w.id], w.id).toBeDefined();
    }
    for (const [id, cats] of Object.entries(WORDING_OCCASIONS)) {
      for (const c of cats) expect(Object.keys(CATEGORY_LABELS), `${id} → ${c}`).toContain(c);
    }
  });

  it("offers only the occasion's invitation words", () => {
    expect(ids("wedding")).toEqual(["wedding", "roka", "haldi"]);
    expect(ids("baby").sort()).toEqual(["annaprashan", "godh-bharai", "mundan"]);
    expect(ids("birthday").sort()).toEqual(["birthday", "mundan"]);
    expect(ids("festival")).toEqual(["diwali", "holi", "navratri", "eid", "rakhi", "lohri"]);
    expect(ids("housewarming")).toEqual(["griha-pravesh"]);
  });

  it("never offers Birthday words for a wedding (the reported bug)", () => {
    expect(ids("wedding")).not.toContain("birthday");
  });

  it("hides the list where nothing fits", () => {
    for (const c of ["thanksgiving", "christmas", "newyear", "business"]) expect(ids(c), c).toEqual([]);
  });

  it("offers everything for broad, unknown or no occasion", () => {
    const all = HINDI_INVITES.map((w) => w.id);
    expect(ids("party")).toEqual(all);
    expect(ids("general")).toEqual(all);
    expect(ids("host-made-category")).toEqual(all);
    expect(ids(null)).toEqual(all);
  });

  it("filters greetings too, from the greeting form's Occasion dropdown", () => {
    const g = (occasion: string) => ids(greetingOccasionCategory(occasion), HINDI_GREETINGS);
    expect(g("Birthday")).toEqual(["birthday-wish", "mundan"]);
    expect(g("New Year")).toEqual(["newyear-wish"]);
    expect(g("Thanksgiving")).toEqual([]);
    expect(g("Christmas")).toEqual([]);
    expect(g("")).toEqual(HINDI_GREETINGS.map((w) => w.id));
    expect(g("Just because")).toEqual(HINDI_GREETINGS.map((w) => w.id));
  });
});
