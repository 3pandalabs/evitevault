// Which ready-made Hindi words (wording.ts) belong to which occasion, so the
// list under the title only offers words for the occasion the host picked at
// the top. ONE table for invitations and greetings: a new wording slots in by
// adding its id here with the template categories (lib/templateCategories.ts
// keys) it fits; a test checks every wording has a row.
//
// Kept apart from wording.ts on purpose: that file is the big Hindi text and
// is only fetched while Hindi typing is on; this one is tiny.

/** Wording id → the template categories it fits. */
export const WORDING_OCCASIONS: Record<string, readonly string[]> = {
  // Invitations (HINDI_INVITES)
  wedding: ["wedding"],
  roka: ["wedding"],
  haldi: ["wedding"],
  "godh-bharai": ["baby"],
  annaprashan: ["baby"],
  mundan: ["baby", "birthday"],
  birthday: ["birthday"],
  "griha-pravesh": ["housewarming"],
  diwali: ["festival"],
  holi: ["festival"],
  navratri: ["festival"],
  eid: ["festival"],
  rakhi: ["festival"],
  lohri: ["festival"],
  // Greetings only (HINDI_GREETINGS; the festivals, roka, haldi, mundan and
  // annaprashan share the ids above)
  "wedding-wish": ["wedding"],
  "wedding-invite": ["wedding"],
  "birthday-wish": ["birthday"],
  "housewarming-wish": ["housewarming"],
  "housewarming-invite": ["housewarming"],
  garba: ["festival"],
  "newyear-wish": ["newyear"],
};

/** Occasions too broad to narrow: every wording is offered. */
const SHOW_ALL = new Set(["party", "general"]);

/**
 * The wordings to offer for an occasion (a template category key).
 * - No occasion yet, a broad one (Party, Anything else) or a host-made
 *   category we don't know: all of them.
 * - A known occasion: only the wordings tagged with it, which may be none
 *   (Business, Thanksgiving, Christmas: the list hides).
 */
export function wordingsForOccasion<T extends { id: string }>(words: readonly T[], occasion: string | null | undefined): T[] {
  if (!occasion || SHOW_ALL.has(occasion) || !KNOWN.has(occasion)) return [...words];
  return words.filter((w) => WORDING_OCCASIONS[w.id]?.includes(occasion));
}

// Categories with an opinion about wordings: the seeded ones (keep in step
// with CATEGORY_LABELS). Anything else is a host-made category → show all.
const KNOWN = new Set([
  "wedding",
  "baby",
  "birthday",
  "festival",
  "housewarming",
  "party",
  "business",
  "thanksgiving",
  "christmas",
  "newyear",
  "general",
]);

/**
 * The greeting form's free-text Occasion (its dropdown) as a template
 * category, or null when it has none (then every wording is offered).
 */
export function greetingOccasionCategory(occasion: string | null | undefined): string | null {
  switch ((occasion ?? "").trim().toLowerCase()) {
    case "birthday":
      return "birthday";
    case "new year":
      return "newyear";
    case "thanksgiving":
      return "thanksgiving";
    case "christmas":
      return "christmas";
    default:
      return null;
  }
}
