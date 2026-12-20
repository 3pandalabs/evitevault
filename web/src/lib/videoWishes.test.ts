import { describe, expect, it } from "vitest";
import { CATEGORY_LABELS } from "./templateCategories";
import { ideaSpeech, pickIdea, WISH_IDEAS, wishIdeas } from "./videoWishes";

// The card is drawn with a Latin-only font; anything outside printable ASCII
// (plus the curly apostrophe) would be stripped on the video.
const DRAWABLE = /^[\x20-\x7E’]+$/;

describe("video greeting wishes", () => {
  it("has ready wishes for every occasion that has panda clips", () => {
    for (const c of Object.keys(CATEGORY_LABELS).filter((k) => k !== "general")) {
      expect(wishIdeas(c).length, c).toBeGreaterThan(0);
    }
  });

  it("keeps every idea within the limits and drawable on the card", () => {
    const ids = new Set<string>();
    for (const ideas of Object.values(WISH_IDEAS)) {
      for (const i of ideas) {
        expect(ids.has(i.id), i.id).toBe(false);
        ids.add(i.id);
        expect(i.card.length, i.id).toBeLessThanOrEqual(80);
        expect(i.card, i.id).toMatch(DRAWABLE);
        expect(i.speak.length, i.id).toBeLessThanOrEqual(200);
        expect(i.speakHi.length, i.id).toBeLessThanOrEqual(200);
        expect(i.speakHi, i.id).toMatch(/[ऀ-ॿ]/);
      }
    }
  });

  it("starts festival on Happy Diwali and honours a chosen idea", () => {
    expect(pickIdea("festival")?.label).toBe("Happy Diwali");
    expect(pickIdea("festival", "holi")?.id).toBe("holi");
    expect(pickIdea("festival", "wedding-wish")?.id).toBe("diwali");
    expect(pickIdea("general")).toBeNull();
  });

  it("offers the December festivals next to Christmas", () => {
    const ids = wishIdeas("christmas").map((i) => i.id);
    expect(ids[0]).toBe("christmas-wish");
    for (const id of ["hanukkah", "kwanzaa", "winter"]) expect(ids, id).toContain(id);
    expect(pickIdea("christmas", "winter")?.label).toBe("Happy Holidays");
  });

  it("has ready wishes for the Indian occasions", () => {
    const ids = (c: string) => wishIdeas(c).map((i) => i.id);
    for (const id of ["eid-invite", "rakhi-invite", "garba", "lohri", "pongal", "onam"]) expect(ids("festival"), id).toContain(id);
    for (const id of ["haldi", "roka"]) expect(ids("wedding"), id).toContain(id);
    for (const id of ["mundan", "annaprashan"]) expect(ids("baby"), id).toContain(id);
    // The occasion still opens on its usual first wish.
    expect(pickIdea("wedding")?.id).toBe("wedding-wish");
    expect(pickIdea("baby")?.id).toBe("baby-wish");
  });

  it("reads Hindi for the Hindi voice, English otherwise", () => {
    const d = pickIdea("festival")!;
    expect(ideaSpeech(d, "hi")).toBe(d.speakHi);
    expect(ideaSpeech(d, "en")).toBe(d.speak);
    expect(ideaSpeech(d, "us")).toBe(d.speak);
  });
});
