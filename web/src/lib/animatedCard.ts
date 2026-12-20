// Animated cards share as an MP4 (2026-12-19).
//
// A card with an animated background (themeOverrides.animatedBg) is a video
// behind a drawn card. A still PNG drops the video and WhatsApp handles GIFs
// badly, so every digital share of such a card sends an MP4 the API makes:
// the browser draws the card with the clip's area transparent
// (renderCardOverlay in card/render.ts, the same drawing as the live
// preview), uploads it, and the API lays it over the clip with ffmpeg. See
// api/src/lib/animatedCard. Email can't carry video: it keeps the still card
// plus the link (the guest page and /g/ page play the animation).
//
// The pure parts (paths, polling) are here and tested; the browser glue is
// in lib/api/host.ts (requests) and the share components.

export type AnimatedTarget =
  | { kind: "event"; id: string }
  | { kind: "greeting"; id: string }
  | { kind: "quick" };

export type AnimatedStatus =
  | { status: "ready"; key: string; url: string }
  | { status: "rendering"; key: string }
  | { status: "failed"; key: string; error?: string }
  | { status: "none"; key?: string }
  | { status: "stale"; key?: string };

/** The API path for a target's animated-card routes. */
export function animatedCardPath(target: AnimatedTarget): string {
  if (target.kind === "event") return `/events/${target.id}/animated-card`;
  if (target.kind === "greeting") return `/greetings/${target.id}/animated-card`;
  return "/quick/animated-card";
}

/** Poll every 2 s for the first 20 s, then every 4 s. */
export function pollDelayMs(attempt: number): number {
  return attempt < 10 ? 2000 : 4000;
}

/** Give up after ~2 minutes (the server queues one render at a time). */
export const MAX_POLL_ATTEMPTS = 35;

/** The file name an animated card is shared/downloaded as. */
export function videoFileName(base: string): string {
  const clean =
    base
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "invitation";
  return `${clean}.mp4`;
}

/** Whether an animated choice is real (both parts present). */
export function isAnimatedChoice(c: { category?: string; slug?: string } | null | undefined): c is { category: string; slug: string } {
  return Boolean(c && c.category && c.slug);
}
