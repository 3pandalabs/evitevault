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

// Example words in the event form's boxes, following the occasion chosen at
// the top (Details step). No occasion (the edit screen, templates loading)
// keeps the long-standing default.
export type OccasionPlaceholders = { title: string; description: string };

const DEFAULT_PLACEHOLDERS: OccasionPlaceholders = {
  title: "Dinner at ours",
  description: "Come hungry, leave happy…",
};

export const OCCASION_PLACEHOLDERS: Record<string, OccasionPlaceholders> = {
  wedding: { title: "Our wedding celebration", description: "Join us as we tie the knot…" },
  baby: { title: "Baby shower for our little one", description: "Help us welcome the little one on the way…" },
  birthday: { title: "A 5th birthday party", description: "Cake, games and lots of fun…" },
  festival: { title: "Diwali at ours", description: "Lights, sweets and good company…" },
  housewarming: { title: "Housewarming at our new place", description: "Come see the new home…" },
  party: { title: "Saturday get-together", description: "Good food, good music, good friends…" },
  business: { title: "Product launch evening", description: "Drinks, a short demo and time to chat…" },
  thanksgiving: { title: "Thanksgiving at ours", description: "Come for the turkey, stay for the pie…" },
  christmas: { title: "Christmas at ours", description: "Carols, cocoa and a cosy evening…" },
  newyear: { title: "New Year's Eve party", description: "Ring in the new year with us…" },
  general: DEFAULT_PLACEHOLDERS,
};

export function occasionPlaceholders(category: string | null | undefined): OccasionPlaceholders {
  return (category && OCCASION_PLACEHOLDERS[category]) || DEFAULT_PLACEHOLDERS;
}

/**
 * The design the Details step starts on:
 * 1. the remembered design, if it still exists (editing, a restored draft);
 * 2. else the first design of the remembered occasion (a draft whose design
 *    was retired; drafts from before the occasion was saved have none);
 * 3. else the first design of the FIRST chip on screen, so the selected chip
 *    is the leftmost one, not whatever the API happened to list first.
 */
export function pickStartTemplate<T extends { id: string; category: string }>(
  templates: readonly T[],
  remembered: { templateId?: string | null; occasion?: string | null },
  market?: string | null,
): string | null {
  if (remembered.templateId && templates.some((t) => t.id === remembered.templateId)) return remembered.templateId;
  const byOccasion = remembered.occasion ? templates.find((t) => t.category === remembered.occasion) : undefined;
  if (byOccasion) return byOccasion.id;
  const first = sortCategoriesFor(templates.map((t) => t.category), market)[0];
  return templates.find((t) => t.category === first)?.id ?? null;
}
