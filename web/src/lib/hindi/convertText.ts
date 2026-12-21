// Which words of a text box to turn into Hindi, and where. Pure: the text
// before and after an edit go in, replacements come out, so it works the same
// for a desktop keyboard and an Android one (which reports no usable keys).
// The DOM side is components/hindi/HindiField.tsx.

export type Word = { start: number; end: number; word: string };
export type Edit = { start: number; end: number; text: string };

/** Typing one of these finishes the word before it. A dot, colon, slash, @ or
 *  hyphen doesn't: it may be the middle of a link or an email address. */
const FINISHES = /[\s,!?;)।|]/;
const SPACE = /\s/;

/** Links, email addresses, handles and hashtags are never touched. */
function isAddress(chunk: string): boolean {
  return /[@#]|:\/\/|^www\.|[a-z0-9-]\.[a-z]{2,}/i.test(chunk);
}

/** Capital letters without a vowel are abbreviations: RSVP, DJ, BBQ. */
const isAbbreviation = (word: string) => /^[B-DF-HJ-NP-TV-Z]{2,}$/.test(word) || /^rsvp$/i.test(word);

/** The English words between `from` and `to` that Hindi typing may convert. */
export function wordsIn(text: string, from = 0, to = text.length, keep?: ReadonlySet<string>): Word[] {
  const out: Word[] = [];
  const chunks = /\S+/g;
  chunks.lastIndex = from;
  for (let c = chunks.exec(text); c && c.index < to; c = chunks.exec(text)) {
    const chunk = c[0];
    if (isAddress(chunk)) continue;
    for (const m of chunk.matchAll(/[\p{L}\p{M}\p{N}'’_]+/gu)) {
      const word = m[0];
      const start = c.index + m.index;
      const end = start + word.length;
      // Plain letters only: not 2nd, don't, José, or anything already Hindi.
      if (end > to || word.length < 2 || !/^[A-Za-z]+$/.test(word)) continue;
      if (isAbbreviation(word) || keep?.has(word.toLowerCase())) continue;
      if (/^(am|pm)$/i.test(word) && /\d\s?$/.test(text.slice(0, start))) continue;
      out.push({ start, end, word });
    }
  }
  return out;
}

function chunkStart(text: string, at: number): number {
  let i = at;
  while (i > 0 && !SPACE.test(text[i - 1])) i--;
  return i;
}

/**
 * The words an edit just finished: something was inserted before `caret` and
 * it holds a space or punctuation. Nothing for deletions, or when text
 * changed anywhere else (a correction elsewhere in the box).
 */
export function finishedWords(before: string, after: string, caret: number, keep?: ReadonlySet<string>): Word[] {
  let tail = after.length - caret;
  if (tail < 0 || tail > before.length || before.slice(before.length - tail) !== after.slice(caret)) return [];
  const limit = Math.min(caret, before.length - tail);
  let p = 0;
  while (p < limit && before[p] === after[p]) p++;
  // What really changed: a correction further back leaves the end as it was.
  while (tail < Math.min(before.length, after.length) - p && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  let last = after.length - tail - 1;
  while (last >= p && !FINISHES.test(after[last])) last--;
  if (last < p) return [];
  return wordsIn(after, chunkStart(after, p), last, keep);
}

/** The words touching the caret, for leaving the box without a last space. */
export function unfinishedWords(text: string, caret: number, keep?: ReadonlySet<string>): Word[] {
  let end = caret;
  while (end < text.length && !SPACE.test(text[end])) end++;
  return wordsIn(text, chunkStart(text, caret), end, keep);
}

/** Applies replacements and keeps the caret where the writer left it. */
export function applyEdits(text: string, caret: number, edits: Edit[]): { text: string; caret: number } {
  let out = text;
  let at = caret;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    if (caret >= e.end) at += e.text.length - (e.end - e.start);
    else if (caret > e.start) at = e.start + e.text.length;
  }
  return { text: out, caret: at };
}

/** The word the caret is in or right after, English or Hindi; null between words. */
export function wordAt(text: string, caret: number): Word | null {
  const part = /[A-Za-zऀ-ॣॱ-ॿ‌‍]/;
  let start = caret;
  let end = caret;
  while (start > 0 && part.test(text[start - 1])) start--;
  while (end < text.length && part.test(text[end])) end++;
  return start === end ? null : { start, end, word: text.slice(start, end) };
}
