import { describe, expect, it } from "vitest";
import { DICTIONARY } from "./dictionary";
import { createEngine, type HindiEngine } from "./engine";
import { romanise } from "./romanise";
import { WISH_IDEAS } from "../videoWishes";
import { HELD_OUT_NAMES, HELD_OUT_WORDS, type HeldOut } from "./heldout.fixture";

// The accuracy the PR reports. Run with --silent=false --reporter=verbose to
// see the numbers and the misses. The floors sit just under what was measured,
// so a change that makes the engine worse fails here. Don't tune on this list.

const ALL: HeldOut[] = [...HELD_OUT_WORDS, ...HELD_OUT_NAMES];

function measure(list: HeldOut[], engineFor: (right: string[]) => HindiEngine) {
  let top = 0;
  let offered = 0;
  const misses: string[] = [];
  for (const [typed, ...right] of list) {
    const got = engineFor(right).suggest(typed);
    if (right.includes(got[0])) top++;
    else misses.push(`${typed}: ${got[0]} (right: ${right[0]}${right.some((r) => got.includes(r)) ? ", offered" : ""})`);
    if (right.some((r) => got.includes(r))) offered++;
  }
  return { n: list.length, top: top / list.length, offered: offered / list.length, misses };
}
const show = (label: string, r: ReturnType<typeof measure>) =>
  console.log(
    `${label}: ${r.n} words, right first time ${(r.top * 100).toFixed(1)}%, right or offered ${(r.offered * 100).toFixed(1)}%\n  ${r.misses.join("\n  ")}`,
  );

describe("held-out accuracy", () => {
  it("as shipped", () => {
    const engine = createEngine();
    const r = measure(ALL, () => engine);
    show("as shipped", r);
    const known = new Set(DICTIONARY.map((e) => e.word));
    const fresh = ALL.filter(([, ...right]) => !right.some((w) => known.has(w)));
    show("of those, not in the dictionary", measure(fresh, () => engine));
    expect(r.top).toBeGreaterThan(0.95);
  });

  // The held-out list and the dictionary have one author, so most of the list
  // is in the dictionary. This text was in the repo before either: real Hindi
  // sentences, typed the plain way (long vowels single: aa → a, ee → i).
  it("on the video greetings' own Hindi", () => {
    const text = Object.values(WISH_IDEAS).flat().map((i) => i.speakHi).join(" ");
    const words = [...new Set(text.match(/[ऀ-ॣ]+/g) ?? [])].filter((w) => w.length > 1);
    const list = words.map((w): HeldOut => [romanise(w).replace(/aa/g, "a").replace(/ee/g, "i").replace(/oo/g, "u"), w]);
    const known = new Set(DICTIONARY.map((e) => e.word));
    const engine = createEngine();
    const r = measure(list, () => engine);
    show(`video greetings (${words.filter((w) => known.has(w)).length} of the words in the dictionary)`, r);
    show("of those, not in the dictionary", measure(list.filter(([, w]) => !known.has(w)), () => engine));
    expect(r.top).toBeGreaterThan(0.88);
  });

  it("with every held-out word taken out of the dictionary (what an unknown word gets)", () => {
    const r = measure(ALL, (right) => createEngine(DICTIONARY.filter((e) => !right.includes(e.word))));
    show("unknown words", r);
    expect(r.top).toBeGreaterThan(0.45);
  }, 60_000);
});
