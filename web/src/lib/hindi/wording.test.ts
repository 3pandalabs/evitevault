import { describe, expect, it } from "vitest";
import { WISH_IDEAS } from "../videoWishes";
import { HINDI_CARD_TITLES, HINDI_GREETINGS, HINDI_INVITES, hindiIdea } from "./wording";

const LATIN = /[A-Za-z]/;

describe("ready-made Hindi words", () => {
  it("covers the occasions Indian hosts asked for", () => {
    expect(HINDI_INVITES.map((w) => w.id).sort()).toEqual(
      ["annaprashan", "birthday", "diwali", "eid", "godh-bharai", "griha-pravesh", "haldi", "holi", "lohri", "mundan", "navratri", "rakhi", "roka", "wedding"],
    );
  });
  it("is all Hindi, and fits the boxes and the card", () => {
    for (const w of [...HINDI_INVITES, ...HINDI_GREETINGS]) {
      expect(`${w.title}${w.message}${w.eyebrow ?? ""}`, w.id).not.toMatch(LATIN);
      expect(w.title.length).toBeLessThanOrEqual(80);
      expect((w.eyebrow ?? "").length).toBeLessThanOrEqual(40);
      expect(w.message.length, w.id).toBeLessThanOrEqual(300);
    }
  });
  it("has a Hindi heading for every wish, with the words its video speaks", () => {
    for (const idea of Object.values(WISH_IDEAS).flat()) {
      expect(HINDI_CARD_TITLES[idea.id], idea.id).toBeTruthy();
      expect(hindiIdea(idea.id)).toEqual({ title: HINDI_CARD_TITLES[idea.id], message: idea.speakHi });
    }
    expect(hindiIdea("nope")).toBeNull();
    expect(hindiIdea(null)).toBeNull();
  });
});
