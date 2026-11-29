// The event page's tabs (2026-11-28 calm redesign: eight tabs became five).
// Pure so the old-link mapping is tested: links in emails, bookmarks, Stripe
// return URLs and the design page's back link may still carry an old ?tab=.

export type EventTab = "overview" | "invitation" | "guests" | "extras" | "settings";

export const EVENT_TABS: EventTab[] = ["overview", "invitation", "guests", "extras", "settings"];

/** Pre-redesign ?tab= values and where their content lives now. */
export const LEGACY_TABS: Record<string, EventTab> = {
  design: "invitation",
  rsvps: "guests",
  plan: "extras",
  after: "extras",
  gifts: "extras",
};

/**
 * Which tab to open. Stripe sends the host back with ?gifts=… (Connect
 * onboarding) or ?video=… (video checkout), so those land on the tab that
 * holds the card that reads them.
 */
export function resolveEventTab(params: { get(name: string): string | null } | null | undefined): EventTab {
  const t = params?.get("tab");
  if (t) {
    if ((EVENT_TABS as string[]).includes(t)) return t as EventTab;
    if (Object.prototype.hasOwnProperty.call(LEGACY_TABS, t)) return LEGACY_TABS[t];
  }
  if (params?.get("gifts")) return "extras";
  if (params?.get("video")) return "invitation";
  return "overview";
}
