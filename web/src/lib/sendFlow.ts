// The Guests and Send steps of the new-invite flow (simple flow R3,
// infra/plans/simple-flow.md). Pure, tested in sendFlow.test.ts.
//
// No separate Publish: the host's FIRST send action of any kind (WhatsApp,
// copy link, email, text, QR, a guest's own WhatsApp link) makes the event
// live, then shares or sends. Guests saved before that are never contacted;
// email goes out only when the host presses "Email N guests".

export type SendGuest = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  invitedAt: string | null;
  inviteToken: string;
};

/** Guests "Email N guests" would reach: an address, and never invited. */
export function emailableGuests<G extends Pick<SendGuest, "email" | "invitedAt">>(guests: G[]): G[] {
  return guests.filter((g) => Boolean(g.email) && !g.invitedAt);
}

/** Guests with a phone, for their own WhatsApp link. */
export function phoneGuests<G extends Pick<SendGuest, "phone">>(guests: G[]): G[] {
  return guests.filter((g) => Boolean(g.phone && g.phone.replace(/\D/g, "").length >= 7));
}

/** A guest's personal link (their invite_token): their reply arrives as them. */
export function guestInviteUrl(eventUrl: string, inviteToken: string): string {
  return `${eventUrl}?t=${encodeURIComponent(inviteToken)}`;
}

/**
 * Does a send action need the event published first? Every one does while it
 * is a draft. Preview is not a send action (it has its own draft-safe link).
 */
export function needsPublish(status: string): boolean {
  return status !== "published";
}

/** The one-time note after the first send made the event live. */
export const LIVE_NOTE = "Your invite is live. Anyone with the link can RSVP.";

export type EmailSendResult = {
  recipients: number;
  delivered: number;
  failed: number;
  emailConfigured: boolean;
  testNotSent?: number;
  quotaExhausted?: boolean;
};

/** What the host reads after "Email N guests" (the event page's wording). */
export function emailResultMessage(r: EmailSendResult): string {
  if (!r.emailConfigured) return "Email isn't set up yet, so nothing was sent. Share the link on WhatsApp or by text instead.";
  if (r.recipients === 0) return "Everyone with an email already has the invite.";
  const parts = [`Sent ${r.delivered}.`];
  const test = r.testNotSent ?? 0;
  const left = Math.max(0, r.failed);
  if (left > 0) {
    parts.push(
      r.quotaExhausted
        ? `${left} will go out later today.`
        : `${left} didn't go out. Check those addresses or share their link.`,
    );
  }
  if (test > 0) parts.push(`Test mode: ${test} not sent.`);
  return parts.join(" ");
}

/** The guest count line on the Send step. */
export function guestCountLine(total: number): string {
  if (total === 0) return "No guest list: share one link in a group chat";
  return `${total} guest${total === 1 ? "" : "s"} on your list`;
}

/** The Guests step's note about who gets contacted, and when. */
export function guestsStepNote(published: boolean): string {
  return published
    ? "Your invite is live. New guests get the invite when you press Send."
    : "Nobody is contacted yet. Guests get the invite only when you press Send.";
}

/** How long a share tap waits for the publish before opening the share sheet. */
export const PUBLISH_WAIT_MS = 3000;

/**
 * Waits for the Send step's publish before a share opens, so a guest who taps
 * the link at once never meets a 404 (the R3 race). Bounded: a slow publish
 * still lets the share go after `ms` (it lands moments later, and the tap's
 * user activation, ~5 s in Chrome and Safari, must not run out). Resolves
 * false only when the publish itself said no; then the caller shares nothing
 * (the page already shows why).
 */
export async function liveBeforeShare(
  before: (() => void | Promise<unknown>) | undefined,
  ms: number = PUBLISH_WAIT_MS,
): Promise<boolean> {
  const p = before?.();
  if (!p || typeof (p as Promise<unknown>).then !== "function") return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), ms);
  });
  try {
    const r = await Promise.race([(p as Promise<unknown>).then((v) => v, () => false), timeout]);
    return r !== false;
  } finally {
    clearTimeout(timer);
  }
}
