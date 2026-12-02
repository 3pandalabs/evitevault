// Mirrors api/src/plugins/r2.ts (animatedBgKey, ANIMATED_BG_VARIANTS,
// pickAnimatedBgVariant) — keep the two in step. The variant list only
// changes when someone uploads more clips and edits both copies.

export const ANIMATED_BG_VARIANTS: Record<string, string[]> = {
  baby: ["background", "bunting-flowe", "nursery-sky", "pastel-rainbo", "watercolor-an"],
  birthday: ["background", "balloons-clouds", "cake-sprinkles", "candle-sparkle", "streamers-light"],
  business: ["background", "geometric-minim", "navy-gold-wave", "network-dots", "skyline-sunrise"],
  christmas: ["background", "fireplace-stoc", "lantern-snow", "ornaments-ligh", "snow-globe"],
  festival: ["background", "holi-colors", "marigold-garlan", "rangoli-bloom", "temple-bells"],
  housewarming: ["background", "fireplace-b", "garden-path", "gold-house", "griha-prave"],
  newyear: ["background", "champagne-bubble", "confetti-skyline", "midnight-clock", "sparklers-glitte"],
  party: ["background", "balloons-fairy-lig", "confetti-streamers", "disco-neon", "spotlights-sangeet"],
  thanksgiving: ["background", "autumn-tree", "harvest-wre", "rustic-tabl", "wheat-candl"],
  wedding: ["background", "garden-dusk", "gold-arch", "mandap-florals", "silk-drapes"],
};

// The R2 key for a template category's animated background clip — a shared
// template asset, not any one host's data, so any signed-in host can
// presign-download it (see /storage/presign-download's isAnimatedBgKey check).
export function animatedBgKey(category: string, slug = "background"): string {
  return `templates/animated-bg/${category}/${slug}.mp4`;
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
// the public page must agree on which of the five clips shows, and it must
// not change on a refresh. Same hash as the API's copy.
export function pickAnimatedBgVariant(category: string, seed: string): string {
  const variants = ANIMATED_BG_VARIANTS[category];
  if (!variants || variants.length === 0) return "background";
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return variants[hash % variants.length];
}
