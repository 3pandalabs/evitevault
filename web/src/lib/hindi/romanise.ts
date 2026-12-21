// Devanagari → the Latin spelling people type for it ("विवाह" → "vivaah").
// Used to index the dictionary (engine.ts) and to offer an English version of
// a Hindi title where Hindi can't be shown (video invites).

const CONSONANTS: Record<string, string> = {
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n",
  ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n", त: "t", थ: "th", द: "d", ध: "dh", न: "n",
  प: "p", फ: "ph", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h", ळ: "l",
};
// With a nukta: क़ ख़ ग़ ज़ ड़ ढ़ फ़.
const NUKTA: Record<string, string> = { क: "q", ख: "kh", ग: "g", ज: "z", ड: "r", ढ: "rh", फ: "f" };
const MATRAS: Record<string, string> = {
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e",
};
const VOWELS: Record<string, string> = {
  अ: "a", आ: "aa", इ: "i", ई: "ee", उ: "u", ऊ: "oo", ऋ: "ri", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o", ॐ: "om",
};

type Syllable = { onset: string; joined: boolean; vowel: string; inherent: boolean; coda: string };

function syllables(word: string): Syllable[] {
  const s = Array.from(word.normalize("NFD"));
  const out: Syllable[] = [];
  let onset = "";
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (CONSONANTS[c]) {
      const nukta = s[i + 1] === "़";
      const roman = nukta ? (NUKTA[c] ?? CONSONANTS[c]) : CONSONANTS[c];
      if (nukta) i++;
      // ज्ञ is said, and typed, "gy".
      if (c === "ज" && s[i + 1] === "्" && s[i + 2] === "ञ") {
        onset += "gy";
        i += 2;
      } else onset += roman;
      count++;
      const next = s[i + 1];
      if (next === "्") {
        i++;
        // A trailing halant ends the word on the bare consonant.
        if (i === s.length - 1) out.push({ onset, joined: count > 1, vowel: "", inherent: false, coda: "" });
        continue;
      }
      const matra = next !== undefined ? MATRAS[next] : undefined;
      if (matra) i++;
      out.push({ onset, joined: count > 1, vowel: matra ?? "a", inherent: !matra, coda: "" });
      onset = "";
      count = 0;
    } else if (VOWELS[c]) {
      out.push({ onset: "", joined: false, vowel: VOWELS[c], inherent: false, coda: "" });
    } else if (c === "ं" || c === "ँ") {
      const labial = /^[पफबभम]/.test(s[i + 1] ?? "");
      if (out.length) out[out.length - 1].coda = labial ? "m" : "n";
    } else if (c === "ः" && out.length) out[out.length - 1].coda = "h";
  }
  return out;
}

/** One word, long vowels doubled. Silent inherent vowels are left out. */
export function romanise(word: string): string {
  const syl = syllables(word);
  const last = syl.length - 1;
  if (last > 0 && syl[last].inherent && !syl[last].coda && !syl[last].joined) syl[last].vowel = "";
  // A short "a" between two sounded syllables is silent: जनमत, मनोरमा.
  for (let i = last - 1; i > 0; i--) {
    const s = syl[i];
    if (s.inherent && !s.coda && !s.joined && syl[i - 1].vowel && !syl[i - 1].coda && syl[i + 1].vowel && !syl[i + 1].joined && syl[i + 1].onset) {
      s.vowel = "";
    }
  }
  return syl.map((s) => s.onset + s.vowel + s.coda).join("");
}

/** Hindi words in a sentence as an English reader expects them: "Shubh Vivah". */
export function romaniseText(text: string): string {
  return text
    .replace(/।/g, ".")
    .replace(/[ऀ-ॿ]+/g, (w) => {
      const r = romanise(w).replace(/aa/g, "a").replace(/ee$/, "i").replace(/oo$/, "u").replace(/ee/g, "i").replace(/oo/g, "u");
      return r.charAt(0).toUpperCase() + r.slice(1);
    });
}
