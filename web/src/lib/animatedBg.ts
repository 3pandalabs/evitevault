// Mirrors api/src/plugins/r2.ts (animatedBgKey, ANIMATED_BACKGROUNDS,
// ANIMATED_BG_VARIANTS, pickAnimatedBgVariant) — keep the two in step. The
// catalog only changes when someone uploads more clips
// (api/scripts/upload-animated-bg.mjs) and edits both copies.

// "panda-1..5" are the panda invitation clips (2026-12-02): muted 540w
// re-encodes of the same MP4s the panda voiceover maker narrates over
// (templates/panda-video/<category>/ holds the full-size originals). They are
// used ONLY by the panda video maker (/dashboard/panda-video) — deliberately
// not in the background catalog below, so a card's animated backdrop is never
// a panda ("keep panda videos aside").
export const PANDA_BG_SLUGS = ["panda-1", "panda-2", "panda-3", "panda-4", "panda-5"];

export type AnimatedBg = {
  slug: string;
  name: string;
  /** The clip's average colour (from its poster) — the card's artwork and
   *  accents recolour to it so they sit naturally on the video. */
  accent: string;
};

/**
 * A clip accent usable as ink/accent on a light card: the raw poster average
 * can be near-white (a snowy or pastel clip), which would vanish as text, so
 * bright values are pulled down. Dark values pass through — dark ink is fine.
 */
export function clipAccentInk(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  const luma = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
  const scale = luma > 0.72 ? 0.45 : luma > 0.55 ? 0.65 : 1;
  r = Math.round(r * scale);
  g = Math.round(g * scale);
  b = Math.round(b * scale);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/**
 * The clip accent softened toward white — the muted strokes and fills the
 * artwork draws beside its accent, so a recoloured motif reads as one
 * palette instead of one loud colour on the template's old neutrals.
 */
export function clipAccentSoft(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * 0.5 + 127);
  const g = Math.round(((n >> 8) & 255) * 0.5 + 127);
  const b = Math.round((n & 255) * 0.5 + 127);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/**
 * True for a bright clip (pale yellow, pastel, snow) where white text with a
 * shadow washes out: the card then draws dark text with a white glow instead.
 * Judged on the poster's average colour, the same value the accents use.
 */
export function isLightClip(hex: string | null | undefined): boolean {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
  const n = parseInt(hex.slice(1), 16);
  const luma = (((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) / 255;
  return luma > 0.62;
}

/** The clip for a stored choice, or null for an unknown category/slug. */
export function findAnimatedBg(
  choice: { category: string; slug: string } | null | undefined,
): AnimatedBg | null {
  if (!choice) return null;
  return ANIMATED_BACKGROUNDS[choice.category]?.find((c) => c.slug === choice.slug) ?? null;
}

/** A host's background choice: object = that clip, null = no animation.
 *  (undefined, where allowed, means "the design's own behaviour".) */
export type AnimatedBgChoice = { category: string; slug: string } | null;

// Every curated background clip, with the name the picker shows. All plain
// scenic loops, no pandas. Each has a poster thumbnail at
// web/public/animated-bg/<category>/<slug>.jpg (regenerated alongside uploads
// — see api/scripts/upload-animated-bg.mjs). The old per-category panda
// `background` clip is parked in R2, referenced by nothing.
export const ANIMATED_BACKGROUNDS: Record<string, AnimatedBg[]> = {
  baby: [
    { slug: "balloon", name: "Balloons", accent: "#bee3e5" },
    { slug: "bunting-flowe", name: "Bunting & Flowers", accent: "#dbe8d4" },
    { slug: "nursery-sky", name: "Nursery Sky", accent: "#d3bde6" },
    { slug: "pastel-rainbo", name: "Pastel Rainbow", accent: "#f1c9c2" },
    { slug: "watercolor-an", name: "Watercolour Animals", accent: "#e2d9d0" },
  ],
  birthday: [
    { slug: "balloons-clouds", name: "Balloons & Clouds", accent: "#65bae4" },
    { slug: "cake-sprinkles", name: "Cake & Sprinkles", accent: "#f0c9d4" },
    { slug: "candle-sparkle", name: "Candle Sparkle", accent: "#6c2733" },
    { slug: "confetti", name: "Confetti", accent: "#fbefd6" },
    { slug: "streamers-light", name: "Streamers & Lights", accent: "#672f66" },
  ],
  business: [
    { slug: "blue-w", name: "Blue Waves", accent: "#6a7591" },
    { slug: "geometric-minim", name: "Geometric Minimal", accent: "#f3f3f3" },
    { slug: "navy-gold-wave", name: "Navy & Gold Wave", accent: "#2c313c" },
    { slug: "network-dots", name: "Network Dots", accent: "#9dbcd6" },
    { slug: "skyline-sunrise", name: "Skyline Sunrise", accent: "#a06877" },
  ],
  christmas: [
    { slug: "fireplace-stocking", name: "Fireplace Stockings", accent: "#53170d" },
    { slug: "jingle-bells", name: "Jingle Bells", accent: "#512c33" },
    { slug: "lantern-snow", name: "Lanterns in Snow", accent: "#40476b" },
    { slug: "ornaments-ligh", name: "Ornaments & Lights", accent: "#3f3b23" },
    { slug: "snow-globe", name: "Snow Globe", accent: "#8f9db0" },
  ],
  festival: [
    { slug: "diyas", name: "Diyas", accent: "#a4240d" },
    { slug: "holi-colors", name: "Holi Colours", accent: "#e5dcce" },
    { slug: "marigold-garlan", name: "Marigold Garland", accent: "#7e1008" },
    { slug: "rangoli-bloom", name: "Rangoli Bloom", accent: "#dd713c" },
    { slug: "temple-bells", name: "Temple Bells", accent: "#c08d6a" },
  ],
  housewarming: [
    { slug: "decorated-door", name: "Decorated Door", accent: "#7e523c" },
    { slug: "fireplace", name: "Fireplace", accent: "#e4c8ab" },
    { slug: "garden-path", name: "Garden Path", accent: "#868f76" },
    { slug: "gold-house", name: "Gold House", accent: "#bdccb4" },
    { slug: "griha-pravesh", name: "Griha Pravesh", accent: "#7f2d0c" },
  ],
  newyear: [
    { slug: "champagne-bubble", name: "Champagne Bubbles", accent: "#1c1612" },
    { slug: "confetti-skyline", name: "Confetti Skyline", accent: "#1e0a7d" },
    { slug: "fireworks-bubbles", name: "Fireworks & Bubbles", accent: "#1a1a78" },
    { slug: "midnight-clock", name: "Midnight Clock", accent: "#121831" },
    { slug: "sparklers-glitter", name: "Sparklers & Glitter", accent: "#281e5e" },
  ],
  party: [
    { slug: "balloons-fairy-lig", name: "Balloons & Fairy Lights", accent: "#e3d3de" },
    { slug: "bubbles", name: "Bubbles", accent: "#20130b" },
    { slug: "confetti-streamers", name: "Confetti & Streamers", accent: "#efeaed" },
    { slug: "disco-neon", name: "Disco Neon", accent: "#4c1c50" },
    { slug: "spotlights-sangeet", name: "Sangeet Spotlights", accent: "#ab5067" },
  ],
  thanksgiving: [
    { slug: "autumn-tree", name: "Autumn Tree", accent: "#dba28a" },
    { slug: "harvest-wre", name: "Harvest Wreath", accent: "#f0e1d2" },
    { slug: "leaves-falling", name: "Falling Leaves", accent: "#8e3315" },
    { slug: "rustic-table", name: "Rustic Table", accent: "#a2573b" },
    { slug: "wheat-candle", name: "Wheat & Candles", accent: "#b76a34" },
  ],
  wedding: [
    { slug: "flowers", name: "Flowers", accent: "#f6efec" },
    { slug: "garden-dusk", name: "Garden at Dusk", accent: "#7a6557" },
    { slug: "gold-arch", name: "Gold Arch", accent: "#f6d6d2" },
    { slug: "mandap-florals", name: "Mandap Florals", accent: "#963f22" },
    { slug: "silk-drapes", name: "Silk Drapes", accent: "#e5cdb9" },
  ],
};

// The slug pool the hash fallback picks from — derived from the catalog so
// the two can never drift.
export const ANIMATED_BG_VARIANTS: Record<string, string[]> = Object.fromEntries(
  Object.entries(ANIMATED_BACKGROUNDS).map(([cat, clips]) => [cat, clips.map((c) => c.slug)]),
);

// The R2 key for a template category's animated background clip — a shared
// template asset, not any one host's data, so any signed-in host can
// presign-download it (see /storage/presign-download's isAnimatedBgKey check).
export function animatedBgKey(category: string, slug = "background"): string {
  return `templates/animated-bg/${category}/${slug}.mp4`;
}

/** The picker thumbnail for a clip, served from the web app's own assets. */
export function animatedBgPoster(category: string, slug: string): string {
  return `/animated-bg/${category}/${slug}.jpg`;
}

// The seed every caller hashes: the event/greeting's own id PLUS its chosen
// template, so switching between animated designs visibly changes the clip
// (id alone kept every template in a category on the same video). Either part
// may be missing (unsaved greeting, no template row) — callers fall back to
// the category when both are.
export function animatedBgSeed(
  id: string | null | undefined,
  templateId: string | null | undefined,
): string {
  return [id, templateId].filter(Boolean).join(":");
}

// Deterministic per `seed` (see animatedBgSeed) — the dashboard preview and
// the public page must agree on which clip shows when the host has not
// explicitly picked one, and it must not change on a refresh. Same hash as
// the API's copy.
export function pickAnimatedBgVariant(category: string, seed: string): string {
  const variants = ANIMATED_BG_VARIANTS[category];
  if (!variants || variants.length === 0) return "background";
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return variants[hash % variants.length];
}
