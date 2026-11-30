"use client";

// A looping video glow behind a card preview, for templates curated
// "animated" (api/src/db/seed.ts TEMPLATES[].animated) — one clip per
// occasion category, shared by the dashboard preview here and the public
// invitation page (web/src/app/e/[slug]/page.tsx, fed by the API instead).
//
// The caller wraps its preview in a `relative` container; this fills it
// behind everything (negative z-index) and does nothing if the category has
// no uploaded clip — a 404 on the presigned URL just means no backdrop.

import { useEffect, useState } from "react";
import { animatedBgKey, presignDownload } from "@/lib/api/host";

export function AnimatedBackdrop({ category }: { category: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    presignDownload(animatedBgKey(category))
      .then((d) => {
        if (!cancelled) setUrl(d.url);
      })
      .catch(() => {
        /* no clip for this category yet — no backdrop, not an error */
      });
    return () => {
      cancelled = true;
    };
  }, [category]);

  if (!url) return null;

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute -inset-5 -z-10 overflow-hidden rounded-[2rem]"
    >
      <video
        src={url}
        autoPlay
        muted
        loop
        playsInline
        className="h-full w-full object-cover opacity-70"
      />
      <div className="absolute inset-0 bg-white/35" />
    </div>
  );
}
