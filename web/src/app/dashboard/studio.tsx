"use client";

// The "party studio" building blocks (2026-11-28): the confetti backdrop, the
// per-event look (its own template colours + cover art) for cards and the
// event header, the RSVP donut, the guest avatar stack, countdown stickers,
// stat bubbles, the hero decorations and the publish confetti burst. Pure CSS
// and inline SVG; every colour comes from ./palette.ts or from the event's
// own (server-validated) template palette.

import { useEffect, useState } from "react";
import {
  getEvent,
  listGuests,
  listTemplates,
  presignDownload,
  type EventSummary,
  type GuestRow,
  type Template,
  type ThemeOverrides,
} from "@/lib/api/host";
import type { ArtPalette } from "@/lib/coverArt";
import { countdown, hashIndex, initials } from "@/lib/studio";
import { cn } from "@/lib/utils";
import {
  AVATAR_HUES,
  CONFETTI,
  CONFETTI_BG,
  CONFETTI_STROKE,
  COUNTDOWN_HUE,
  FALLBACK_LOOKS,
  HUES,
  PAGE_BG,
  RSVP_HUE,
  STICKER_CHIP,
} from "./palette";

// --- backdrop ----------------------------------------------------------------

/**
 * Confetti layer over PAGE_BG: squiggles, triangles, dots and stars tiled as
 * one SVG pattern, drifting slowly (globals.css `.rv-drift`, off for reduced
 * motion). Absolute (the page wrapper is `relative isolate`) and behind everything, so it spans the whole page and never affects layout.
 */
export function StudioBackdrop() {
  const shapes = [
    // [kind, x, y, rotate, colour index]
    ["squiggle", 20, 30, -12, 0],
    ["tri", 150, 40, 18, 2],
    ["dot", 100, 110, 0, 1],
    ["star", 200, 150, 10, 3],
    ["bar", 40, 180, 35, 4],
    ["dot", 230, 60, 0, 5],
    ["squiggle", 120, 210, 20, 6],
    ["tri", 10, 110, -30, 1],
    ["bar", 190, 230, -20, 2],
    ["dot", 70, 250, 0, 3],
  ] as const;
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0 -z-10 overflow-hidden", PAGE_BG)}>
      <svg className="rv-drift absolute -inset-[140px] h-[calc(100%+280px)] w-[calc(100%+280px)] opacity-60">
        <defs>
          <pattern id="rv-confetti" width="260" height="260" patternUnits="userSpaceOnUse">
            {shapes.map(([kind, x, y, r, c], i) => (
              <g key={i} transform={`translate(${x} ${y}) rotate(${r})`} className={CONFETTI[c]}>
                {kind === "squiggle" ? (
                  <path d="M0 6 q6 -10 12 0 t12 0 t12 0" fill="none" strokeWidth="4" strokeLinecap="round" className={CONFETTI_STROKE[c]} />
                ) : kind === "tri" ? (
                  <path d="M0 14 L8 0 L16 14 Z" />
                ) : kind === "dot" ? (
                  <circle r="5" />
                ) : kind === "star" ? (
                  <path d="M8 0 L10 6 L16 6 L11 10 L13 16 L8 12 L3 16 L5 10 L0 6 L6 6 Z" />
                ) : (
                  <rect width="18" height="6" rx="3" />
                )}
              </g>
            ))}
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#rv-confetti)" />
      </svg>
    </div>
  );
}


// --- confetti burst ---------------------------------------------------------

/** A one-shot DOM confetti burst from the top of the screen (publish, ...). Skipped for reduced motion. */
export function burstConfetti() {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const root = document.createElement("div");
  root.setAttribute("aria-hidden", "true");
  root.className = "pointer-events-none fixed inset-0 z-[60] overflow-hidden";
  for (let i = 0; i < 60; i++) {
    const p = document.createElement("span");
    p.className = cn("rv-confetti-piece absolute top-0 block rounded-sm", CONFETTI_BG[i % CONFETTI_BG.length]);
    const size = 6 + Math.random() * 7;
    p.style.left = `${Math.random() * 100}%`;
    p.style.width = `${size}px`;
    p.style.height = `${size * (0.4 + Math.random() * 0.6)}px`;
    p.style.setProperty("--rv-x", `${(Math.random() - 0.5) * 220}px`);
    p.style.setProperty("--rv-r", `${(Math.random() - 0.5) * 900}deg`);
    p.style.animationDelay = `${Math.random() * 250}ms`;
    p.style.animationDuration = `${1400 + Math.random() * 900}ms`;
    root.appendChild(p);
  }
  document.body.appendChild(root);
  window.setTimeout(() => root.remove(), 2800);
}

// --- per-event look -----------------------------------------------------------

export type Look = { palette: ArtPalette; art: string; headingFont: string | null };

let templatesPromise: Promise<Map<string, Template>> | null = null;
/** Templates are the same for everyone and rarely change: fetched once per page load. */
export function templatesById(): Promise<Map<string, Template>> {
  templatesPromise ??= listTemplates()
    .then((r) => new Map(r.templates.map((t) => [t.id, t])))
    .catch(() => {
      templatesPromise = null;
      return new Map<string, Template>();
    });
  return templatesPromise;
}

export function fallbackLook(id: string): Look {
  return { palette: FALLBACK_LOOKS[hashIndex(id, FALLBACK_LOOKS.length)], art: "confetti", headingFont: null };
}

/** The template's look with the event's (or greeting's) own overrides on top. */
export function resolveLook(
  id: string,
  template: Template | undefined,
  overrides: ThemeOverrides | null | undefined,
): Look {
  if (!template) {
    const fb = fallbackLook(id);
    return overrides?.art ? { ...fb, art: overrides.art } : fb;
  }
  return {
    palette: { ...template.theme.palette, ...(overrides?.palette ?? {}) } as ArtPalette,
    art: overrides?.art ?? template.theme.art ?? "plain",
    headingFont: overrides?.fonts?.heading ?? template.theme.fonts.heading ?? null,
  };
}

// The list projection has no template, so each visible card reads its event
// (and guests, for the avatars) once. Cached per page load; at most PER_PAGE.
const eventCache = new Map<string, Promise<Record<string, unknown> | null>>();
const guestCache = new Map<string, Promise<GuestRow[]>>();
const coverCache = new Map<string, Promise<string | null>>();

function cachedEvent(id: string) {
  if (!eventCache.has(id)) eventCache.set(id, getEvent(id).catch(() => null));
  return eventCache.get(id)!;
}
function cachedGuests(id: string) {
  if (!guestCache.has(id)) guestCache.set(id, listGuests(id).then((r) => r.guests).catch(() => []));
  return guestCache.get(id)!;
}
export function cachedCover(key: string) {
  if (!coverCache.has(key)) coverCache.set(key, presignDownload(key).then((r) => r.url).catch(() => null));
  return coverCache.get(key)!;
}

/** An event card's look, cover photo and guest names. Starts from a stable fallback colour. */
export function useEventCardData(ev: EventSummary) {
  const [look, setLook] = useState<Look>(() => fallbackLook(ev.id));
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const wantsGuests = ev.invited > 0;
  useEffect(() => {
    let live = true;
    Promise.all([cachedEvent(ev.id), templatesById()]).then(([full, templates]) => {
      if (!live || !full) return;
      const tid = full.templateId as string | null | undefined;
      setLook(resolveLook(ev.id, tid ? templates.get(tid) : undefined, full.themeOverrides as ThemeOverrides | null));
    });
    if (ev.coverImageKey) cachedCover(ev.coverImageKey).then((u) => live && setCoverUrl(u));
    if (wantsGuests) {
      cachedGuests(ev.id).then((gs) => {
        if (!live) return;
        // Who replied yes first, then everyone else: the stack is a "who's coming" glance.
        const order = (g: GuestRow) => (g.rsvpStatus === "attending" ? 0 : g.rsvpStatus === "maybe" ? 1 : 2);
        setNames([...gs].sort((a, b) => order(a) - order(b)).map((g) => g.name));
      });
    }
    return () => {
      live = false;
    };
  }, [ev.id, ev.coverImageKey, wantsGuests]);
  return { look, coverUrl, names };
}

// --- small pieces ------------------------------------------------------------

/** "In 9 days" / "Tomorrow!" / "Tonight!" as a tilted sticker. */
export function CountdownChip({
  ev,
  now,
  className,
}: {
  ev: Pick<EventSummary, "startsAt" | "endsAt" | "timezone">;
  now: number;
  className?: string;
}) {
  const c = countdown(ev, now);
  return (
    <span className={cn(STICKER_CHIP, HUES[COUNTDOWN_HUE[c.tone]].sticker, "-rotate-3", className)}>
      {c.tone === "now" || c.tone === "soon" ? <span aria-hidden>🎉</span> : null}
      {c.text}
    </span>
  );
}

type Tally = Pick<EventSummary, "attending" | "maybe" | "declined" | "pending" | "headcount">;

/** RSVP split as a donut, headcount in the middle. */
export function RsvpDonut({ ev, size = 76 }: { ev: Tally; size?: number }) {
  const parts = [
    { n: ev.attending, cls: HUES[RSVP_HUE.attending].stroke },
    { n: ev.maybe, cls: HUES[RSVP_HUE.maybe].stroke },
    { n: ev.declined, cls: HUES[RSVP_HUE.declined].stroke },
    { n: ev.pending, cls: HUES[RSVP_HUE.pending].stroke },
  ];
  const total = parts.reduce((s, p) => s + p.n, 0);
  let offset = 0;
  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${ev.headcount} going. Replies: ${ev.attending} yes, ${ev.maybe} maybe, ${ev.declined} no, ${ev.pending} awaiting.`}
    >
      <svg viewBox="0 0 42 42" className="size-full -rotate-90">
        <circle cx="21" cy="21" r="15.915" fill="white" className="stroke-zinc-200" strokeWidth="6" />
        {total > 0
          ? parts.map((p, i) => {
              const pct = (p.n / total) * 100;
              const el = pct > 0 ? (
                <circle
                  key={i}
                  cx="21"
                  cy="21"
                  r="15.915"
                  fill="none"
                  className={p.cls}
                  strokeWidth="6"
                  strokeDasharray={`${pct} ${100 - pct}`}
                  strokeDashoffset={-offset}
                />
              ) : null;
              offset += pct;
              return el;
            })
          : null}
        <circle cx="21" cy="21" r="19" fill="none" className="stroke-zinc-900" strokeWidth="1.5" />
        <circle cx="21" cy="21" r="12.8" fill="none" className="stroke-zinc-900" strokeWidth="1.2" />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-lg font-black text-zinc-900 tabular-nums">{ev.headcount}</span>
        <span className="text-[10px] font-semibold text-zinc-700">going</span>
      </span>
    </div>
  );
}

/** Guest initials as overlapping sticker dots, "+N" for the rest. */
export function AvatarStack({ names, max = 4 }: { names: string[]; max?: number }) {
  if (names.length === 0) return null;
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <span className="flex items-center" aria-label={`Guests: ${names.slice(0, 6).join(", ")}${names.length > 6 ? " and more" : ""}`}>
      {shown.map((n, i) => (
        <span
          key={i}
          aria-hidden
          className={cn(
            "-ml-2 flex size-8 items-center justify-center rounded-full border-2 border-zinc-900 text-[11px] font-bold first:ml-0",
            HUES[AVATAR_HUES[i % AVATAR_HUES.length]].pill,
          )}
        >
          {initials(n)}
        </span>
      ))}
      {rest > 0 ? (
        <span aria-hidden className="-ml-2 flex h-8 min-w-8 items-center justify-center rounded-full border-2 border-zinc-900 bg-white px-1.5 text-[11px] font-bold text-zinc-900">
          +{rest}
        </span>
      ) : null}
    </span>
  );
}

/** Big round number bubbles (going / maybe / no / awaiting ...). */
export function StatBubbles({
  items,
}: {
  items: { label: string; value: React.ReactNode; hue: keyof typeof HUES }[];
}) {
  return (
    <ul className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap sm:gap-4">
      {items.map((it, i) => (
        <li key={it.label} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
          <span
            className={cn(
              "flex aspect-square w-full max-w-[76px] items-center justify-center rounded-full border-2 border-zinc-900 text-xl font-black tabular-nums shadow-[3px_3px_0_0_rgb(24_24_27)] sm:w-[76px] sm:text-2xl",
              HUES[it.hue].sticker,
              i % 2 ? "rotate-2" : "-rotate-2",
            )}
          >
            {it.value}
          </span>
          <span className="text-xs font-semibold text-zinc-800">{it.label}</span>
        </li>
      ))}
    </ul>
  );
}

// --- illustrations -------------------------------------------------------------

/** Balloons, a streamer and confetti for the hero. Decorative only. */
export function HeroDecor({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 320 220" className={className}>
      {/* Streamer */}
      <path d="M-10 40 C 40 0, 80 80, 130 40 S 220 0, 260 50 S 330 90, 340 60" fill="none" strokeWidth="7" strokeLinecap="round" className="stroke-amber-300" />
      <path d="M-10 70 C 50 40, 90 110, 150 70 S 240 30, 340 100" fill="none" strokeWidth="5" strokeLinecap="round" strokeDasharray="2 12" className="stroke-white/70" />
      {/* Balloons */}
      <g className="rv-bob">
        <path d="M232 150 q-8 30 6 62" fill="none" strokeWidth="2" className="stroke-white/80" />
        <ellipse cx="232" cy="118" rx="30" ry="36" className="fill-amber-300 stroke-zinc-900" strokeWidth="3" />
        <ellipse cx="222" cy="104" rx="7" ry="11" className="fill-white/60" />
      </g>
      <g className="rv-bob [animation-delay:-1.2s]">
        <path d="M282 128 q8 40 -10 84" fill="none" strokeWidth="2" className="stroke-white/80" />
        <ellipse cx="282" cy="96" rx="26" ry="32" className="fill-sky-300 stroke-zinc-900" strokeWidth="3" />
        <ellipse cx="273" cy="84" rx="6" ry="9" className="fill-white/60" />
      </g>
      <g className="rv-bob [animation-delay:-2.4s]">
        <path d="M180 170 q-6 24 8 46" fill="none" strokeWidth="2" className="stroke-white/80" />
        <ellipse cx="180" cy="142" rx="22" ry="27" className="fill-emerald-300 stroke-zinc-900" strokeWidth="3" />
        <ellipse cx="173" cy="132" rx="5" ry="8" className="fill-white/60" />
      </g>
      {/* Confetti */}
      <rect x="40" y="120" width="14" height="6" rx="3" transform="rotate(30 40 120)" className="fill-amber-300" />
      <circle cx="110" cy="150" r="5" className="fill-sky-300" />
      <path d="M140 110 l8 -14 l8 14 z" className="fill-emerald-300" />
      <circle cx="70" cy="190" r="4" className="fill-white" />
      <rect x="300" y="190" width="12" height="5" rx="2.5" transform="rotate(-25 300 190)" className="fill-white" />
    </svg>
  );
}

/** The "New invitation" tile's picture: a ticket-like invitation with balloons. */
export function InvitationArt({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 100" className={className}>
      <rect x="14" y="30" width="78" height="58" rx="8" transform="rotate(-6 53 59)" className="fill-white stroke-zinc-900" strokeWidth="3" />
      <rect x="24" y="44" width="44" height="7" rx="3.5" transform="rotate(-6 53 59)" className="fill-violet-500" />
      <rect x="24" y="58" width="56" height="5" rx="2.5" transform="rotate(-6 53 59)" className="fill-zinc-300" />
      <rect x="24" y="68" width="34" height="5" rx="2.5" transform="rotate(-6 53 59)" className="fill-zinc-300" />
      <g className="rv-bob">
        <path d="M96 44 q-4 20 2 40" fill="none" strokeWidth="2" className="stroke-zinc-900" />
        <ellipse cx="96" cy="30" rx="13" ry="16" className="fill-rose-400 stroke-zinc-900" strokeWidth="3" />
      </g>
      <g className="rv-bob [animation-delay:-1.5s]">
        <path d="M108 52 q4 18 -4 34" fill="none" strokeWidth="2" className="stroke-zinc-900" />
        <ellipse cx="108" cy="42" rx="10" ry="12" className="fill-amber-300 stroke-zinc-900" strokeWidth="3" />
      </g>
      <circle cx="10" cy="20" r="4" className="fill-amber-400" />
      <path d="M40 10 l6 -10 l6 10 z" className="fill-sky-500" />
    </svg>
  );
}

/** The "New greeting card" tile's picture: a folded card with a heart and sparkles. */
export function GreetingArt({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 100" className={className}>
      <path d="M20 30 L60 22 L60 92 L20 98 Z" className="fill-rose-200 stroke-zinc-900" strokeWidth="3" strokeLinejoin="round" />
      <path d="M60 22 L100 30 L100 98 L60 92 Z" className="fill-white stroke-zinc-900" strokeWidth="3" strokeLinejoin="round" />
      <path d="M80 70 c-12 -8 -14 -18 -8 -22 c4 -3 8 0 8 4 c0 -4 4 -7 8 -4 c6 4 4 14 -8 22 z" className="fill-rose-500 stroke-zinc-900" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M30 14 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 l6 -2 z" className="fill-amber-400 rv-twinkle" />
      <path d="M106 12 l1.5 4.5 l4.5 1.5 l-4.5 1.5 l-1.5 4.5 l-1.5 -4.5 l-4.5 -1.5 l4.5 -1.5 z" className="fill-violet-500 rv-twinkle [animation-delay:-0.8s]" />
      <circle cx="12" cy="60" r="4" className="fill-sky-500" />
    </svg>
  );
}
