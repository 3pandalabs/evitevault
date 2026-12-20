import crypto from "node:crypto";

// Animated card MP4 (2026-12-19): a card with an animated background (the
// host's themeOverrides.animatedBg clip) shared as a real video, because a
// still PNG drops the animation and WhatsApp handles GIFs badly.
//
// The browser renders the card at export size with the clip's area left
// TRANSPARENT (render.ts `transparentBg`, the same drawing the live preview
// puts over its <video>) and uploads it as a PNG. The API lays that overlay
// over the clip with ffmpeg. All text is already pixels in the PNG: nothing a
// host typed ever reaches the filter graph.
//
// Everything in this file is pure (tested in policy.test.ts).

/** Bump when the encode settings change, so cached MP4s are made again. */
export const RENDER_VERSION = 1;

/** The longest side of the video. WhatsApp re-encodes anything bigger. */
export const LONGEST_SIDE = 1080;

/** Never longer than this, whatever the clip. */
export const MAX_SECONDS = 15;

/** A clip shorter than this is looped (whole loops) until it reaches it. */
export const MIN_SECONDS = 6;

/** The size we aim to stay under (WhatsApp's comfortable range). */
export const TARGET_BYTES = 5 * 1024 * 1024;

/** The overlay PNG's upload cap (a 1080x1920 RGBA PNG is a few MB at most). */
export const OVERLAY_MAX_BYTES = 8 * 1024 * 1024;

/** The output frame rate. */
export const FPS = 30;

/** The white wash AnimatedBackdrop lays over the video (`bg-white/15`). */
export const WASH_ALPHA = 0.15;

/**
 * The video's size: the overlay's aspect ratio, longest side LONGEST_SIDE,
 * both sides even (yuv420p needs that). Null for nonsense input.
 */
export function outputSize(
  width: number,
  height: number,
  longest = LONGEST_SIDE,
): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  if (width >= height) return { width: even(longest), height: even((longest * height) / width) };
  return { width: even((longest * width) / height), height: even(longest) };
}

/**
 * How long the video runs: one clean loop of the clip, or whole loops of a
 * short clip until MIN_SECONDS, never over MAX_SECONDS. `loops` is how many
 * times the clip plays (ffmpeg `-stream_loop loops-1`).
 */
export function loopPlan(clipSeconds: number): { loops: number; seconds: number } {
  if (!Number.isFinite(clipSeconds) || clipSeconds <= 0) return { loops: 1, seconds: 8 };
  if (clipSeconds >= MAX_SECONDS) return { loops: 1, seconds: MAX_SECONDS };
  const loops = Math.max(1, Math.ceil(MIN_SECONDS / clipSeconds));
  return { loops, seconds: Math.min(MAX_SECONDS, round2(loops * clipSeconds)) };
}

/**
 * The video bitrate cap (kbit/s) that keeps `seconds` of video under
 * TARGET_BYTES with ~10% headroom for the container and the silent audio.
 */
export function maxrateKbps(seconds: number): number {
  const s = Math.max(1, seconds);
  const kbps = Math.floor((TARGET_BYTES * 8 * 0.9) / s / 1000);
  return Math.max(800, Math.min(5000, kbps));
}

/**
 * The ffmpeg arguments. Inputs are `clip.mp4` and `overlay.png` in the job's
 * temp directory (ffmpeg runs with it as cwd); output `out.mp4`. Every value
 * here is a number we computed: no host text, no file name from a request.
 *
 * H.264 High@4.0 yuv420p + a silent mono AAC track (some share targets treat
 * a video with no audio track as a GIF), faststart so it plays while it
 * downloads.
 */
export function mp4Args({
  width,
  height,
  loops,
  seconds,
}: {
  width: number;
  height: number;
  loops: number;
  seconds: number;
}): string[] {
  const w = Math.round(width);
  const h = Math.round(height);
  const rate = maxrateKbps(seconds);
  const graph = [
    // The clip covers the card exactly like the preview's object-cover <video>.
    `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=${FPS},` +
      `drawbox=x=0:y=0:w=iw:h=ih:color=white@${WASH_ALPHA}:t=fill[bg]`,
    `[1:v]scale=${w}:${h}:flags=lanczos,format=rgba[ov]`,
    "[bg][ov]overlay=0:0:format=auto,format=yuv420p[v]",
  ].join(";");

  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    ...(loops > 1 ? ["-stream_loop", String(Math.floor(loops) - 1)] : []),
    "-i",
    "clip.mp4",
    "-loop",
    "1",
    "-i",
    "overlay.png",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=channel_layout=mono:sample_rate=44100",
    "-filter_complex",
    graph,
    "-map",
    "[v]",
    "-map",
    "2:a",
    "-t",
    seconds.toFixed(2),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-profile:v",
    "high",
    "-level:v",
    "4.0",
    "-crf",
    "23",
    "-maxrate",
    `${rate}k`,
    "-bufsize",
    `${rate * 2}k`,
    "-g",
    String(FPS * 2),
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "32k",
    "-ac",
    "1",
    "-movflags",
    "+faststart",
    "out.mp4",
  ];
}

/**
 * The cache key: same clip + same overlay bytes (+ same render settings) =
 * same MP4, so an unchanged card is never rendered twice.
 */
export function cacheKey(clipKey: string, overlay: Buffer | Uint8Array): string {
  const overlayHash = crypto.createHash("sha256").update(overlay).digest("hex");
  return crypto
    .createHash("sha256")
    .update(`v${RENDER_VERSION}\n${clipKey}\n${overlayHash}`)
    .digest("hex")
    .slice(0, 32);
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Width and height from a PNG's IHDR, or null when it is not a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  // Bytes 12-15 are the chunk type, which must be IHDR.
  if (String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== "IHDR") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (!width || !height) return null;
  return { width, height };
}

/** Overlay sizes we accept: a card export, not a poster or a 1px trick. */
export function overlaySizeOk(size: { width: number; height: number } | null): boolean {
  if (!size) return false;
  const { width, height } = size;
  if (width < 200 || height < 200 || width > 4400 || height > 4400) return false;
  const aspect = width / height;
  return aspect >= 0.4 && aspect <= 2.5;
}

// --- keys --------------------------------------------------------------------
//
// Everything lives under the owning resource's prefix, so the existing
// ownership checks and prefix deletes cover it:
//   events/<eventId>/animated/...       (deleted with the event and the account)
//   greetings/<greetingId>/animated/... (deleted with the greeting and the account)
//   quick-cards/<hostId>/animated/...   (Quick share has no saved greeting;
//                                        deleted with the account)
// Inside it: overlay-<uuid>.png (input, deleted after the render),
// <cacheKey>.mp4 and, for events, latest.json (the newest render).

export type AnimatedScope = "event" | "greeting" | "quick";

export function animatedPrefix(scope: AnimatedScope, id: string): string {
  const base = scope === "event" ? "events" : scope === "greeting" ? "greetings" : "quick-cards";
  return `${base}/${id}/animated/`;
}

export function overlayKeyFor(prefix: string, uuid: string): string {
  return `${prefix}overlay-${uuid}.png`;
}

export function mp4KeyFor(prefix: string, hash: string): string {
  return `${prefix}${hash}.mp4`;
}

export function latestKeyFor(prefix: string): string {
  return `${prefix}latest.json`;
}

export function isOverlayKey(prefix: string, key: string): boolean {
  return key.startsWith(prefix) && /^overlay-[0-9a-f-]{36}\.png$/.test(key.slice(prefix.length));
}

export function isMp4Key(prefix: string, key: string): boolean {
  return key.startsWith(prefix) && /^[0-9a-f]{32}\.mp4$/.test(key.slice(prefix.length));
}

/** The clip choice from themeOverrides, or null. Catalog check is the caller's. */
export function clipChoiceOf(overrides: unknown): { category: string; slug: string } | null {
  const o = overrides as { animatedBg?: { category?: unknown; slug?: unknown } | null; ownCard?: unknown } | null;
  // An uploaded own card replaces the designed card: no video behind it.
  if (o?.ownCard) return null;
  const c = o?.animatedBg;
  if (!c || typeof c.category !== "string" || typeof c.slug !== "string") return null;
  return { category: c.category, slug: c.slug };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
