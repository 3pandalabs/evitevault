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

export type AnimatedBg = { slug: string; name: string };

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
    { slug: "balloon", name: "Balloons" },
    { slug: "bunting-flowe", name: "Bunting & Flowers" },
    { slug: "nursery-sky", name: "Nursery Sky" },
    { slug: "pastel-rainbo", name: "Pastel Rainbow" },
    { slug: "watercolor-an", name: "Watercolour Animals" },
  ],
  birthday: [
    { slug: "balloons-clouds", name: "Balloons & Clouds" },
    { slug: "cake-sprinkles", name: "Cake & Sprinkles" },
    { slug: "candle-sparkle", name: "Candle Sparkle" },
    { slug: "confetti", name: "Confetti" },
    { slug: "streamers-light", name: "Streamers & Lights" },
  ],
  business: [
    { slug: "blue-w", name: "Blue Waves" },
    { slug: "geometric-minim", name: "Geometric Minimal" },
    { slug: "navy-gold-wave", name: "Navy & Gold Wave" },
    { slug: "network-dots", name: "Network Dots" },
    { slug: "skyline-sunrise", name: "Skyline Sunrise" },
  ],
  christmas: [
    { slug: "fireplace-stocking", name: "Fireplace Stockings" },
    { slug: "jingle-bells", name: "Jingle Bells" },
    { slug: "lantern-snow", name: "Lanterns in Snow" },
    { slug: "ornaments-ligh", name: "Ornaments & Lights" },
    { slug: "snow-globe", name: "Snow Globe" },
  ],
  festival: [
    { slug: "diyas", name: "Diyas" },
    { slug: "holi-colors", name: "Holi Colours" },
    { slug: "marigold-garlan", name: "Marigold Garland" },
    { slug: "rangoli-bloom", name: "Rangoli Bloom" },
    { slug: "temple-bells", name: "Temple Bells" },
  ],
  housewarming: [
    { slug: "decorated-door", name: "Decorated Door" },
    { slug: "fireplace", name: "Fireplace" },
    { slug: "garden-path", name: "Garden Path" },
    { slug: "gold-house", name: "Gold House" },
    { slug: "griha-pravesh", name: "Griha Pravesh" },
  ],
  newyear: [
    { slug: "champagne-bubble", name: "Champagne Bubbles" },
    { slug: "confetti-skyline", name: "Confetti Skyline" },
    { slug: "fireworks-bubbles", name: "Fireworks & Bubbles" },
    { slug: "midnight-clock", name: "Midnight Clock" },
    { slug: "sparklers-glitter", name: "Sparklers & Glitter" },
  ],
  party: [
    { slug: "balloons-fairy-lig", name: "Balloons & Fairy Lights" },
    { slug: "bubbles", name: "Bubbles" },
    { slug: "confetti-streamers", name: "Confetti & Streamers" },
    { slug: "disco-neon", name: "Disco Neon" },
    { slug: "spotlights-sangeet", name: "Sangeet Spotlights" },
  ],
  thanksgiving: [
    { slug: "autumn-tree", name: "Autumn Tree" },
    { slug: "harvest-wre", name: "Harvest Wreath" },
    { slug: "leaves-falling", name: "Falling Leaves" },
    { slug: "rustic-table", name: "Rustic Table" },
    { slug: "wheat-candle", name: "Wheat & Candles" },
  ],
  wedding: [
    { slug: "flowers", name: "Flowers" },
    { slug: "garden-dusk", name: "Garden at Dusk" },
    { slug: "gold-arch", name: "Gold Arch" },
    { slug: "mandap-florals", name: "Mandap Florals" },
    { slug: "silk-drapes", name: "Silk Drapes" },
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
