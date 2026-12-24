"use client";

import { Undo2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useHindiTyping } from "@/lib/hindi/load";
import { wordingsForOccasion } from "@/lib/hindi/occasions";
import type { HindiWording } from "@/lib/hindi/wording";

type Props = {
  kind: "invite" | "greeting";
  /** What the boxes hold now, so "Undo" can put it back. */
  current: Partial<HindiWording>;
  onPick: (words: Partial<HindiWording>) => void;
  /** The occasion chosen on the page, as a template category key
   *  (lib/templateCategories.ts). Only its words are offered, and the list
   *  hides when it has none; null/undefined offers every wording. */
  occasion?: string | null;
};

// The wording list is only fetched while Hindi typing is on.
const List = dynamic(
  () => import("@/lib/hindi/wording").then((m) => ({ default: (p: Props) => <WordingList {...p} words={p.kind === "invite" ? m.HINDI_INVITES : m.HINDI_GREETINGS} /> })),
  { ssr: false },
);

/** Ready-made Hindi words, one chip per occasion. Shown while Hindi typing is on. */
export function HindiWordings(props: Props) {
  return useHindiTyping() ? <List {...props} /> : null;
}

function WordingList({ kind, current, onPick, occasion, words: all }: Props & { words: HindiWording[] }) {
  const [before, setBefore] = useState<Partial<HindiWording> | null>(null);
  const words = wordingsForOccasion(all, occasion);
  // Nothing fits this occasion: no list (Undo stays reachable while it matters).
  if (words.length === 0 && !before) return null;
  return (
    <fieldset className="min-w-0">
      <legend className="text-xs font-medium text-zinc-700">
        Ready-made Hindi words <span className="font-normal">({kind === "invite" ? "tap an occasion" : "tap one"}, then change what you like)</span>
      </legend>
      <div className="mt-1.5 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
        {before ? (
          <button
            type="button"
            onClick={() => {
              onPick(before);
              setBefore(null);
            }}
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-900 hover:bg-zinc-50"
          >
            <Undo2 className="size-4" aria-hidden />
            Undo
          </button>
        ) : null}
        {words.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => {
              setBefore((b) => b ?? current);
              onPick(w);
            }}
            className="min-h-11 shrink-0 rounded-full border border-zinc-200 bg-white px-4 text-left text-sm text-zinc-800 hover:bg-zinc-50"
          >
            {w.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
