// The event page's tabs. 2026-11-28: eight tabs became five; 2026-12-20
// (simple flow R4): five became three, Replies / Invite / Extras.
// Pure so the old-link mapping is tested: links in emails, bookmarks, Stripe
// return URLs and the design page's back link may still carry an old ?tab=.

export type EventTab = "replies" | "invite" | "extras";

export const EVENT_TABS: EventTab[] = ["replies", "invite", "extras"];

/** Older ?tab= values (both redesigns) and where their content lives now. */
export const LEGACY_TABS: Record<string, EventTab> = {
  // The five-tab page (2026-11-28 to 2026-12-20).
  overview: "replies",
  guests: "replies",
  invitation: "invite",
  settings: "extras",
  // The eight-tab page.
  design: "invite",
  rsvps: "replies",
  plan: "extras",
  after: "extras",
  gifts: "extras",
};

/** The tab a URL names (and the default, Replies, which carries no ?tab=). */
export function eventTabHref(eventId: string, tab: EventTab = "replies", hash = ""): string {
  const q = tab === "replies" ? "" : `?tab=${tab}`;
  return `/dashboard/events/${eventId}${q}${hash}`;
}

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
  if (params?.get("video")) return "invite";
  return "replies";
}
