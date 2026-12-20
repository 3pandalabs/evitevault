// The event page's Replies tab (simple flow R4): the big counts, the one guest
// list with filter chips and search, and who a WhatsApp nudge would reach.
// Pure, tested in eventReplies.test.ts.

export type ReplyStatus = "pending" | "attending" | "declined" | "maybe" | "waitlisted";

export type ReplyGuest = {
  name: string;
  email: string | null;
  phone: string | null;
  rsvpStatus: ReplyStatus;
  plusOnes: number;
};

export type ReplyCounts = {
  coming: number;
  maybe: number;
  cant: number;
  noReply: number;
  waitlisted: number;
  /** Coming guests plus the people they bring. */
  headcount: number;
  total: number;
};

/** Counted from the guest rows, so the chips and the numbers always agree. */
export function replyCounts(guests: ReplyGuest[]): ReplyCounts {
  const c: ReplyCounts = { coming: 0, maybe: 0, cant: 0, noReply: 0, waitlisted: 0, headcount: 0, total: guests.length };
  for (const g of guests) {
    if (g.rsvpStatus === "attending") {
      c.coming += 1;
      c.headcount += 1 + Math.max(0, g.plusOnes || 0);
    } else if (g.rsvpStatus === "maybe") c.maybe += 1;
    else if (g.rsvpStatus === "declined") c.cant += 1;
    else if (g.rsvpStatus === "waitlisted") c.waitlisted += 1;
    else c.noReply += 1;
  }
  return c;
}

export type ReplyFilter = "all" | ReplyStatus;

/** Lower-case, accents off, so "jose" finds "José". */
function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * The list under the chips: one answer (or all), then a search over name,
 * email and phone. Phone matches on digits, so "98765" finds "+91 98765 43210".
 */
export function filterReplies<G extends ReplyGuest>(guests: G[], filter: ReplyFilter, query: string): G[] {
  const q = fold(query.trim());
  const digits = query.replace(/\D/g, "");
  return guests.filter((g) => {
    if (filter !== "all" && g.rsvpStatus !== filter) return false;
    if (!q) return true;
    if (fold(g.name).includes(q)) return true;
    if (g.email && fold(g.email).includes(q)) return true;
    if (digits.length >= 3 && g.phone && g.phone.replace(/\D/g, "").includes(digits)) return true;
    return false;
  });
}

/** Everyone who hasn't answered: the "Nudge on WhatsApp" list. Waitlisted guests did answer. */
export function nudgeTargets<G extends ReplyGuest>(guests: G[]): G[] {
  return guests.filter((g) => g.rsvpStatus === "pending");
}

/** The short nudge sent from the host's own WhatsApp, with the guest's own link. */
export function buildNudgeMessage({ title, url, guestName }: { title: string; url: string; guestName?: string | null }): string {
  const hi = guestName?.trim() ? `Hi ${guestName.trim()}! ` : "Hi! ";
  return `${hi}Just checking you saw the invite to ${title}. Can you let me know if you can make it?\n\nRSVP here:\n${url}`;
}

/**
 * The list's order: the latest replies first (what the old Overview's "Latest
 * replies" showed), then everyone still to answer in list order.
 */
export function sortForReplies<G extends { respondedAt: string | null }>(guests: G[]): G[] {
  return guests
    .map((g, i) => ({ g, i, t: g.respondedAt ? new Date(g.respondedAt).getTime() : NaN }))
    .sort((a, b) => {
      const aa = Number.isNaN(a.t);
      const bb = Number.isNaN(b.t);
      if (aa !== bb) return aa ? 1 : -1;
      if (!aa && a.t !== b.t) return b.t - a.t;
      return a.i - b.i;
    })
    .map((x) => x.g);
}
