// Copy for the in-app "make a new invite" nudge (dashboard NudgeBanner). The
// API decides WHEN (api/src/lib/referrals/policy.ts nudgeDue); this is only
// the words. Hindi when the site's Hindi switch is on (lib/hindi/load.ts).
// Rules (tested): never "one tap", never cash gifts or gift cards.

export type NudgeCopy = { text: string; cta: string; dismiss: string };

export const NUDGE_COPY: Record<"en" | "hi", NudgeCopy> = {
  en: {
    text: "Planning your next party? Make a new invite. Guests don't need any app.",
    cta: "New invite",
    dismiss: "Not now",
  },
  hi: {
    text: "अगली पार्टी की तैयारी है? नया निमंत्रण बनाएं। मेहमानों को कोई ऐप नहीं चाहिए।",
    cta: "नया निमंत्रण",
    dismiss: "अभी नहीं",
  },
};

export function nudgeCopy(hindi: boolean): NudgeCopy {
  return NUDGE_COPY[hindi ? "hi" : "en"];
}
