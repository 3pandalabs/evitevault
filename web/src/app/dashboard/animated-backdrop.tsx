"use client";

// A looping video backdrop for a card preview, for templates curated
// "animated" (api/src/db/seed.ts TEMPLATES[].animated) — one clip per
// occasion category, shared by the dashboard preview here and the public
// invitation page (web/src/app/e/[slug]/page.tsx, fed by the API instead).
//
// The caller renders this as the FIRST child inside the card's own
// `relative overflow-hidden rounded-*` wrapper (not a wider ambient
// container around the whole component) — the card's own corners and
// clipping then shape the backdrop too, and nothing outside the card (a
// toolbar below it, say) ever sits inside the glow. Shows the clip's still
// until the video loads, and instead of it when it can't (signed out).

import { useEffect, useState } from "react";
import { presignDownload } from "@/lib/api/host";
import { animatedBgKey, animatedBgPoster, pickAnimatedBgVariant } from "@/lib/animatedBg";

export function AnimatedBackdrop({
  category,
  seed,
  slug,
}: {
  category: string;
  /** The event/greeting's own id + template id (animatedBgSeed) — picks one
   *  of the clips deterministically, so it matches the public page, changes
   *  when the design does, and doesn't change on a refresh. */
  seed: string;
  /** An explicitly chosen clip (the Animated background picker). When set,
   *  the deterministic pick is skipped and this exact clip plays. */
  slug?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const variant = slug ?? pickAnimatedBgVariant(category, seed);

  useEffect(() => {
    let cancelled = false;
    presignDownload(animatedBgKey(category, variant))
      .then((d) => {
        if (!cancelled) setUrl(d.url);
      })
      .catch(() => {
        /* signed out (/try pages), or no clip: the still picture stays */
      });
    return () => {
      cancelled = true;
    };
  }, [category, variant]);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      {/* The clip's still, under the video: signed out the clip can't be
          fetched, and the card's light text needs something behind it. */}
      <div
        className="absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: `url("${animatedBgPoster(category, variant)}")` }}
      />
      {url ? (
        <video src={url} autoPlay muted loop playsInline className="relative h-full w-full object-cover" />
      ) : null}
      {/* A light wash, not heavy dimming — drawCard's own text panel (see
          render.ts, the transparentBg + text-panel fill) is what actually
          protects legibility now, so this is purely a tone adjustment. */}
      <div className="absolute inset-0 bg-white/15" />
    </div>
  );
}
