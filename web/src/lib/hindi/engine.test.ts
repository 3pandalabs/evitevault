import { describe, expect, it } from "vitest";
import { DICTIONARY } from "./dictionary";
import { createEngine, sounds, soundDistance } from "./engine";
import { romanise, romaniseText } from "./romanise";

const engine = createEngine();
const say = (text: string) => text.split(" ").map(engine.convert).join(" ");

describe("Hindi typing engine", () => {
  it("writes everyday invitation sentences", () => {
    expect(say("Shubh Vivah")).toBe("शुभ विवाह");
    expect(say("hum aapko saparivar saadar aamantrit karte hain")).toBe("हम आपको सपरिवार सादर आमंत्रित करते हैं");
    expect(say("griha pravesh ke shubh avsar par")).toBe("गृह प्रवेश के शुभ अवसर पर");
    expect(say("Rahul aur Priya ki shaadi")).toBe("राहुल और प्रिया की शादी");
    expect(say("Birthday party")).toBe("बर्थडे पार्टी");
  });

  it("takes the usual casual spellings of one word", () => {
    for (const t of ["vivah", "vivaah", "Vivaha", "wiwah", "VIVAH"]) expect(engine.convert(t)).toBe("विवाह");
    for (const t of ["ashirwad", "aashirvaad", "ashirvad", "aashirwaad"]) expect(engine.convert(t)).toBe("आशीर्वाद");
    for (const t of ["diwali", "deewali", "divali"]) expect(engine.convert(t)).toBe("दिवाली");
  });

  it("offers other spellings, the best first and none twice", () => {
    const got = engine.suggest("anjali");
    expect(got[0]).toBe(engine.convert("anjali"));
    expect(got).toContain("अंजली");
    expect(new Set(got).size).toBe(got.length);
    expect(engine.suggest("vivah", 3)).toHaveLength(3);
  });

  it("keeps apart words that differ by a doubled letter or the last vowel", () => {
    expect(engine.convert("khanna")).toBe("खन्ना");
    expect(engine.convert("khana")).toBe("खाना");
    expect([engine.convert("hamara"), engine.convert("hamari"), engine.convert("hamare")]).toEqual(["हमारा", "हमारी", "हमारे"]);
  });

  it("writes something Hindi for any letters, unknown words included", () => {
    for (const t of ["zxqw", "Kshitij", "b", "aeiou", "schmidt", "x".repeat(40)]) expect(engine.convert(t)).toMatch(/^[ऀ-ॿ]+$/);
  });

  it("is quick enough to run on a keystroke", () => {
    const fresh = createEngine();
    fresh.convert("warm");
    const start = performance.now();
    for (const t of ["dharmanathpur", "purushottamdas", "chandrashekharan"]) fresh.suggest(t);
    expect((performance.now() - start) / 3).toBeLessThan(150);
  });

  it("finds nearly every dictionary word from its own spelling", () => {
    const missed = DICTIONARY.filter((e) => e.typed.length && !e.typed.some((t) => engine.suggest(t).includes(e.word)));
    expect(missed.map((e) => e.word)).toEqual([]);
  });
});

describe("romanise", () => {
  it("drops the silent a", () => {
    expect([romanise("विवाह"), romanise("राजकुमार"), romanise("मंडप"), romanise("मित्र")]).toEqual(["vivaah", "raajakumaar".replace("jak", "jk"), "mandap", "mitra"]);
  });
  it("spells a Hindi title for a video, leaving the rest alone", () => {
    expect(romaniseText("शुभ विवाह 2027 at Home")).toBe("Shubh Vivah 2027 at Home");
    expect(romaniseText("Maya's party")).toBe("Maya's party");
  });
  it("compares by sound", () => {
    expect(sounds("Laxmi")).toBe(sounds("lakshmi"));
    expect(soundDistance("vivAh", "vivah")).toBeLessThan(soundDistance("vivAh", "vidAI"));
  });
});
