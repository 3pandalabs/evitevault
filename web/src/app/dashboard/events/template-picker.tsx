"use client";

import { Check, Heart, Search, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Template } from "@/lib/api/host";
import { Input } from "@/components/ui/input";
import { CoverArt } from "@/lib/coverArt";
import { ALL_FONTS, fontStack, fontStackFor, googleFontsHrefFor, hindiFontsHref } from "@/lib/fontStacks";
import { hasDevanagari } from "@/lib/hindi/script";
import { ANIMATED_BACKGROUNDS, animatedBgPoster } from "@/lib/animatedBg";
import { categoryLabel, sortCategoriesFor } from "@/lib/templateCategories";
import { useMarket } from "@/lib/visitorMarket";
import { cn } from "@/lib/utils";

// Favourited design ids live in the browser, not the account — a favourite is a
// lightweight "come back to this" marker, and keeping it client-side means no
// schema, no endpoint, and it works the same on the new-event and new-greeting
// forms that share this picker.
const FAV_KEY = "ev_fav_templates";

/**
 * The design picker — occasion tabs, with a search box and favourites over the
 * top so a host can either browse by occasion or jump straight to a design they
 * remember. Searching or the favourites filter flattens the tabs into one
 * result grid; clearing them returns to the tab view.
 */
export function TemplatePicker({
  templates,
  value,
  onChange,
  sampleTitle,
  animatedBg,
  onAnimatedBgChange,
  variant = "invitation",
  narrow = false,
}: {
  templates: Template[];
  value: string | null;
  onChange: (id: string) => void;
  /** Previewed as the invitation's headline, so the choice is made against the
   *  host's own event rather than lorem ipsum. */
  sampleTitle: string;
  /** The chosen animated background clip, when the caller lets this picker
   *  offer them (the greeting designer does). The clips browse alongside the
   *  designs: each occasion tab lists its five after the designs, and the
   *  "Animated only" toggle shows just them. */
  animatedBg?: { category: string; slug: string } | null;
  /** Present = show the clip cards. undefined = back to design's own. */
  onAnimatedBgChange?: (next: { category: string; slug: string } | undefined) => void;
  /** What the mini-card previews pretend to be. A greeting has no date, no
   *  RSVP and no "animated design" notion (backgrounds are picked as clips),
   *  so that variant drops the date line, the RSVP chip and the Animated
   *  badge the invitation preview shows. */
  variant?: "invitation" | "greeting";
  /** Two columns at every width: the picker sits in the card editor's
   *  controls column, which is narrow on desktop too. */
  narrow?: boolean;
}) {
  // India accounts see the Indian occasions first, US-only holidays last.
  const market = useMarket();
  const categories = useMemo(
    () => sortCategoriesFor(templates.map((t) => t.category), market),
    [templates, market],
  );

  const [chosen, setChosen] = useState<string | null>(null);
  const selectedCategory = templates.find((t) => t.id === value)?.category;
  const active =
    (chosen && categories.includes(chosen) ? chosen : null) ??
    selectedCategory ??
    categories[0] ??
    null;

  const [query, setQuery] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  // Unlike search/favourites, this doesn't flatten the occasion tabs — "show
  // me the animated ones in Birthday" is a narrower view of the same category,
  // not a different browsing mode, so it layers on top of whichever view
  // (tabs, or the search/favourites grid) is already showing.
  const [animatedOnly, setAnimatedOnly] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(FAV_KEY);
      if (raw) setFavorites(new Set(JSON.parse(raw) as string[]));
    } catch {
      /* ignore a corrupt or unavailable store — favourites are a nicety */
    }
  }, []);

  function toggleFav(id: string) {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify([...next]));
      } catch {
        /* non-fatal */
      }
      return next;
    });
  }

  const q = query.trim().toLowerCase();
  const filtering = q !== "" || favOnly;

  // Computed before the animated filter so the toggle can show how many of
  // the current view (tab, or search/favourites) it would narrow down to.
  const inView = useMemo(() => {
    return filtering
      ? templates.filter(
          (t) =>
            (!favOnly || favorites.has(t.id)) &&
            (!q ||
              t.name.toLowerCase().includes(q) ||
              (t.description ?? "").toLowerCase().includes(q) ||
              categoryLabel(t.category).toLowerCase().includes(q)),
        )
      : templates.filter((t) => t.category === active);
  }, [templates, active, filtering, favOnly, favorites, q]);

  // The background clips browsing with the designs (greeting designer only —
  // the caller passes onAnimatedBgChange). Favourites stay design-only; search
  // matches a clip by its name or occasion.
  const showBgs = Boolean(onAnimatedBgChange);
  const bgsInView = useMemo(() => {
    if (!showBgs || favOnly) return [];
    const all = Object.entries(ANIMATED_BACKGROUNDS).flatMap(([c, clips]) =>
      clips.map((clip) => ({ category: c, ...clip })),
    );
    if (filtering) {
      return all.filter(
        (b) =>
          !q ||
          b.name.toLowerCase().includes(q) ||
          categoryLabel(b.category).toLowerCase().includes(q) ||
          "animated".includes(q),
      );
    }
    return all.filter((b) => b.category === active);
  }, [showBgs, favOnly, filtering, q, active]);

  const animatedInView = inView.filter((t) => t.animated).length;
  // With clip cards available, "Animated only" means THEM — thumbnails with
  // names — not the curated-animated designs; without (the event designer),
  // it keeps its old meaning.
  const shown = animatedOnly ? (showBgs ? [] : inView.filter((t) => t.animated)) : inView;
  const shownBgs = showBgs && !favOnly ? bgsInView : [];
  const animatedCount = showBgs ? bgsInView.length : animatedInView;

  const headline = sampleTitle.trim() || (variant === "greeting" ? "Your greeting" : "Your event");
  const hindiHeadline = hasDevanagari(headline);
  const hindiFonts = hindiFontsHref(ALL_FONTS, headline);
  const selectedName = templates.find((t) => t.id === value)?.name;
  const selectedElsewhere =
    !filtering && value !== null && selectedCategory !== active;

  if (templates.length === 0) {
    return <p className="text-sm text-slate-500">Loading designs…</p>;
  }

  return (
    <div className="space-y-4">
      <link rel="stylesheet" href={googleFontsHrefFor(ALL_FONTS)} />
      {hindiFonts ? <link rel="stylesheet" href={hindiFonts} /> : null}

      {/* Search + favourites, above the occasion tabs. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search designs"
            aria-label="Search designs"
            className="pl-9"
          />
        </div>
        <button
          type="button"
          onClick={() => setFavOnly((v) => !v)}
          aria-pressed={favOnly}
          className={cn(
            "flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm transition",
            favOnly
              ? "border-rose-300 bg-rose-50 text-rose-700"
              : "border-slate-300 text-slate-600 hover:border-slate-400",
          )}
        >
          <Heart className={cn("size-4", favOnly && "fill-rose-500 text-rose-500")} />
          Favourites
          {favorites.size > 0 ? (
            <span className="text-xs text-slate-400">{favorites.size}</span>
          ) : null}
        </button>
        <button
          type="button"
          onClick={() => setAnimatedOnly((v) => !v)}
          aria-pressed={animatedOnly}
          title="Only designs curated to be shown off animated"
          className={cn(
            "flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm transition",
            animatedOnly
              ? "border-violet-300 bg-violet-50 text-violet-700"
              : "border-slate-300 text-slate-600 hover:border-slate-400",
          )}
        >
          <Sparkles className={cn("size-4", animatedOnly && "fill-violet-500 text-violet-500")} />
          Animated only
          <span className="text-xs text-slate-400">{animatedCount}</span>
        </button>
      </div>

      {!filtering && animatedOnly ? (
        <p className="text-xs text-slate-500">
          {showBgs
            ? `${shownBgs.length} animated ${shownBgs.length === 1 ? "background" : "backgrounds"} under ${categoryLabel(active!)}.`
            : `${shown.length} animated ${shown.length === 1 ? "design" : "designs"} under ${categoryLabel(active!)}.`}
        </p>
      ) : null}

      {filtering ? (
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>
            {shown.length + shownBgs.length}{" "}
            {shown.length + shownBgs.length === 1 ? "match" : "matches"}
            {favOnly ? " in favourites" : ""}
            {animatedOnly ? " (animated only)" : ""}
            {q ? ` matching “${query.trim()}”` : ""}
          </span>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setFavOnly(false);
            }}
            className="flex items-center gap-1 hover:text-slate-800"
          >
            <X className="size-3.5" />
            Clear
          </button>
        </div>
      ) : (
        <div
          role="tablist"
          aria-label="Occasion"
          className="-mx-1 flex gap-1 overflow-x-auto border-b border-slate-200 px-1"
        >
          {categories.map((c) => {
            const on = c === active;
            return (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setChosen(c)}
                className={cn(
                  "min-h-11 shrink-0 border-b-2 px-3 pb-2.5 pt-1 text-sm transition",
                  on
                    ? "border-slate-900 font-semibold text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-800",
                )}
              >
                {categoryLabel(c)}
                <span className="ml-1.5 text-xs text-slate-400">
                  {animatedOnly && showBgs
                    ? (ANIMATED_BACKGROUNDS[c]?.length ?? 0)
                    : templates.filter((t) => t.category === c).length}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {selectedElsewhere ? (
        <p className="text-xs text-slate-500">
          Your chosen design, <span className="font-medium">{selectedName}</span>, is under{" "}
          <span className="font-medium">{categoryLabel(selectedCategory!)}</span> — it stays
          selected until you pick another.
        </p>
      ) : null}

      {shown.length + shownBgs.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">
          {animatedOnly
            ? filtering
              ? "No animated designs match."
              : `No animated designs under ${categoryLabel(active!)} yet.`
            : favOnly && !q
              ? "No favourites yet — tap the heart on a design to save it."
              : "No designs match your search."}
        </p>
      ) : (
        <div className={cn("grid gap-3", narrow ? "grid-cols-2" : "sm:grid-cols-3")}>
          {shown.map((t) => {
            const selected = value === t.id;
            const fav = favorites.has(t.id);
            const { palette, fonts, art } = t.theme;
            return (
              // Not a <button> wrapping a <button>: the favourite heart is a
              // sibling overlay so the markup stays valid and its click doesn't
              // also select the design.
              <div key={t.id} className="relative">
                <button
                  type="button"
                  onClick={() => onChange(t.id)}
                  aria-pressed={selected}
                  className={cn(
                    "w-full rounded-xl border-2 p-3 text-left transition",
                    selected ? "border-slate-900" : "border-slate-200 hover:border-slate-300",
                  )}
                >
                  <div className="relative mb-2 h-28 overflow-hidden rounded-lg">
                    <CoverArt art={art ?? "plain"} palette={palette} className="absolute inset-0" />
                    {/* No "Animated" badge: designs are static — a video
                        background is its own explicit choice (the clip cards),
                        so the old curation flag would only mislead. */}
                    <div className="absolute inset-0 flex items-center justify-center p-3">
                      <div
                        className="w-full rounded-md px-2 py-2.5 text-center shadow-sm"
                        style={{ backgroundColor: palette.surface, color: palette.text }}
                      >
                        <p
                          className={cn("truncate text-[13px] font-semibold", hindiHeadline ? "leading-normal" : "leading-tight")}
                          style={{ fontFamily: fontStackFor(fonts.heading, headline) }}
                        >
                          {headline}
                        </p>
                        <p
                          className="mt-0.5 text-[9px]"
                          style={{ color: palette.muted, fontFamily: fontStack(fonts.body) }}
                        >
                          {variant === "greeting" ? "With love, from you" : "Saturday 7:00 PM"}
                        </p>
                        {variant === "invitation" ? (
                          <span
                            className="mt-1.5 inline-block rounded px-2 py-0.5 text-[9px] font-semibold"
                            style={{ backgroundColor: palette.accent, color: palette.accentText }}
                          >
                            RSVP
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <p className="flex items-center gap-1 pr-7 text-sm font-medium">
                    {selected ? <Check className="size-3.5 shrink-0" /> : null}
                    {t.name}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">{t.description}</p>
                </button>

                <button
                  type="button"
                  onClick={() => toggleFav(t.id)}
                  aria-pressed={fav}
                  aria-label={fav ? `Remove ${t.name} from favourites` : `Save ${t.name} to favourites`}
                  title={fav ? "Remove from favourites" : "Save to favourites"}
                  className="absolute right-2 top-2 rounded-full bg-white/80 p-1.5 shadow-sm backdrop-blur-sm transition hover:bg-white"
                >
                  <Heart
                    className={cn("size-4", fav ? "fill-rose-500 text-rose-500" : "text-slate-400")}
                  />
                </button>
              </div>
            );
          })}

          {/* The animated background clips, browsing right beside the designs.
              Picking one layers that video behind whichever design is chosen;
              picking it again goes back to the design's own behaviour. */}
          {shownBgs.map((b) => {
            const selected =
              !!animatedBg && animatedBg.category === b.category && animatedBg.slug === b.slug;
            return (
              <button
                key={`bg:${b.category}:${b.slug}`}
                type="button"
                onClick={() =>
                  onAnimatedBgChange?.(
                    selected ? undefined : { category: b.category, slug: b.slug },
                  )
                }
                aria-pressed={selected}
                className={cn(
                  "w-full rounded-xl border-2 p-3 text-left transition",
                  selected ? "border-slate-900" : "border-slate-200 hover:border-slate-300",
                )}
              >
                <div className="relative mb-2 h-28 overflow-hidden rounded-lg">
                  {/* eslint-disable-next-line @next/next/no-img-element -- small
                      local poster thumbnail; next/image buys nothing here */}
                  <img
                    src={animatedBgPoster(b.category, b.slug)}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                  <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-white/85 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 shadow-sm backdrop-blur-sm">
                    <Sparkles className="size-3" />
                    Animated
                  </span>
                </div>
                <p className="flex items-center gap-1 text-sm font-medium">
                  {selected ? <Check className="size-3.5 shrink-0" /> : null}
                  {b.name}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {filtering ? `${categoryLabel(b.category)} — ` : ""}Video background behind your
                  card.
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
