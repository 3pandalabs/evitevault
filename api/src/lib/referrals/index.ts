// Referral tracking + nudges: the database side. Rules are pure in
// ./policy.ts (tested); every write here is a single conditional UPDATE so a
// retry or two overlapping requests converge on the same row.
//
// Never grants a user anything: these columns only feed the aggregate in
// GET /metrics, which 3PandaLabs uses to pay ambassadors.

import crypto from "node:crypto";
import { and, eq, gte, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { guestResponders, users } from "../../db/schema.js";
import { env } from "../../env.js";
import {
  cleanRefCode,
  networkPrefix,
  nudgeConverts,
  REF_CHECK_TIMEOUT_MS,
  REF_IP_BURST_HOURS,
  REF_REAL_GUEST_BY_DAY,
  REF_RETURN_FROM_DAY,
  REF_RETURN_TO_DAY,
  shouldTag,
  showNudge,
  signupFlagReason,
  stampNudged,
  utcDay,
} from "./policy.js";

// --- hashing -------------------------------------------------------------------

function saltedHash(kind: string, value: string): string {
  return crypto.createHash("sha256").update(`${env.ANALYTICS_SALT}|${kind}|${value}`).digest("hex").slice(0, 32);
}

const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/;

/** Salted hash of the browser's random device id, or null for a missing/odd one. */
export function hashDevice(deviceId: unknown): string | null {
  return typeof deviceId === "string" && DEVICE_ID.test(deviceId) ? saltedHash("device", deviceId) : null;
}

/** Salted hash of the IPv4 /24 or IPv6 /48 an address belongs to. */
export function hashNetwork(ip: string): string | null {
  const net = networkPrefix(ip);
  return net ? saltedHash("net", net) : null;
}

// --- the counter's /ref/check ------------------------------------------------------

/**
 * Asks the central counter whether a code is active. Fails OPEN: a timeout,
 * network error or odd answer returns "error", and the sign-up is tagged
 * anyway (shouldTag). Only a clear {active:false} drops the code.
 */
export async function checkRefCode(code: string, fetchImpl: typeof fetch = fetch): Promise<{ active: boolean } | "error"> {
  try {
    const url = `${env.REF_COUNTER_URL}/ref/check?app=evitevault&code=${encodeURIComponent(code)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(REF_CHECK_TIMEOUT_MS) });
    if (!res.ok) return "error";
    const body = (await res.json()) as { active?: unknown };
    return typeof body?.active === "boolean" ? { active: body.active } : "error";
  } catch {
    return "error";
  }
}

// --- sign-up -------------------------------------------------------------------------

export type SignupRef = {
  refCode: string | null;
  refTaggedAt: Date | null;
  deviceHash: string | null;
  signupNetHash: string | null;
};

/** Before the insert: what to store on the new row (code checked, hashes made). */
export async function signupReferral(body: { ref?: unknown; deviceId?: unknown }, ip: string): Promise<SignupRef> {
  const code = cleanRefCode(body.ref);
  const tag = code ? shouldTag(await checkRefCode(code)) : false;
  return {
    refCode: tag ? code : null,
    refTaggedAt: tag ? new Date() : null,
    deviceHash: hashDevice(body.deviceId),
    signupNetHash: hashNetwork(ip),
  };
}

/** After the insert: fraud flags (a) same device and (b) IP burst, for a referred sign-up. */
export async function flagSignup(userId: string, ref: SignupRef): Promise<void> {
  if (!ref.refCode) return;
  let earlierOnDevice = 0;
  if (ref.deviceHash) {
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.deviceHash, ref.deviceHash), ne(users.id, userId)));
    earlierOnDevice = r?.n ?? 0;
  }
  let earlierBurst = 0;
  if (ref.signupNetHash) {
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(
        and(
          eq(users.refCode, ref.refCode),
          eq(users.signupNetHash, ref.signupNetHash),
          ne(users.id, userId),
          gte(users.createdAt, sql`now() - make_interval(hours => ${REF_IP_BURST_HOURS})`),
          // Only those that came before this one: the extras are flagged, not the first three.
          sql`${users.createdAt} <= (select created_at from users where id = ${userId})`,
        ),
      );
    earlierBurst = r?.n ?? 0;
  }
  const reason = signupFlagReason({ referred: true, earlierAccountsOnDevice: earlierOnDevice, earlierBurstSignups: earlierBurst });
  if (reason) {
    await db
      .update(users)
      .set({ refFlag: true, refFlagReason: reason })
      .where(and(eq(users.id, userId), eq(users.refFlag, false)));
  }
}

// --- activation ------------------------------------------------------------------------

/** Sets activated_at once (first event created or first reply to someone else's invite). */
export async function markActivated(userId: string, via: "event" | "rsvp"): Promise<void> {
  await db
    .update(users)
    .set({ activatedAt: sql`now()`, activatedVia: via })
    .where(and(eq(users.id, userId), isNull(users.activatedAt)));
}

/**
 * After an RSVP: remember who answered (for "no_real_guests") and activate
 * the responder's account when we know it, never for a reply to their own
 * event. The responder is the signed-in browser's account, else an account
 * whose login email is the reply's email.
 */
export async function recordRsvp(input: {
  guestId: string;
  eventId: string;
  hostId: string;
  signedInUserId: string | undefined;
  email: string | null;
  deviceId: unknown;
}): Promise<void> {
  let responder = input.signedInUserId ?? null;
  if (!responder && input.email) {
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email.toLowerCase())).limit(1);
    responder = u?.id ?? null;
  }
  const deviceHash = hashDevice(input.deviceId);
  await db
    .insert(guestResponders)
    .values({ guestId: input.guestId, eventId: input.eventId, deviceHash, responderUserId: input.signedInUserId ?? null })
    .onConflictDoUpdate({
      target: guestResponders.guestId,
      set: {
        deviceHash: sql`coalesce(excluded.device_hash, ${guestResponders.deviceHash})`,
        responderUserId: sql`coalesce(excluded.responder_user_id, ${guestResponders.responderUserId})`,
        updatedAt: sql`now()`,
      },
    });
  if (responder && responder !== input.hostId) await markActivated(responder, "rsvp");
}

// --- last seen ---------------------------------------------------------------------------

// Day 23..37 inclusive = [created + 23 days, created + 38 days).
const RETURN_FROM_DAYS = REF_RETURN_FROM_DAY;
const RETURN_TO_DAYS_EXCL = REF_RETURN_TO_DAY + 1;

// userId -> UTC day already written, so a busy session costs one UPDATE a day
// per process, not one per request. Cleared when the day changes.
const touched = new Map<string, string>();
let touchedDay = "";

/**
 * On an authenticated request: last_seen_at at most once a UTC day, and
 * ref_returned_at the first time a referred user is seen on day 23..37. One
 * conditional UPDATE (the WHERE makes a second process's write a no-op).
 * Fire-and-forget: never awaited by the request.
 */
export function touchLastSeen(userId: string, now = new Date()): void {
  const day = utcDay(now);
  if (day !== touchedDay) {
    touched.clear();
    touchedDay = day;
  }
  if (touched.get(userId) === day) return;
  touched.set(userId, day);
  void db
    .execute(sql`
      update users set
        last_seen_at = now(),
        ref_returned_at = case
          when ref_code is not null and ref_returned_at is null
            and now() >= created_at + ${sql.raw(`interval '${RETURN_FROM_DAYS} days'`)}
            and now() < created_at + ${sql.raw(`interval '${RETURN_TO_DAYS_EXCL} days'`)}
          then now() else ref_returned_at end
      where id = ${userId} and (last_seen_at is null or last_seen_at < date_trunc('day', now() at time zone 'utc') at time zone 'utc')
    `)
    .catch(() => touched.delete(userId));
}


// --- fraud (c): no real guests -------------------------------------------------------------

/**
 * Flags referred users who activated by creating an event and, by day 37,
 * have no RSVP on any of their events from anyone other than themselves
 * (the same rule as isRealGuestReply, in SQL; only replies made by day 37
 * count). Runs from jobs/referralFlags.ts. Looks only at users between day
 * 38 and day 68, so the scan stays small and a late reply can't un-flag
 * anyone; a user with a real reply simply never matches.
 */
export async function sweepNoRealGuests(): Promise<number> {
  const res = await db.execute<{ id: string }>(sql`
    update users u set ref_flag = true, ref_flag_reason = 'no_real_guests'
    where u.ref_code is not null and not u.ref_flag and u.activated_via = 'event'
      and u.created_at < now() - ${sql.raw(`interval '${REF_REAL_GUEST_BY_DAY + 1} days'`)}
      and u.created_at > now() - ${sql.raw(`interval '${REF_REAL_GUEST_BY_DAY + 31} days'`)}
      and not exists (
        select 1 from guests g
          join events e on e.id = g.event_id
          left join guest_responders r on r.guest_id = g.id
        where e.host_id = u.id
          and g.responded_at is not null
          and g.responded_at < u.created_at + ${sql.raw(`interval '${REF_REAL_GUEST_BY_DAY + 1} days'`)}
          and (r.responder_user_id is null or r.responder_user_id <> u.id)
          and (g.email is null or lower(trim(g.email)) <> lower(u.email))
          and (r.device_hash is null or u.device_hash is null or r.device_hash <> u.device_hash)
      )
    returning u.id
  `);
  return res.rows.length;
}

// --- nudges -----------------------------------------------------------------------------------

async function nudgeState(userId: string) {
  const [u] = await db
    .select({
      createdAt: users.createdAt,
      nudgedAt: users.nudgedAt,
      nudgeDismissedAt: users.nudgeDismissedAt,
      nudgeConvertedAt: users.nudgeConvertedAt,
      lastEventCreatedAt: sql<Date | null>`(select max(e.created_at) from events e where e.host_id = ${users.id})`,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!u) return null;
  return { ...u, lastEventCreatedAt: u.lastEventCreatedAt ? new Date(u.lastEventCreatedAt) : null };
}

/** GET /me/nudge: whether to show the banner now (stamps nudged_at on a show). */
export async function nudgeForUser(userId: string, now = new Date()): Promise<{ show: boolean }> {
  const u = await nudgeState(userId);
  if (!u || !showNudge(u, now)) return { show: false };
  if (stampNudged(u.nudgedAt, now)) {
    await db.update(users).set({ nudgedAt: now }).where(eq(users.id, userId));
  }
  return { show: true };
}

export async function dismissNudge(userId: string): Promise<void> {
  await db.update(users).set({ nudgeDismissedAt: sql`now()` }).where(eq(users.id, userId));
}

/** After an event is created: activation, and nudge conversion if it follows a nudge. */
export async function afterEventCreated(userId: string, createdAt: Date): Promise<void> {
  await markActivated(userId, "event");
  const [u] = await db
    .select({ nudgedAt: users.nudgedAt, nudgeConvertedAt: users.nudgeConvertedAt })
    .from(users)
    .where(and(eq(users.id, userId), isNotNull(users.nudgedAt)))
    .limit(1);
  if (u && nudgeConverts(u, createdAt)) {
    await db.update(users).set({ nudgeConvertedAt: createdAt }).where(eq(users.id, userId));
  }
}
