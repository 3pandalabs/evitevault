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
// toolbar below it, say) ever sits inside the glow. Does nothing if the
// category has no uploaded clip — a 404 on the presigned URL just means no
// backdrop.

import { useEffect, useState } from "react";
import { presignDownload } from "@/lib/api/host";
import { animatedBgKey, pickAnimatedBgVariant } from "@/lib/animatedBg";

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

  useEffect(() => {
    let cancelled = false;
    const variant = slug ?? pickAnimatedBgVariant(category, seed);
    presignDownload(animatedBgKey(category, variant))
      .then((d) => {
        if (!cancelled) setUrl(d.url);
      })
      .catch(() => {
        /* no clip for this category yet — no backdrop, not an error */
      });
    return () => {
      cancelled = true;
    };
  }, [category, seed, slug]);

  if (!url) return null;

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <video
        src={url}
        autoPlay
        muted
        loop
        playsInline
        className="h-full w-full object-cover"
      />
      {/* A light wash, not heavy dimming — drawCard's own text panel (see
          render.ts, the transparentBg + text-panel fill) is what actually
          protects legibility now, so this is purely a tone adjustment. */}
      <div className="absolute inset-0 bg-white/15" />
    </div>
  );
}
