import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../db/index.js";
import { guests, type Event, type Guest } from "../db/schema.js";
import { buildInvitationEmail } from "./emails/invitation.js";
import { sendGuestMail, type GuestSendResult } from "./testMode/index.js";

// Shared by the add-guests route and the publish route, which are the two ways
// an invitation goes out. It lived inside routes/guests.ts until publishing
// needed it too, and a route importing another route is the kind of tangle
// that ends with a circular import.

export type FailedGuest = { id: string; name: string; email: string };

export async function sendInvitations(
  event: Event,
  recipients: Guest[],
  log: (msg: string) => void,
): Promise<GuestSendResult> {
  const withEmail = recipients.filter((g) => g.email);
  if (withEmail.length === 0)
    return {
      delivered: 0,
      failed: 0,
      skipped: 0,
      failedRecipients: [],
      quotaExhausted: false,
      testSuppressed: 0,
      suppressedRecipients: [],
    };

  const messages = await Promise.all(withEmail.map((g) => buildInvitationEmail(event, g)));
  // Guest mail: in test mode (admin testing as host, or a test host) only the
  // admin's own address is reached; the rest is "test: not sent". Suppressed
  // guests keep invitedAt null (nothing was delivered), so nothing is marked
  // sent that wasn't.
  return sendGuestMail(event.hostId, messages, log);
}

// Maps the addresses a send reported as failed back onto the guest rows it was
// given. Compared case-insensitively because the address that comes back is
// whatever the provider echoed, which is not reliably the casing we sent.
export function recipientsByAddress(recipients: Guest[], addresses: string[]): FailedGuest[] {
  if (addresses.length === 0) return [];
  const wanted = new Set(addresses.map((a) => a.toLowerCase()));
  return recipients
    .filter((g) => g.email && wanted.has(g.email.toLowerCase()))
    .map((g) => ({ id: g.id, name: g.name, email: g.email! }));
}

// Stamps invitedAt on exactly the guests mail reached.
//
// `invitedAt` answers "have we written to this person?", and until now it did
// not: the add-guests route set it at insert time from a `markInvited` flag,
// before any send was attempted, regardless of whether the event was a draft
// (which sends nothing) or the guest even had an address. A host reading their
// guest list saw "invited" beside people who had received nothing, which is
// worse than an empty column — and it makes the field useless as the "who
// still needs one?" filter that publishing now depends on.
export async function markDelivered(
  eventId: string,
  recipients: Guest[],
  failed: FailedGuest[],
): Promise<string[]> {
  const failedIds = new Set(failed.map((g) => g.id));
  const deliveredIds = recipients
    .filter((r) => r.email && !failedIds.has(r.id))
    .map((r) => r.id);

  if (deliveredIds.length > 0) {
    await db
      .update(guests)
      .set({ invitedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(guests.eventId, eventId), inArray(guests.id, deliveredIds)));
  }
  return deliveredIds;
}

// Marks the guests a HOST send included as queued (guests.invite_queued_at,
// migration 0033), so the pending-invitations job may finish them if today's
// allowance runs out. Called by the two host send paths only; adding guests
// without sending (a draft, or the Guests step) never queues anyone.
export async function queueInvitations(eventId: string, recipients: Guest[]): Promise<void> {
  const ids = recipients.filter((r) => r.email && !r.inviteQueuedAt).map((r) => r.id);
  if (ids.length === 0) return;
  await db
    .update(guests)
    .set({ inviteQueuedAt: new Date() })
    .where(and(eq(guests.eventId, eventId), inArray(guests.id, ids), isNull(guests.inviteQueuedAt)));
}
