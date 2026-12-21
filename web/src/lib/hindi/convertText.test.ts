import { describe, expect, it } from "vitest";
import { applyEdits, finishedWords, unfinishedWords, wordAt, wordsIn } from "./convertText";

const words = (list: { word: string }[]) => list.map((w) => w.word);
/** Types `added` into `text` at `at` and says which words that finishes. */
const type = (text: string, added: string, at = text.length, keep?: Set<string>) =>
  words(finishedWords(text, text.slice(0, at) + added + text.slice(at), at + added.length, keep));

describe("finishedWords", () => {
  it("waits for the end of the word", () => {
    expect(type("viva", "h")).toEqual([]);
    expect(type("vivah", " ")).toEqual(["vivah"]);
    expect(type("vivah", "\n")).toEqual(["vivah"]);
    for (const p of [",", "!", "?", ")", "।"]) expect(type("vivah", p)).toEqual(["vivah"]);
  });

  it("a dot or hyphen may be inside a link, so the word waits for the space", () => {
    expect(type("vivah", ".")).toEqual([]);
    expect(type("vivah.", " ")).toEqual(["vivah"]);
    expect(type("Ram-Sita", " ")).toEqual(["Ram", "Sita"]);
  });

  it("converts only what was just finished, not the words before it", () => {
    expect(type("Hello dear dost", " ")).toEqual(["dost"]);
  });

  it("works in the middle of the text", () => {
    expect(type("shubh के दिन", " ", 5)).toEqual(["shubh"]);
    expect(type("aapka  hai", "swagat ", 6)).toEqual(["swagat"]);
  });

  it("handles a phone keyboard that inserts a whole word at once", () => {
    expect(type("", "vivah ")).toEqual(["vivah"]);
    // Swiping puts the space BEFORE the next word.
    expect(type("shubh", " vivah")).toEqual(["shubh"]);
  });

  it("does nothing on deletion, or when the change is elsewhere", () => {
    expect(finishedWords("vivah  ", "vivah ", 6)).toEqual([]);
    expect(finishedWords("teh vivah ", "the vivah ", 10)).toEqual([]);
    expect(finishedWords("vivah ", "vivah ", 6)).toEqual([]);
  });

  it("leaves a word the writer put back into English", () => {
    expect(type("Garden", " ", 6, new Set(["garden"]))).toEqual([]);
  });
});

describe("what is never converted", () => {
  it("links, emails, handles, numbers, abbreviations and Hindi", () => {
    for (const t of [
      "https://example.com/ram", "www.shaadi", "example.com", "ram@example.com", "@ram", "#ramkishaadi",
      "42", "2nd", "7pm", "RSVP", "rsvp", "DJ", "don't", "José", "विवाह", "A",
    ]) {
      expect(type(t, " "), t).toEqual([]);
    }
    expect(type("7 pm", " ")).toEqual([]);
    expect(type("at 7:30 PM", " ")).toEqual([]);
  });
  it("but words around them are", () => {
    expect(words(wordsIn("Shubh विवाह at www.x.com on 12 Dec, RSVP ram@x.com"))).toEqual(["Shubh", "at", "on", "Dec"]);
    expect(words(wordsIn("SHUBH VIVAH"))).toEqual(["SHUBH", "VIVAH"]);
  });
});

describe("the last word and the word under the caret", () => {
  it("finds an unfinished word", () => {
    expect(words(unfinishedWords("shubh vivah", 11))).toEqual(["vivah"]);
    expect(words(unfinishedWords("shubh vivah.", 12))).toEqual(["vivah"]);
    expect(words(unfinishedWords("shubh ", 6))).toEqual([]);
  });
  it("finds the tapped word in either script", () => {
    expect(wordAt("शुभ विवाह है", 6)).toEqual({ start: 4, end: 9, word: "विवाह" });
    expect(wordAt("शुभ vivah", 9)?.word).toBe("vivah");
    expect(wordAt("शुभ  है", 4)).toBeNull();
    expect(wordAt("है।", 2)?.word).toBe("है");
  });
});

describe("applyEdits", () => {
  it("keeps the caret where the writer left it", () => {
    expect(applyEdits("shubh vivah ", 12, [{ start: 6, end: 11, text: "विवाह" }])).toEqual({ text: "shubh विवाह ", caret: 12 });
    expect(applyEdits("ram aur sita ", 13, [{ start: 0, end: 3, text: "राम" }, { start: 8, end: 12, text: "सीता" }])).toEqual({
      text: "राम aur सीता ",
      caret: 13,
    });
    // An edit after the caret doesn't move it; one around it lands on its end.
    expect(applyEdits("ab cd", 2, [{ start: 3, end: 5, text: "xyz" }]).caret).toBe(2);
    expect(applyEdits("abcd", 2, [{ start: 0, end: 4, text: "x" }]).caret).toBe(1);
  });
});
