"use client";

// The "Animated background" section: every curated background clip
// (ANIMATED_BACKGROUNDS — plain scenic loops, no pandas), shown as poster
// thumbnails with names, filtered by occasion chips. Three kinds of choice:
//
//   undefined — "Design's own": an animated design keeps its automatic clip,
//               a static design stays still. The default.
//   null      — "None": no animation even on an animated design.
//   {category, slug} — exactly that clip, from any occasion.
//
// The chips default to the selected design's occasion so the clips on screen
// match the card, but every occasion stays reachable — a birthday card may
// well want the party confetti.

import { useState } from "react";
import { ANIMATED_BACKGROUNDS, animatedBgPoster } from "@/lib/animatedBg";
import { categoryLabel } from "@/lib/templateCategories";
import { cn } from "@/lib/utils";

export type AnimatedBgChoice = { category: string; slug: string } | null;

export function AnimatedBgPicker({
  value,
  onChange,
  defaultCategory,
}: {
  /** undefined = design's own, null = none, object = that clip. */
  value: AnimatedBgChoice | undefined;
  onChange: (next: AnimatedBgChoice | undefined) => void;
  /** The selected design's occasion — the chips open on it. */
  defaultCategory?: string | null;
}) {
  const categories = Object.keys(ANIMATED_BACKGROUNDS);
  const [chip, setChip] = useState<string>(
    defaultCategory && categories.includes(defaultCategory) ? defaultCategory : categories[0],
  );
  // Follow the design when its occasion changes, until the host browses the
  // chips themselves.
  const [chipTouched, setChipTouched] = useState(false);
  const active =
    !chipTouched && defaultCategory && categories.includes(defaultCategory)
      ? defaultCategory
      : chip;

  const clips = ANIMATED_BACKGROUNDS[active] ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => {
              setChip(c);
              setChipTouched(true);
            }}
            aria-pressed={c === active}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs transition",
              c === active
                ? "border-violet-300 bg-violet-50 font-medium text-violet-700"
                : "border-slate-300 text-slate-600 hover:border-slate-400",
            )}
          >
            {categoryLabel(c)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        <OptionTile
          selected={value === undefined}
          label="Design's own"
          hint="Animated designs pick a clip for you"
          onClick={() => onChange(undefined)}
        />
        <OptionTile
          selected={value === null}
          label="None"
          hint="No animation"
          onClick={() => onChange(null)}
        />
        {clips.map((clip) => {
          const selected =
            !!value && value.category === active && value.slug === clip.slug;
          return (
            <button
              key={clip.slug}
              type="button"
              onClick={() => onChange({ category: active, slug: clip.slug })}
              aria-pressed={selected}
              className={cn(
                "overflow-hidden rounded-lg border text-left transition",
                selected
                  ? "border-slate-900 ring-1 ring-slate-900"
                  : "border-slate-200 hover:border-slate-400",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- small
                  local poster thumbnails; next/image buys nothing here */}
              <img
                src={animatedBgPoster(active, clip.slug)}
                alt=""
                loading="lazy"
                className="aspect-video w-full object-cover"
              />
              <span className="block truncate px-1.5 py-1 text-xs text-slate-700">
                {clip.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function OptionTile({
  selected,
  label,
  hint,
  onClick,
}: {
  selected: boolean;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1.5 py-2 text-center transition",
        selected
          ? "border-slate-900 ring-1 ring-slate-900"
          : "border-slate-200 hover:border-slate-400",
      )}
    >
      <span className="text-xs font-medium text-slate-800">{label}</span>
      <span className="text-[10px] leading-tight text-slate-500">{hint}</span>
    </button>
  );
}
