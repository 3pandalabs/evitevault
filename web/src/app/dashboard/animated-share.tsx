"use client";

import { useEffect, useState } from "react";
import { fetchVideoFile, getAnimatedCard } from "@/lib/api/host";
import { MAX_POLL_ATTEMPTS, pollDelayMs, videoFileName, type AnimatedStatus } from "@/lib/animatedCard";

// The event's animated card MP4 (lib/animatedCard.ts), fetched ahead of the
// tap like the still card is: share sheets refuse a call whose tap expired
// while a download ran. The designer starts the render when the host saves,
// so this usually finds it ready; otherwise it polls ("Preparing your
// animated invite…"). A just-saved card can briefly read "stale"/"none"
// before the save's render request lands, so those are retried a few times
// before giving up to the still picture.

export type AnimatedVideoState =
  | { phase: "preparing" }
  | { phase: "ready"; file: File }
  | { phase: "unavailable" };

const STALE_RETRIES = 6;

export function useEventAnimatedVideo(eventId: string | null, name: string, refreshKey?: string | null): AnimatedVideoState {
  const [state, setState] = useState<{ for: string; value: AnimatedVideoState } | null>(null);
  const token = `${eventId}|${refreshKey ?? ""}`;

  useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    const target = { kind: "event" as const, id: eventId };
    const set = (value: AnimatedVideoState) => {
      if (!cancelled) setState({ for: token, value });
    };

    (async () => {
      let waiting = 0;
      let s: AnimatedStatus = await getAnimatedCard(target);
      for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS && !cancelled; attempt++) {
        if (s.status === "ready") {
          set({ phase: "ready", file: await fetchVideoFile(s.url, videoFileName(name)) });
          return;
        }
        if (s.status === "failed") break;
        if (s.status === "stale" || s.status === "none") {
          if (++waiting > STALE_RETRIES) break;
        }
        await new Promise((r) => setTimeout(r, pollDelayMs(attempt)));
        if (cancelled) return;
        s = await getAnimatedCard(target);
      }
      set({ phase: "unavailable" });
    })().catch(() => set({ phase: "unavailable" }));

    return () => {
      cancelled = true;
    };
  }, [eventId, name, token]);

  if (!eventId) return { phase: "unavailable" };
  return state?.for === token ? state.value : { phase: "preparing" };
}

/** Saves a Blob/File through a temporary link. */
export function downloadBlob(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(href);
}
