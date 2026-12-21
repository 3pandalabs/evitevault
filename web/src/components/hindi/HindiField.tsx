"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Input, Textarea } from "@/components/ui/input";
import { applyEdits, finishedWords, unfinishedWords, wordAt, wordsIn, type Edit, type Word } from "@/lib/hindi/convertText";
import {
  chosen,
  hindiToolsNow,
  keepEnglish,
  loadHindiTools,
  typedFor,
  useHindiTyping,
  type HindiTools,
} from "@/lib/hindi/load";
import { hasDevanagari } from "@/lib/hindi/script";
import { cn } from "@/lib/utils";

type Box = HTMLInputElement | HTMLTextAreaElement;
type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onValue: (value: string) => void;
  /** A <textarea> of this many rows instead of an <input>. */
  rows?: number;
  /** Plain element with only `className`, not the shared Input/Textarea look. */
  bare?: boolean;
};

// Is a mouse button (or a tap, which browsers replay as mouse events) down?
let pressing = false;
let watching = false;
function watchPress() {
  if (watching) return;
  watching = true;
  window.addEventListener("mousedown", () => (pressing = true), true);
  window.addEventListener("mouseup", () => (pressing = false), true);
  window.addEventListener("dragend", () => (pressing = false), true);
}

/**
 * A text box where "Shubh Vivah" becomes "शुभ विवाह" while the Hindi switch
 * (HindiSwitch) is on; with it off, an ordinary Input or Textarea.
 *
 * Works from the text before and after each change, never from key codes:
 * Android keyboards report 229 for every key. While a keyboard is composing
 * the text is left alone, because changing it then makes Android repeat
 * letters; the word is converted when the composition ends.
 */
export function HindiField({ value, onValue, rows, bare, className, maxLength, ...rest }: Props) {
  const on = useHindiTyping();
  const box = useRef<Box | null>(null);
  const seen = useRef(value); // the text before the change being handled
  const beforeCompose = useRef<string | null>(null);
  const applying = useRef(false);
  const under = useRef<HTMLDivElement | null>(null); // the row under the box
  const typing = useRef(false); // letters typed since the last conversion
  const [tools, setTools] = useState<HindiTools | null>(hindiToolsNow);
  const [active, setActive] = useState<Word | null>(null);
  const [focused, setFocused] = useState(false);
  const [tooLong, setTooLong] = useState(false);

  useLayoutEffect(() => {
    seen.current = value;
  }, [value]);

  useEffect(() => {
    if (!on || tools) return;
    let live = true;
    loadHindiTools().then((t) => live && setTools(t), () => {});
    return () => {
      live = false;
    };
  }, [on, tools]);

  useEffect(watchPress, []);

  /** The row under the box empties on blur. If a press caused the blur, that
   *  would move the page mid-press and the button being pressed would never
   *  get its click, so hold the row's height until the press is over. */
  function holdHeight() {
    const row = under.current;
    if (!row || !pressing) return;
    row.style.minHeight = `${row.offsetHeight}px`;
    const release = () => {
      window.removeEventListener("mouseup", release);
      window.removeEventListener("dragend", release);
      // After the click that follows mouseup.
      setTimeout(() => (row.style.minHeight = ""), 50);
    };
    window.addEventListener("mouseup", release);
    window.addEventListener("dragend", release);
  }

  const toHindi = (t: HindiTools, word: string) => chosen.get(word.toLowerCase()) ?? t.engine.convert(word);

  function editsFor(t: HindiTools, words: Word[]): Edit[] {
    return words.map((w) => {
      const text = toHindi(t, w.word);
      typedFor.set(text, w.word);
      return { start: w.start, end: w.end, text };
    });
  }

  function fits(text: string, caret: number, edits: Edit[]) {
    const next = applyEdits(text, caret, edits);
    const ok = !maxLength || maxLength < 0 || next.text.length <= maxLength;
    setTooLong(!ok);
    return ok ? next : null;
  }

  /** Replaces text in the focused box the way typing would, so Ctrl+Z and the
   *  phone's own undo bring the English back. */
  function replace(edits: Edit[], caretAfter?: number) {
    const el = box.current;
    if (!el || !edits.length) return;
    const next = fits(el.value, el.selectionStart ?? el.value.length, edits);
    if (!next) return;
    applying.current = true;
    try {
      for (const e of [...edits].sort((a, b) => b.start - a.start)) {
        el.setSelectionRange(e.start, e.end);
        if (!document.execCommand("insertText", false, e.text)) {
          el.setRangeText(e.text, e.start, e.end, "end");
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
      const caret = caretAfter ?? next.caret;
      el.setSelectionRange(caret, caret);
    } finally {
      applying.current = false;
    }
    typing.current = false;
    const last = [...edits].sort((a, b) => a.start - b.start).at(-1)!;
    const moved = next.text.length - el.value.length; // 0 unless the browser refused
    if (moved === 0) {
      const shift = edits.reduce((n, e) => (e.start < last.start ? n + e.text.length - (e.end - e.start) : n), 0);
      setActive({ start: last.start + shift, end: last.start + shift + last.text.length, word: last.text });
    }
  }

  function convertFinished(before: string, after: string) {
    const caret = box.current?.selectionStart ?? after.length;
    const words = finishedWords(before, after, caret, keepEnglish);
    if (!words.length) return;
    const run = (t: HindiTools) => {
      // The engine may arrive a moment later: only if nothing moved meanwhile.
      const el = box.current;
      if (el && el === document.activeElement && words.every((w) => el.value.slice(w.start, w.end) === w.word)) {
        replace(editsFor(t, words));
      }
    };
    // After React has put the typed text into state, so both agree.
    const now = hindiToolsNow();
    if (now) queueMicrotask(() => run(now));
    else loadHindiTools().then(run, () => {});
  }

  function onChange(e: React.ChangeEvent<Box>) {
    const before = seen.current;
    const after = e.target.value;
    seen.current = after;
    onValue(after);
    if (!on || applying.current) return;
    const native = e.nativeEvent as InputEvent;
    const kind = native.inputType ?? "";
    // Undo, redo, deleting and pasting are the writer's own business.
    if (/^(history|delete)|From(Paste|Drop|Yank)/.test(kind)) {
      typing.current = false;
      beforeCompose.current = null;
      setActive(null);
      if (kind.startsWith("history")) queueMicrotask(afterUndo);
      return;
    }
    typing.current = true;
    if (native.isComposing) {
      beforeCompose.current ??= before;
      return;
    }
    const from = beforeCompose.current ?? before;
    beforeCompose.current = null;
    convertFinished(from, after);
  }

  /** Undoing a conversion leaves the English word selected, so the next key
   *  would wipe it: put the caret back after the word and its space. */
  function afterUndo() {
    const el = box.current;
    if (!el || el !== document.activeElement || el.selectionStart === el.selectionEnd) return;
    const end = el.selectionEnd ?? el.value.length;
    const caret = /[\s,!?;)।|]/.test(el.value[end] ?? "") ? end + 1 : end;
    el.setSelectionRange(caret, caret);
  }

  function onCompositionEnd() {
    const from = beforeCompose.current;
    beforeCompose.current = null;
    if (on && from !== null && box.current) convertFinished(from, box.current.value);
  }

  /** Leaving the box, or Enter in a one-line box: the last word has no space after it. */
  function finishLastWord() {
    const el = box.current;
    if (!on || !typing.current || !el || beforeCompose.current !== null) return;
    typing.current = false;
    const words = unfinishedWords(el.value, el.selectionStart ?? el.value.length, keepEnglish);
    const text = el.value;
    const run = (t: HindiTools) => {
      if (!words.length || seen.current !== text) return;
      const next = fits(text, text.length, editsFor(t, words));
      if (!next) return;
      seen.current = next.text;
      onValue(next.text);
    };
    const now = hindiToolsNow();
    if (now) run(now);
    else loadHindiTools().then(run, () => {});
  }

  function onSelect() {
    const el = box.current;
    if (!on || !el || applying.current || beforeCompose.current !== null) return;
    if (el.selectionStart !== el.selectionEnd) return setActive(null);
    const word = wordAt(el.value, el.selectionStart ?? 0);
    // Right after a conversion the caret sits past the space: keep its choices up.
    if (word) setActive(word);
    else setActive((a) => (a && el.selectionStart === a.end + 1 && el.value.slice(a.start, a.end) === a.word ? a : null));
  }

  function pick(text: string, english: string) {
    if (!active) return;
    if (hasDevanagari(text)) {
      typedFor.set(text, english);
      chosen.set(english.toLowerCase(), text);
      keepEnglish.delete(english.toLowerCase());
    } else keepEnglish.add(english.toLowerCase());
    box.current?.focus();
    replace([{ start: active.start, end: active.end, text }]);
    typing.current = false;
  }

  function convertAll() {
    const el = box.current;
    if (!el || !tools) return;
    el.focus();
    replace(editsFor(tools, wordsIn(el.value, 0, el.value.length, keepEnglish)), undefined);
    setActive(null);
  }

  const shared = {
    ...(rest as object),
    ref: (el: Box | null) => {
      box.current = el;
    },
    value,
    maxLength,
    className,
    onChange,
    onCompositionEnd,
    onSelect,
    onFocus: () => setFocused(true),
    onBlur: () => {
      holdHeight();
      finishLastWord();
      setFocused(false);
      setActive(null);
    },
    onKeyDown: (e: React.KeyboardEvent<Box>) => {
      if (rows === undefined && e.key === "Enter" && !e.nativeEvent.isComposing) finishLastWord();
    },
    // Autocorrect would turn "vivah" into an English word first.
    ...(on ? { autoCorrect: "off", autoCapitalize: "off", spellCheck: false } : {}),
  };
  const Element = (bare ? (rows === undefined ? "input" : "textarea") : rows === undefined ? Input : Textarea) as React.ElementType;
  const field = <Element {...shared} {...(rows === undefined ? {} : { rows })} />;
  if (!on) return field;

  const live = active && value.slice(active.start, active.end) === active.word ? active : null;
  const english = live ? (hasDevanagari(live.word) ? (typedFor.get(live.word) ?? tools?.romaniseText(live.word)) : live.word) : undefined;
  const options =
    live && english && tools
      ? [...new Set([...(hasDevanagari(live.word) ? [live.word] : []), ...tools.engine.suggest(english)])].slice(0, 6)
      : [];
  const left = tools && !live ? wordsIn(value, 0, value.length, keepEnglish).length : 0;

  return (
    <div className="min-w-0">
      {field}
      {/* preventDefault: tapping a choice must not close the phone's keyboard. */}
      <div ref={under} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
        {options.length ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5" role="group" aria-label={`Other spellings for ${english}`}>
            {options.map((o) => (
              <Choice key={o} on={o === live!.word} lang="hi" onClick={() => pick(o, english!)}>
                {o}
              </Choice>
            ))}
            <Choice on={live!.word === english} onClick={() => pick(english!, english!)}>
              {english}
            </Choice>
          </div>
        ) : left > 0 && !focused ? (
          <button type="button" onClick={convertAll} className="mt-1 min-h-11 text-left text-xs font-medium text-violet-700 underline underline-offset-4">
            Change these words to हिंदी
          </button>
        ) : focused ? (
          <p className="mt-1.5 flex min-h-11 items-center text-xs text-zinc-600">
            Type in English letters. Tap a word to change its spelling or go back to English.
          </p>
        ) : null}
      </div>
      {tooLong ? (
        <p role="status" className="mt-1 text-xs text-amber-700">
          There is no room left in this box for the Hindi word, so it stays in English.
        </p>
      ) : null}
    </div>
  );
}

function Choice({ on, lang, onClick, children }: { on: boolean; lang?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      lang={lang}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "min-h-11 min-w-11 rounded-full border px-3 text-base leading-normal",
        on ? "border-violet-300 bg-violet-100 font-semibold text-violet-900" : "border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50",
      )}
    >
      {children}
    </button>
  );
}
