// When may RsvpVault write to an event's guests? (simple flow R3)
//
// Hosts can now build a guest list on a DRAFT event (the Guests step comes
// before Send). Those guests are saved and never contacted: every guest send
// path (invitations, the pending-invitations job, reminders, announcements,
// the photo album) checks `mayContactGuests` first, and public routes still
// require a published event, so a draft guest's link 404s anyway.
//
// The pending-invitations job has a second rule. It finishes sends the HOST
// started (the daily allowance ran out part-way), it never starts one. A guest
// is "queued" (guests.invite_queued_at, migration 0033) only when a host send
// included them; a guest added on a draft, or added to a live event from the
// Guests step without sending, is not queued, so going live by sharing on
// WhatsApp does not quietly email the whole list an hour later. The host
// presses "Email N guests" for that.

export type ContactEvent = { status: string };

export type OwedGuest = {
  email: string | null;
  invitedAt: Date | null;
  inviteQueuedAt: Date | null;
};

/** Only a live (published) event may contact its guests. Drafts never do. */
export function mayContactGuests(event: ContactEvent): boolean {
  return event.status === "published";
}

/**
 * Mirrors the pending-invitations job's SQL filter (jobs/pendingInvitations.ts):
 * a published, future event, and a guest with an address who was queued by a
 * host send and has not been reached yet.
 */
export function owedByPendingJob(
  event: ContactEvent & { startsAt: Date | null },
  guest: OwedGuest,
  now: Date = new Date(),
): boolean {
  if (!mayContactGuests(event)) return false;
  if (!event.startsAt || event.startsAt.getTime() <= now.getTime()) return false;
  return Boolean(guest.email) && guest.invitedAt === null && guest.inviteQueuedAt !== null;
}
