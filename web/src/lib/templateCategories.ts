// How the template picker labels and orders the occasion filters. The keys are
// the `category` values seeded in api/src/db/seed.ts — keep the two in step
// when adding an occasion.
//
// The order is roughly how often an Indian host reaches for each: weddings and
// the events around them first, work events last. A category not listed here
// still appears in the filter row (title-cased, after these), so a host-created
// template with an unknown category is never invisible.
export const CATEGORY_LABELS: Record<string, string> = {
  wedding: "Wedding",
  baby: "Baby shower",
  birthday: "Birthday",
  festival: "Festival & puja",
  housewarming: "Housewarming",
  party: "Party",
  business: "Business",
  thanksgiving: "Thanksgiving",
  christmas: "Christmas",
  newyear: "New Year",
  general: "Anything else",
};

const ORDER = Object.keys(CATEGORY_LABELS);

export function categoryLabel(key: string): string {
  return CATEGORY_LABELS[key] ?? key.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/** Known categories in their curated order, then any others alphabetically. */
export function sortCategories(keys: Iterable<string>): string[] {
  const present = [...new Set(keys)];
  const known = ORDER.filter((k) => present.includes(k));
  const unknown = present.filter((k) => !ORDER.includes(k)).sort();
  return [...known, ...unknown];
}

// India-first ordering (features.market === "IN"). The curated order above is
// already wedding-first; for an Indian account the festivals move up next to
// weddings, and the US-only holidays (Thanksgiving, Christmas) go last, after
// even an unknown host-made category.
const US_ONLY = ["thanksgiving", "christmas"];
const IN_ORDER = ["wedding", "festival", "baby", "birthday", "housewarming", "party", "newyear", "business", "general"];

/**
 * Category keys in the order a host of this market reaches for them. Any
 * market other than "IN" (or none, while /auth/me loads) keeps sortCategories.
 */
export function sortCategoriesFor(keys: Iterable<string>, market?: string | null): string[] {
  if (market !== "IN") return sortCategories(keys);
  const present = [...new Set(keys)];
  const known = IN_ORDER.filter((k) => present.includes(k));
  const unknown = present.filter((k) => !IN_ORDER.includes(k) && !US_ONLY.includes(k)).sort();
  const last = US_ONLY.filter((k) => present.includes(k));
  return [...known, ...unknown, ...last];
}

// The video invite occasions (API lib/videoInvites/policy.ts
// VIDEO_INVITE_OCCASIONS), Indian first for an IN account.
const IN_VIDEO_ORDER = ["diwali", "wedding", "baby-shower", "birthday", "housewarming", "anniversary", "party", "graduation"];
const US_ONLY_VIDEO = ["holiday", "thanksgiving"];

/** Video invite occasions in market order; non-IN keeps the API's order. */
export function sortVideoOccasionsFor<T extends { id: string }>(occasions: T[], market?: string | null): T[] {
  if (market !== "IN") return occasions;
  const rank = (id: string) => {
    const i = IN_VIDEO_ORDER.indexOf(id);
    if (i >= 0) return i;
    return US_ONLY_VIDEO.includes(id) ? 1000 + US_ONLY_VIDEO.indexOf(id) : 500;
  };
  // Stable: equal ranks keep the API's order.
  return occasions
    .map((o, i) => ({ o, i }))
    .sort((a, b) => rank(a.o.id) - rank(b.o.id) || a.i - b.i)
    .map(({ o }) => o);
}
