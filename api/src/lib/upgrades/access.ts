import { and, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { entitlements } from "../../db/schema.js";
import { adminStanding } from "../testMode/index.js";
import { freeOnlyUser } from "../market/access.js";
import { featureMode, videoInvitesVisibleTo, type FeatureMode } from "../videoInvites/policy.js";
import { freeGuestCap, hasEntitlement, type EntitlementLike, type UpgradeKind } from "./policy.js";

// PAID_UPGRADES = on | admins | off, the same switch shape as VIDEO_INVITES and
// CASH_GIFTS. Off for an account = no gate applies (the old free behaviour,
// unlimited guests and 10 videos a day), the upgrade routes 404 and the web
// shows no upgrade card. Gates are decided for the EVENT OWNER (a co-host adding
// guests is held to the owner's plan).

export function paidUpgradesMode(): FeatureMode {
  return featureMode(process.env.PAID_UPGRADES);
}

/** Whether paid upgrades (and their free-tier gates) apply to this account. */
export async function paidUpgradesOn(userId: string): Promise<boolean> {
  const mode = paidUpgradesMode();
  if (mode === "off") return false;
  // Free-only market (India) = exactly "off": no guest cap, no 402/409, no card.
  if (await freeOnlyUser(userId)) return false;
  if (mode === "on") return true;
  return videoInvitesVisibleTo(mode, await adminStanding(userId));
}

export function guestCap(): number {
  return freeGuestCap(process.env.FREE_GUEST_CAP);
}

/** The host's active rows (any window; hasEntitlement checks the dates). */
export async function activeEntitlements(hostId: string): Promise<EntitlementLike[]> {
  return db
    .select({
      kind: entitlements.kind,
      eventId: entitlements.eventId,
      status: entitlements.status,
      startsAt: entitlements.startsAt,
      endsAt: entitlements.endsAt,
    })
    .from(entitlements)
    .where(and(eq(entitlements.hostId, hostId), eq(entitlements.status, "active")));
}

export async function hostHas(hostId: string, kind: UpgradeKind, eventId?: string | null): Promise<boolean> {
  return hasEntitlement(await activeEntitlements(hostId), kind, eventId ?? null, new Date());
}

/**
 * The guest cap for one event right now, or null when there is none: the
 * feature is off for the owner, or the event is upgraded (event upgrade or yearly).
 */
export async function eventGuestCap(event: { id: string; hostId: string }): Promise<number | null> {
  if (!(await paidUpgradesOn(event.hostId))) return null;
  if (await hostHas(event.hostId, "event_upgrade", event.id)) return null;
  return guestCap();
}
