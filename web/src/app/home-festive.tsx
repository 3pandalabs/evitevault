"use client";
/* eslint-disable @next/next/no-img-element -- images are unoptimized on this
   deploy (next.config images.unoptimized), so next/image adds nothing here. */

import { ArrowRight, Video } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { festiveSet, homeSeason, type HomeSeason } from "@/lib/homeSeason";

// The festive band + "Festival greetings" row on the marketing home.
//
// The home page is prerendered, so `initial` is the season at BUILD time. The
// browser re-reads its own date on hydration (useSyncExternalStore: server
// snapshot = initial, client snapshot = today) and swaps sets if they differ —
// so the winter set turns itself off on Jan 8 without a deploy. Both sets
// share one layout, so a swap never shifts the page.

const noop = () => () => {};

function useSeason(initial: HomeSeason): HomeSeason {
  return useSyncExternalStore(
    noop,
    () => homeSeason(new Date()),
    () => initial,
  );
}

const REDUCE = "(prefers-reduced-motion: reduce)";
function subscribeReduce(cb: () => void) {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
/** Server render assumes reduced motion: the still poster, never a video. */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduce,
    () => window.matchMedia(REDUCE).matches,
    () => true,
  );
}

/**
 * Muted looping clip that only downloads and plays while on screen
 * (preload="none"; play() on intersect, pause off-screen). Reduced motion =
 * the poster still, no video element at all.
 */
function LazyClip({ src, poster, alt }: { src: string; poster: string; alt: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = ref.current;
    if (!v || reduce) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) v.play().catch(() => {});
        else v.pause();
      },
      { rootMargin: "100px" },
    );
    io.observe(v);
    return () => io.disconnect();
  }, [reduce, src]);

  const cls = "absolute inset-0 h-full w-full object-cover";
  const pos = { objectPosition: "50% 85%" };
  if (reduce) {
    return <img src={poster} alt={alt} loading="lazy" decoding="async" className={cls} style={pos} />;
  }
  return (
    <video
      key={src}
      ref={ref}
      className={cls}
      style={pos}
      poster={poster}
      muted
      loop
      playsInline
      preload="none"
      aria-label={alt}
    >
      <source src={src} type="video/mp4" />
    </video>
  );
}

export function FestiveBand({ initial }: { initial: HomeSeason }) {
  const season = useSeason(initial);
  const set = festiveSet(season);
  const winter = season === "winter";

  return (
    <section
      aria-labelledby="festive-title"
      className="mx-auto w-full max-w-6xl px-6 pt-20 pb-4"
      data-season={season}
    >
      <div
        className={`relative overflow-hidden rounded-[2.5rem] bg-gradient-to-br p-7 ring-1 ring-black/5 sm:p-10 ${
          winter ? "from-rose-100 via-amber-50 to-emerald-100" : "from-violet-100 via-rose-50 to-amber-100"
        }`}
      >
        {winter && <Snow />}
        <div className="relative grid items-center gap-10 md:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="text-xs font-semibold tracking-[.2em] text-emerald-700 uppercase">{set.kicker}</p>
            <h2
              id="festive-title"
              className="mt-3 text-4xl font-semibold tracking-tight text-zinc-900 sm:text-5xl"
            >
              {set.title} <span className="rv-display rv-shimmer italic">{set.accent}</span>
            </h2>
            <p className="mt-5 max-w-xl text-lg leading-8 text-zinc-700">{set.body}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href={set.cta.href}
                className="rv-btn-shine inline-flex min-h-11 items-center gap-2 rounded-full bg-zinc-900 px-6 py-3 text-base font-medium text-white shadow-[0_12px_30px_-12px_rgba(24,24,27,.6)] transition-transform hover:-translate-y-0.5"
              >
                {set.cta.label} <ArrowRight className="size-4" />
              </Link>
              <Link
                href={set.secondary.href}
                className="inline-flex min-h-11 items-center rounded-full border border-zinc-300 bg-white/80 px-5 py-3 text-base font-medium text-zinc-900 transition-colors hover:bg-white"
              >
                {set.secondary.label}
              </Link>
            </div>
          </div>

          <div className="relative mx-auto aspect-[4/5] w-full max-w-[18rem] overflow-hidden rounded-[2rem] border-[6px] border-white bg-amber-900 shadow-[0_30px_60px_-30px_rgba(24,24,27,.6)] md:max-w-xs">
            <LazyClip {...set.video} />
            <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white">
              <Video className="size-3" aria-hidden /> Video greeting
            </span>
          </div>
        </div>

        {/* ---------- Festival greetings row ---------- */}
        <h3 className="relative mt-12 text-sm font-semibold tracking-wide text-zinc-800">
          Festival greetings
        </h3>
        <ul className="relative mt-4 -mx-7 flex snap-x gap-4 overflow-x-auto px-7 pb-2 [scrollbar-width:none] sm:-mx-10 sm:px-10 lg:mx-0 lg:grid lg:grid-cols-[repeat(var(--n),minmax(0,1fr))] lg:overflow-visible lg:px-0"
          style={{ "--n": set.cards.length } as React.CSSProperties}
        >
          {set.cards.map((c) => (
            <li key={c.label} className="w-36 shrink-0 snap-start lg:w-auto lg:min-w-0">
              <Link
                href={c.href}
                className="group relative block aspect-[3/4] overflow-hidden rounded-2xl shadow-md ring-1 ring-black/5 transition-transform hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
              >
                {c.img ? (
                  <img
                    src={c.img}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
                    style={c.pos ? { objectPosition: c.pos } : undefined}
                  />
                ) : (
                  <span
                    aria-hidden
                    className={`grid h-full w-full place-items-center bg-gradient-to-br text-5xl ${c.tone}`}
                  >
                    {c.emoji}
                  </span>
                )}
                {c.allYear && (
                  <span className="absolute top-2 right-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-zinc-800">
                    All year
                  </span>
                )}
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent p-3 pt-10 text-white">
                  <span className="block text-sm font-semibold leading-tight">
                    <span aria-hidden>{c.emoji} </span>
                    {c.label}
                  </span>
                  <span className="block text-[11px] text-white/85">{c.note}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// Deterministic snow dots (no Math.random: server and client must match).
// Static unless motion is allowed (home.css `.rv-snow`).
const FLAKES = Array.from({ length: 22 }, (_, i) => ({
  left: `${(i * 41) % 100}%`,
  top: `${(i * 23) % 100}%`,
  size: 4 + (i % 3) * 2,
  delay: `${-((i * 1.7) % 10)}s`,
  dur: `${9 + (i % 5)}s`,
}));

function Snow() {
  return (
    <div aria-hidden className="rv-snow pointer-events-none absolute inset-0">
      {FLAKES.map((f, i) => (
        <i
          key={i}
          style={{
            left: f.left,
            top: f.top,
            width: f.size,
            height: f.size,
            animationDelay: f.delay,
            animationDuration: f.dur,
          }}
        />
      ))}
    </div>
  );
}
