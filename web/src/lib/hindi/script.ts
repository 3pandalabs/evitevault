// Small Devanagari helpers that ANY page may load (the engine and dictionary
// are separate and lazy, see load.ts): "is there Hindi here?" and cutting text
// without breaking a letter from its matras.

const DEVANAGARI = /[ऀ-ॿ꣠-ꣿ]/;

export function hasDevanagari(text: string | null | undefined): boolean {
  return Boolean(text) && DEVANAGARI.test(text!);
}

/** What document.fonts.load must be given: without Devanagari in the sample
 *  only the font's Latin subset is fetched. Never the host's own words. */
export const HINDI_SAMPLE = "शुभ विवाह श्री";

type Segmenter = { segment(text: string): Iterable<{ segment: string }> };
let segmenter: Segmenter | null | undefined;

function getSegmenter(): Segmenter | null {
  if (segmenter === undefined) {
    try {
      const S = (Intl as unknown as { Segmenter?: new (l: string, o: object) => Segmenter }).Segmenter;
      segmenter = S ? new S("hi", { granularity: "grapheme" }) : null;
    } catch {
      segmenter = null;
    }
  }
  return segmenter;
}

/** For browsers without Intl.Segmenter: a base character and what hangs on it. */
function roughClusters(text: string): string[] {
  const out: string[] = [];
  for (const ch of Array.from(text)) {
    const prev = out[out.length - 1];
    const attaches = /^[\p{M}‍︎️\u{1f3fb}-\u{1f3ff}]$/u.test(ch) || prev?.endsWith("‍");
    if (prev !== undefined && attaches) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/**
 * The text as pieces that may be separated without breaking a letter. On top
 * of the browser's own rules, a consonant joined to the next one by a halant
 * (क्ष, स्त्र) stays whole: engines older than Unicode 15.1 split there.
 */
export function graphemes(text: string, useSegmenter = true): string[] {
  const seg = useSegmenter ? getSegmenter() : null;
  const raw = seg ? Array.from(seg.segment(text), (s) => s.segment) : roughClusters(text);
  const out: string[] = [];
  for (const g of raw) {
    const prev = out[out.length - 1];
    if (prev && /्[‌‍]?$/.test(prev) && /^[क-हक़-य़]/.test(g)) out[out.length - 1] += g;
    else out.push(g);
  }
  return out;
}
