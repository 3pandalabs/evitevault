import { describe, expect, it } from "vitest";
import { graphemes, hasDevanagari, HINDI_SAMPLE } from "./script";

describe("hasDevanagari", () => {
  it("spots Hindi anywhere, and only Hindi", () => {
    expect(hasDevanagari("Priya की शादी")).toBe(true);
    expect(hasDevanagari(HINDI_SAMPLE)).toBe(true);
    for (const t of ["", null, undefined, "Priya's wedding 🎉", "José", "ગરબા"]) expect(hasDevanagari(t)).toBe(false);
  });
});

describe.each([["the browser's segmenter", true], ["the fallback", false]])("graphemes with %s", (_, segmenter) => {
  it("keeps marks and joined consonants with their letter", () => {
    expect(graphemes("विवाह", segmenter)).toEqual(["वि", "वा", "ह"]);
    expect(graphemes("क्षत्रिय", segmenter)).toEqual(["क्ष", "त्रि", "य"]);
    expect(graphemes("श्रीमती", segmenter)).toEqual(["श्री", "म", "ती"]);
    expect(graphemes("मुंडन", segmenter)).toEqual(["मुं", "ड", "न"]);
  });
  it("is one piece per letter for English", () => {
    expect(graphemes("Hello!", segmenter)).toEqual(["H", "e", "l", "l", "o", "!"]);
  });
  it("loses nothing", () => {
    const text = "स्वागत है 👨‍👩‍👧 दोस्त्";
    expect(graphemes(text, segmenter).join("")).toBe(text);
  });
});
