// "Shubh Vivah" → "शुभ विवाह", in the browser. No network, no model file.
//
// Two parts, best answer first:
//   1. the curated dictionary (dictionary.ts), found by how a word SOUNDS, so
//      vivah / vivaah / wiwah all reach विवाह;
//   2. rules for everything else: every way the letters can be read, ranked
//      by a small letter model learned from the dictionary at start-up (which
//      letters follow which in real Hindi words and names).
// Both feed the "other spellings" list. Loaded lazily, see load.ts.

import { DICTIONARY, type DictionaryEntry } from "./dictionary";
import { romanise } from "./romanise";

export type HindiEngine = {
  /** Best Devanagari spelling of one typed word (letters only). */
  convert(typed: string): string;
  /** The best spelling first, then other likely ones. */
  suggest(typed: string, max?: number): string[];
};

// ---------------------------------------------------------------------------
// Sounds: a typed word as one symbol per sound, so spellings can be compared.
// ---------------------------------------------------------------------------

const SOUND_PATTERNS: [RegExp, string][] = [
  [/w/g, "v"], [/q/g, "k"], [/z/g, "j"],
  [/ksh|x/g, "kS"], [/shh|sh/g, "S"], [/chch|cch|chh/g, "C"], [/ch/g, "c"], [/ck/g, "k"],
  [/c(?=[eiy])/g, "s"],
  [/kh/g, "K"], [/gh/g, "G"], [/jh/g, "Z"], [/th/g, "T"], [/dh/g, "D"], [/ph|f/g, "P"], [/bh/g, "B"],
  [/aa+/g, "A"], [/ee+|ii+/g, "I"], [/oo+|uu+/g, "U"], [/ai|ay(?![aeiou])/g, "E"], [/au|ou|ow/g, "O"],
  [/([bcdgjklmnprstvyKGZTDPBSC])\1+/g, "$1"],
];

export function sounds(typed: string): string {
  let s = typed.toLowerCase().replace(/[^a-z]/g, "");
  // "c" left alone (not ch, not before e/i) is a k; done before ch → c.
  s = s.replace(/c(?![hkeiyc])/g, "k");
  for (const [re, to] of SOUND_PATTERNS) s = s.replace(re, to);
  return s;
}

/** खन्ना is not खाना: a doubled consonant is a real difference. */
const doubled = (typed: string) => /([bdgjklmnprstvyz])\1/i.test(typed);

const COARSE: Record<string, string> = { K: "k", G: "g", Z: "j", T: "t", D: "d", P: "p", B: "b", S: "s", C: "c", m: "n" };
/** Consonants only, with near sounds merged: the bucket a word is looked up in. */
function skeleton(s: string): string {
  return s
    .replace(/[aeiouAIUEOhy]/g, "")
    .replace(/[KGZTDPBSCm]/g, (c) => COARSE[c])
    .replace(/(.)\1+/g, "$1");
}

const VOWEL = /[aeiouAIUEO]/;
const NEAR: Record<string, number> = {
  aA: 0.2, iI: 0.15, uU: 0.15, sS: 0.7, cC: 0.35, kK: 1, gG: 1, jZ: 0.9, tT: 0.9, dD: 0.9, pP: 1, bB: 0.9,
  eE: 0.45, ei: 0.6, aE: 0.8, oO: 0.3, ou: 0.7, oU: 0.6, OU: 0.9, uO: 0.9, mn: 1.2, ae: 0.9, eI: 0.8, AE: 0.8, Ai: 1.2, ai: 1.1, vb: 1,
};
function swapCost(a: string, b: string, last: boolean): number {
  if (a === b) return 0;
  // The last vowel carries the grammar (हमारा, हमारी, हमारे): only its length is free.
  if (last && VOWEL.test(a) && a.toLowerCase() !== b.toLowerCase()) return 1.6;
  return NEAR[a + b] ?? NEAR[b + a] ?? (VOWEL.test(a) && VOWEL.test(b) ? 1.4 : 2.5);
}
function dropCost(c: string, edge: boolean): number {
  if (VOWEL.test(c) && edge) return 1.4;
  if (c === "a") return 0.4;
  if (c === "A") return 0.9;
  if (c === "h" || c === "y") return 0.7;
  if (c === "n" && edge) return 0.7;
  return VOWEL.test(c) ? 1 : 2;
}

/** How far apart two sound strings are; 0 = the same. */
export function soundDistance(a: string, b: string): number {
  const row = [0];
  for (let j = 1; j <= b.length; j++) row[j] = row[j - 1] + dropCost(b[j - 1], j === 1 || j === b.length);
  for (let i = 1; i <= a.length; i++) {
    let diag = row[0];
    row[0] += dropCost(a[i - 1], i === 1 || i === a.length);
    for (let j = 1; j <= b.length; j++) {
      const best = Math.min(
        diag + swapCost(a[i - 1], b[j - 1], i === a.length && j === b.length),
        row[j] + dropCost(a[i - 1], i === 1 || i === a.length),
        row[j - 1] + dropCost(b[j - 1], j === 1 || j === b.length),
      );
      diag = row[j];
      row[j] = best;
    }
  }
  return row[b.length];
}

// ---------------------------------------------------------------------------
// Letter model: log-probability of a Devanagari letter after the three before it.
// ---------------------------------------------------------------------------

function letterModel(words: string[]): (context: string, letter: string) => number {
  const counts = new Map<string, number>();
  const totals = new Map<string, number>();
  const add = (ctx: string, c: string) => {
    counts.set(`${ctx}|${c}`, (counts.get(`${ctx}|${c}`) ?? 0) + 1);
    totals.set(ctx, (totals.get(ctx) ?? 0) + 1);
  };
  for (const w of words) {
    const s = `^^^${w}$`;
    for (let i = 3; i < s.length; i++) {
      add(s.slice(i - 3, i), s[i]);
      add(s.slice(i - 2, i), s[i]);
      add(s[i - 1], s[i]);
      add("", s[i]);
    }
  }
  const p = (ctx: string, c: string, k: number, back: number) =>
    ((counts.get(`${ctx}|${c}`) ?? 0) + k * back) / ((totals.get(ctx) ?? 0) + k);
  return (ctx, c) =>
    Math.log(p(ctx.slice(-3), c, TUNE.k3, p(ctx.slice(-2), c, TUNE.k2, p(ctx.slice(-1), c, 4, p("", c, 1, 0.01)))));
}

// ---------------------------------------------------------------------------
// Rules: every reading of the letters, cheapest first.
// ---------------------------------------------------------------------------

/** Settings found by leaving each dictionary word out in turn (engine.test.ts), never on the held-out list. */
export const TUNE = { longA: 0.9, lm: 0.4, closedI: 0.3, plainJoin: 0.2, single: 1.5, k3: 2, k2: 4 };

type Option = [output: string, cost: number];

const CONSONANT_OPTIONS: Record<string, Option[]> = {
  k: [["क", 0]], kh: [["ख", 0]], g: [["ग", 0]], gh: [["घ", 0]], q: [["क", 0]], c: [["क", 0]], ck: [["क", 0]],
  ch: [["च", 0], ["छ", 1.8]], chh: [["छ", 0], ["च्छ", 1.2]], cch: [["च्च", 0], ["च्छ", 0.6]], chch: [["च्च", 0.2], ["च्छ", 0.2]],
  j: [["ज", 0]], jh: [["झ", 0]], z: [["ज", 0], ["ज़", 0.7]], gy: [["ज्ञ", 0.6]], jn: [["ज्ञ", 0.4]],
  t: [["त", 0], ["ट", 1.3]], th: [["थ", 0], ["ठ", 1.3], ["त", 2.5]], tt: [["त्त", 0], ["ट्ट", 0.5]], tth: [["त्थ", 0.4], ["ट्ठ", 0.4]],
  d: [["द", 0], ["ड", 1.3], ["ड़", 2]], dh: [["ध", 0], ["ढ", 1.6], ["ढ़", 2.2]], ddh: [["द्ध", 0]], dd: [["द्द", 0.3], ["ड्ड", 0.3]],
  n: [["न", 0], ["ण", 1.6]], p: [["प", 0]], ph: [["फ", 0]], f: [["फ", 0], ["फ़", 0.7]], b: [["ब", 0]], bh: [["भ", 0]], m: [["म", 0]],
  y: [["य", 0]], r: [["र", 0], ["ड़", 2.2]], rh: [["ढ़", 0.8]], l: [["ल", 0]], v: [["व", 0]], w: [["व", 0]],
  s: [["स", 0], ["श", 3]], sh: [["श", 0], ["ष", 1.4]], shh: [["श", 0]], h: [["ह", 0]], x: [["क्स", 0.4], ["क्ष", 0.4]], ksh: [["क्ष", 0]],
};
const CONSONANT_KEYS = Object.keys(CONSONANT_OPTIONS).sort((a, b) => b.length - a.length);

// [matra, cost inside a word, cost at its end]; "" = the inherent a.
const VOWEL_OPTIONS: Record<string, [string, number, number][]> = {
  a: [["", 0, 5], ["ा", TUNE.longA, 0]],
  aa: [["ा", 0, 0]],
  i: [["ि", 0, 0.7], ["ी", 0.9, 0.2]],
  ee: [["ी", 0, 0], ["ि", 2, 2]],
  ii: [["ी", 0, 0]],
  u: [["ु", 0, 0.5], ["ू", 0.9, 0.3]],
  oo: [["ू", 0, 0], ["ु", 1, 1.5]],
  uu: [["ू", 0, 0]],
  e: [["े", 0, 0], ["ै", 1.8, 3], ["ि", 4, 4]],
  ai: [["ै", 0, 0.8], ["ाइ", 1.6, 2.5], ["ाई", 1.4, 0.2], ["ाय", 3, 0.7]],
  ei: [["ै", 1, 1], ["े", 0.6, 0.6], ["ेई", 1.5, 1]],
  ey: [["े", 2.5, 0.2]],
  ae: [["े", 0.8, 1], ["ाए", 0.8, 0.4]],
  au: [["ौ", 0, 0.4], ["ाउ", 1.4, 1.5], ["ाऊ", 1.8, 0.8]],
  ou: [["ौ", 0, 0], ["ू", 1, 1]],
  o: [["ो", 0, 0], ["ौ", 2, 2.4]],
  ri: [["ृ", 0.8, 2.5]],
  // "Pinky", "dijiye", "manayen".
  y: [["ी", 2.5, 0.2]],
  iye: [["िए", 0.3, 0.3]],
  yen: [["एं", 9, 0.6]],
};
const VOWEL_KEYS = Object.keys(VOWEL_OPTIONS).sort((a, b) => b.length - a.length);
const STANDALONE: Record<string, string> = {
  "": "अ", "ा": "आ", "ि": "इ", "ी": "ई", "ु": "उ", "ू": "ऊ", "े": "ए", "ै": "ऐ", "ो": "ओ", "ौ": "औ", "ृ": "ऋ",
  "ाइ": "आइ", "ाई": "आई", "ेई": "एई", "ाए": "आए", "ाय": "आय", "ाउ": "आउ", "ाऊ": "आऊ",
};

const VIRAMA = "्";
/** Consonant pairs that are written joined inside a word (सत्य, मिश्रा, वर्मा). */
function joins(a: string, b: string): boolean {
  if (/[यर]/.test(b) || a === "र") return true;
  if (a === b) return true;
  if (/[सशष]/.test(a) && /[तथटठकपमनणव]/.test(b)) return true;
  if (b === "व" && /[तदधसशन]/.test(a)) return true;
  return ["क्त", "प्त", "ग्न", "त्न", "त्म", "द्म", "द्ध", "न्म", "न्न", "म्म", "ल्प", "ल्ह", "न्ह", "म्ह", "क्ल", "ब्द", "द्ग", "त्स", "ध्न", "ह्न", "ह्म"].includes(a + VIRAMA + b);
}

type State = { out: string; cost: number; prev: "start" | "C" | "V"; onset: boolean };
const BEAM = 60;

function readings(typed: string, lm: (ctx: string, c: string) => number): { word: string; cost: number }[] {
  const w = typed.toLowerCase().replace(/[^a-z]/g, "");
  const at: State[][] = Array.from({ length: w.length + 1 }, () => []);
  at[0].push({ out: "", cost: 0, prev: "start", onset: true });

  const push = (to: number, s: State, add: string, cost: number, prev: "C" | "V", onset: boolean) => {
    let ctx = `^^^${s.out}`;
    let total = s.cost + cost;
    for (const c of add) {
      total -= TUNE.lm * lm(ctx, c);
      ctx += c;
    }
    at[to].push({ out: s.out + add, cost: total, prev, onset });
  };

  for (let i = 0; i < w.length; i++) {
    // Keep the best BEAM states, one per (text, kind).
    const seen = new Set<string>();
    const states = at[i]
      .sort((a, b) => a.cost - b.cost)
      .filter((s) => !seen.has(s.out + s.prev) && seen.add(s.out + s.prev))
      .slice(0, BEAM);
    for (const s of states) {
      for (const k of VOWEL_KEYS) {
        if (!w.startsWith(k, i)) continue;
        if (k === "ri" && s.prev === "V") continue;
        const rest = w.slice(i + k.length);
        const end = rest === "";
        if ((k === "y" && (s.prev !== "C" || /^[aeiou]/.test(rest))) || (k === "yen" && (s.prev !== "V" || !end))) continue;
        for (const [matra, mid, fin] of VOWEL_OPTIONS[k]) {
          let cost = end ? fin : mid;
          // पुत्र, मित्र, देवेंद्र: a final a after joined letters is often silent.
          if (end && k === "a" && !matra && s.out.at(-2) === VIRAMA) cost = 0.5;
          if (end && k === "a" && !matra && s.out.endsWith("ंद")) cost = 1;
          // Before one last consonant, i and u are as often long: कबीर, अनूप.
          if ((k === "i" || k === "u") && /^(sh|[a-z]h?)$/.test(rest) && !/[aeiou]/.test(rest)) cost = TUNE.closedI;
          if (s.prev === "C") push(i + k.length, s, matra, cost, "V", false);
          else {
            // After an i, a vowel is joined by a glide: "ia" → इया.
            if (s.prev === "V" && /[िी]$/.test(s.out) && /^a|^o/.test(k)) push(i + k.length, s, `य${matra}`, cost + 0.2, "V", false);
            const alone = k === "yen" ? "एं" : k === "iye" ? "इए" : STANDALONE[matra];
            // A word that opens with a single "a" is usually अ, sometimes आ.
            if (alone) push(i + k.length, s, alone, (s.prev === "start" && k === "a" ? (matra ? 1.6 : 0) : cost) + (s.prev === "V" ? 0.4 : 0), "V", false);
          }
        }
      }
      for (const k of CONSONANT_KEYS) {
        if (!w.startsWith(k, i)) continue;
        const to = i + k.length;
        const next = w[to] ?? "";
        const rest = w.slice(to);
        const last = s.out[s.out.length - 1];
        // b + h is almost always one letter, bh.
        const split = /^[bcdgjkpst]$/.test(k) && next === "h" ? (k === "c" ? 9 : 1.8) : 0;
        // n and m before another consonant are usually the dot: आनंद, संबंध.
        if (s.prev === "V" && /^[nm]$/.test(k) && last !== "ं") {
          const dot = k === "n" ? /^[kgcjtdszqx]|^sh/.test(rest) : /^[pbf]/.test(rest);
          if (dot) push(to, s, "ं", 0, "V", false);
          else if (!next && k === "n") push(to, s, "ं", /[ोे]$/.test(s.out) ? 0.5 : /या?$/.test(s.out) ? 0.6 : 2.2, "V", false);
        }
        // A doubled letter typed for one sound: "Anitta" → अनीता.
        if (s.prev === "C" && k.length === 1 && w[i - 1] === k) push(to, s, "", TUNE.single, "C", s.onset);
        for (const [out, base] of CONSONANT_OPTIONS[k]) {
          const cost = base + split;
          if (s.prev !== "C") {
            push(to, s, out, cost, "C", s.prev === "start");
            continue;
          }
          const a = last === "़" ? s.out.slice(-2) : last;
          const joined = joins(a, out[0]);
          push(to, s, VIRAMA + out, cost + (s.onset ? 0 : joined ? 0.1 : 1.4), "C", s.onset);
          push(to, s, out, cost + (s.onset ? 4 : joined ? TUNE.plainJoin : 0.1), "C", false);
        }
      }
    }
  }
  const best = new Map<string, number>();
  for (const s of at[w.length]) {
    const cost = s.cost - TUNE.lm * lm(`^^^${s.out}`, "$");
    if (s.out && cost < (best.get(s.out) ?? Infinity)) best.set(s.out, cost);
  }
  return [...best].map(([word, cost]) => ({ word, cost })).sort((a, b) => a.cost - b.cost);
}

// ---------------------------------------------------------------------------

/** A dictionary word is trusted as the answer up to this distance (longer words get more slack). */
const trust = (length: number) => Math.min(1.05, 0.15 + 0.12 * length);

export function createEngine(entries: DictionaryEntry[] = DICTIONARY): HindiEngine {
  const lm = letterModel(entries.filter((e) => !e.english).map((e) => e.word));
  const exact = new Map<string, string[]>();
  const buckets = new Map<string, { word: string; sound: string; twin: boolean }[]>();
  for (const e of entries) {
    for (const t of e.typed) exact.set(t, [...(exact.get(t) ?? []), e.word]);
    if (e.english) continue;
    const said = romanise(e.word);
    // "mitra" and "mitr", "krishna" and "krishn".
    const spoken = /[^aeiou]a$/.test(said) ? [said, said.slice(0, -1)] : [said];
    for (const spelling of new Set([...spoken, ...e.typed])) {
      const sound = sounds(spelling);
      const twin = doubled(spelling);
      const key = skeleton(sound);
      const list = buckets.get(key);
      if (list) list.push({ word: e.word, sound, twin });
      else buckets.set(key, [{ word: e.word, sound, twin }]);
    }
  }

  function known(typed: string): { word: string; cost: number }[] {
    const s = sounds(typed);
    const best = new Map<string, number>();
    for (const { word, sound, twin } of buckets.get(skeleton(s)) ?? []) {
      const d = soundDistance(s, sound) + (doubled(typed) === twin ? 0 : 0.8);
      if (d < (best.get(word) ?? Infinity)) best.set(word, d);
    }
    return [...best].map(([word, cost]) => ({ word, cost })).sort((a, b) => a.cost - b.cost);
  }

  /** Two known words written as one: "vadhupravesh". */
  function compound(typed: string): string | null {
    let found: { word: string; cost: number } | null = null;
    for (let i = 3; i <= typed.length - 3; i++) {
      const a = known(typed.slice(0, i))[0];
      const b = known(typed.slice(i))[0];
      if (!a || !b || a.cost > 0.25 || b.cost > 0.25) continue;
      const cost = a.cost + b.cost;
      if (!found || cost < found.cost) found = { word: a.word + b.word, cost };
    }
    return found?.word ?? null;
  }

  const cache = new Map<string, string[]>();
  function all(typed: string): string[] {
    const key = typed.toLowerCase().replace(/[^a-z]/g, "");
    const hit = cache.get(key);
    if (hit) return hit;
    const words: string[] = [...(exact.get(key) ?? [])];
    const near = known(key);
    const sure = near.filter((n) => n.cost <= trust(sounds(key).length));
    const maybe = near.filter((n) => n.cost > trust(sounds(key).length) && n.cost <= 2);
    const ruled = readings(key, lm).slice(0, 5).map((r) => r.word);
    const joined = key.length >= 7 && !words.length && !sure.length ? compound(key) : null;
    words.push(...sure.slice(0, 3).map((n) => n.word));
    words.push(...ruled.slice(0, 1), ...(joined ? [joined] : []), ...ruled.slice(1, 3), ...maybe.slice(0, 2).map((n) => n.word), ...ruled.slice(3));
    const list = [...new Set(words)];
    cache.set(key, list);
    return list;
  }

  return {
    convert: (typed) => all(typed)[0] ?? typed,
    suggest: (typed, max = 5) => all(typed).slice(0, max),
  };
}
