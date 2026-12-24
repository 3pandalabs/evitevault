// Referral tracking + re-engagement nudges: the pure rules (tested in
// policy.test.ts). Database work is in ./index.ts, the /metrics aggregate in
// ./metrics.ts.
//
// Background: ambassadors (event helpers) are paid by 3PandaLabs for each
// QUALIFIED user who signed up with their code. The person who signs up never
// gets anything: Google Play bans incentivised installs, and RsvpVault stays
// free. Nothing here may ever grant a user a reward, credit or feature.
//
// Qualified = signed up with a referral code (users.ref_code, set once at
// sign-up, never later), AND activated within REF_ACTIVATION_DAYS of sign-up
// (first event created or first RSVP reply to someone else's invitation), AND
// seen again on some day REF_RETURN_FROM_DAY..REF_RETURN_TO_DAY after sign-up,
// AND not flagged (ref_flag).

const DAY_MS = 24 * 60 * 60 * 1000;

// --- thresholds (change here; the SQL in ./metrics.ts and ./index.ts reads
// these same constants) -------------------------------------------------------

/** Activation must happen within this many days of sign-up. */
export const REF_ACTIVATION_DAYS = 7;
/** "Seen again" window, inclusive day numbers after sign-up (day 0 = sign-up day). */
export const REF_RETURN_FROM_DAY = 23;
export const REF_RETURN_TO_DAY = 37;
/** Fake-activity check: by this day an event-activated user needs a real guest reply. */
export const REF_REAL_GUEST_BY_DAY = 37;
/** IP burst: more than this many referred sign-ups for one code from one network... */
export const REF_IP_BURST_MAX = 3;
/** ...within this many hours flags the extras. */
export const REF_IP_BURST_HOURS = 24;
/** Network prefix lengths hashed for the burst check. */
export const REF_IPV4_PREFIX = 24;
export const REF_IPV6_PREFIX = 48;
/** How long the API waits for the counter's /ref/check before tagging anyway. */
export const REF_CHECK_TIMEOUT_MS = 1500;

/** Nudge: account at least this old... */
export const NUDGE_MIN_ACCOUNT_DAYS = 14;
/** ...and no event created in this many days (or never). */
export const NUDGE_NO_EVENT_DAYS = 30;
/** An event created within this many days after a nudge counts as converted. */
export const NUDGE_CONVERT_DAYS = 14;
/** A dismissed banner (or a new nudge cycle) stays quiet this long. */
export const NUDGE_REPEAT_DAYS = 30;
/** Action "invites_sent": a referred user's guests reached by a sent invitation, in total. */
export const REF_ACTION_INVITES_MIN = 5;
/** Action "got_5_rsvps": RSVP replies (not by the host) on one single event. */
export const REF_ACTION_RSVPS_MIN = 5;

export const REF_FLAG_REASONS = ["same_device", "ip_burst", "no_real_guests"] as const;
export type RefFlagReason = (typeof REF_FLAG_REASONS)[number];

// --- codes -------------------------------------------------------------------

const CODE_RE = /^[A-Z0-9]{3,16}$/;

/** A referral code as typed in a link: uppercased, A-Z0-9, 3-16 long; else null. */
export function cleanRefCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.trim().toUpperCase();
  return CODE_RE.test(c) ? c : null;
}

/** The counter's answer to /ref/check: tag unless it clearly says inactive. */
export function shouldTag(check: { active: boolean } | "error"): boolean {
  return check === "error" ? true : check.active === true;
}

// --- networks ------------------------------------------------------------------

/**
 * The network an IP belongs to, as a string to hash: the /24 of an IPv4
 * address, the /48 of an IPv6 one. Null for anything unparseable. The address
 * itself is never stored, only a salted hash of this prefix.
 */
export function networkPrefix(ip: string | null | undefined): string | null {
  if (!ip) return null;
  let a = ip.trim();
  // IPv4-mapped IPv6 (::ffff:1.2.3.4), as Node reports some sockets.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  if (mapped) a = mapped[1];
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (v4) {
    const parts = v4.slice(1).map(Number);
    if (parts.some((p) => p > 255)) return null;
    return `${parts[0]}.${parts[1]}.${parts[2]}.0/${REF_IPV4_PREFIX}`;
  }
  if (!a.includes(":") || !/^[0-9a-f:]+$/i.test(a)) return null;
  const halves = a.toLowerCase().split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  const keep = REF_IPV6_PREFIX / 16;
  return `${groups.slice(0, keep).map((g) => parseInt(g, 16).toString(16)).join(":")}::/${REF_IPV6_PREFIX}`;
}

// --- days --------------------------------------------------------------------

/** Whole days since sign-up (0 on the sign-up day itself, counted in 24 h steps). */
export function daysSince(createdAt: Date, at: Date): number {
  return Math.floor((at.getTime() - createdAt.getTime()) / DAY_MS);
}

/** True when `at` falls on day 23..37 after sign-up. */
export function inReturnWindow(createdAt: Date, at: Date): boolean {
  const d = daysSince(createdAt, at);
  return d >= REF_RETURN_FROM_DAY && d <= REF_RETURN_TO_DAY;
}

/** Activated in time: at or after sign-up and within REF_ACTIVATION_DAYS. */
export function activatedInTime(createdAt: Date, activatedAt: Date | null): boolean {
  if (!activatedAt) return false;
  const ms = activatedAt.getTime() - createdAt.getTime();
  return ms >= 0 && ms <= REF_ACTIVATION_DAYS * DAY_MS;
}

export type RefUser = {
  refCode: string | null;
  createdAt: Date;
  activatedAt: Date | null;
  /** First authenticated request on day 23..37 (users.ref_returned_at). */
  refReturnedAt: Date | null;
  refFlag: boolean;
};

export function isQualified(u: RefUser): boolean {
  return (
    !!u.refCode &&
    !u.refFlag &&
    activatedInTime(u.createdAt, u.activatedAt) &&
    !!u.refReturnedAt &&
    inReturnWindow(u.createdAt, u.refReturnedAt)
  );
}

/**
 * What to write when a signed-in user is seen: always last_seen_at (at most
 * once a UTC day, see shouldTouch), plus ref_returned_at the first time a
 * referred user is seen inside the return window.
 */
export function returnStamp(u: { refCode: string | null; createdAt: Date; refReturnedAt: Date | null }, now: Date): Date | null {
  if (!u.refCode || u.refReturnedAt) return null;
  return inReturnWindow(u.createdAt, now) ? now : null;
}

/** UTC calendar day, used to write last_seen_at at most once a day. */
export function utcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function shouldTouch(lastSeenAt: Date | null, now: Date): boolean {
  return !lastSeenAt || utcDay(lastSeenAt) !== utcDay(now);
}

// --- fraud ---------------------------------------------------------------------

/**
 * Flags decided at sign-up, for a referred sign-up only. (a) same device:
 * any earlier account carries the same device-id hash (the app has no phone
 * numbers on accounts, so the device id is the only identity signal). (b) IP
 * burst: see ipBurstFlag. Same device wins when both apply.
 */
export function signupFlagReason(input: {
  referred: boolean;
  earlierAccountsOnDevice: number;
  earlierBurstSignups: number;
}): RefFlagReason | null {
  if (!input.referred) return null;
  if (input.earlierAccountsOnDevice > 0) return "same_device";
  if (ipBurstFlag(input.earlierBurstSignups)) return "ip_burst";
  return null;
}

/**
 * (b) IP burst: `earlier` = referred sign-ups for the same code from the same
 * network hash in the last REF_IP_BURST_HOURS, not counting this one. The
 * first REF_IP_BURST_MAX pass; every one after that is flagged.
 */
export function ipBurstFlag(earlier: number): boolean {
  return earlier >= REF_IP_BURST_MAX;
}

/**
 * (c) A guest reply that proves a real guest: from someone other than the
 * host, by user, email or device. Unknown values never count against a reply
 * (a guest with no email and an older page is still a guest).
 */
export function isRealGuestReply(
  host: { userId: string; email: string; deviceHash: string | null },
  reply: { responderUserId: string | null; email: string | null; deviceHash: string | null },
): boolean {
  if (reply.responderUserId && reply.responderUserId === host.userId) return false;
  if (reply.email && reply.email.trim().toLowerCase() === host.email.trim().toLowerCase()) return false;
  if (reply.deviceHash && host.deviceHash && reply.deviceHash === host.deviceHash) return false;
  return true;
}

/**
 * (c) Decide the "no_real_guests" flag once day REF_REAL_GUEST_BY_DAY has
 * passed: only for a user whose activation came from creating an event (a
 * reply to someone else's invite is real activity), and only when no event of
 * theirs got a real guest reply by that day. Null = not decidable yet / no flag.
 */
export function noRealGuestsFlag(
  u: { createdAt: Date; activatedVia: string | null },
  realRepliesByDeadline: number,
  now: Date,
): boolean | null {
  if (u.activatedVia !== "event") return false;
  if (daysSince(u.createdAt, now) <= REF_REAL_GUEST_BY_DAY) return null;
  return realRepliesByDeadline === 0;
}

// --- nudges ----------------------------------------------------------------------

/**
 * Due for a "make a new invite" nudge: signed up NUDGE_MIN_ACCOUNT_DAYS+ ago,
 * and no event created in the last NUDGE_NO_EVENT_DAYS (or never).
 */
export function nudgeDue(u: { createdAt: Date; lastEventCreatedAt: Date | null }, now: Date): boolean {
  if (now.getTime() - u.createdAt.getTime() < NUDGE_MIN_ACCOUNT_DAYS * DAY_MS) return false;
  if (!u.lastEventCreatedAt) return true;
  return now.getTime() - u.lastEventCreatedAt.getTime() >= NUDGE_NO_EVENT_DAYS * DAY_MS;
}

/** Show the banner: due, and not dismissed in the last NUDGE_REPEAT_DAYS. */
export function showNudge(
  u: { createdAt: Date; lastEventCreatedAt: Date | null; nudgeDismissedAt: Date | null },
  now: Date,
): boolean {
  if (!nudgeDue(u, now)) return false;
  return !u.nudgeDismissedAt || now.getTime() - u.nudgeDismissedAt.getTime() >= NUDGE_REPEAT_DAYS * DAY_MS;
}

/** Stamp nudged_at on a show: the first show, or the first after a quiet period. */
export function stampNudged(nudgedAt: Date | null, now: Date): boolean {
  return !nudgedAt || now.getTime() - nudgedAt.getTime() >= NUDGE_REPEAT_DAYS * DAY_MS;
}

/** An event created within NUDGE_CONVERT_DAYS after the latest nudge converts it (once per nudge). */
export function nudgeConverts(
  u: { nudgedAt: Date | null; nudgeConvertedAt: Date | null },
  eventCreatedAt: Date,
): boolean {
  if (!u.nudgedAt) return false;
  if (u.nudgeConvertedAt && u.nudgeConvertedAt.getTime() >= u.nudgedAt.getTime()) return false;
  const ms = eventCreatedAt.getTime() - u.nudgedAt.getTime();
  return ms >= 0 && ms <= NUDGE_CONVERT_DAYS * DAY_MS;
}

// --- per-action counts for /metrics -------------------------------------------------

export type ReferralActions = { event_created: number; invites_sent: number; got_5_rsvps: number };

/** One referred user's facts, as ./metrics.ts reads them (no id: only the code). */
export type ReferredUserFacts = {
  code: string;
  flagged: boolean;
  /** Events this user hosts (any status, as for activation). */
  events: number;
  /** Their guests, across all their events, whose invitation was delivered (guests.invited_at). */
  invitesSent: number;
  /** The most RSVP replies on any one of their events, replies by the host excluded. */
  topEventRsvps: number;
};

/**
 * Per code: how many DISTINCT referred users did each action at least once.
 * Flagged users never count. Each fact row is one user, so a user is counted
 * at most once per action however many events or guests they have.
 */
export function referralActionCounts(facts: ReferredUserFacts[]): Map<string, ReferralActions> {
  const out = new Map<string, ReferralActions>();
  for (const f of facts) {
    if (f.flagged) continue;
    const a = out.get(f.code) ?? { event_created: 0, invites_sent: 0, got_5_rsvps: 0 };
    if (f.events >= 1) a.event_created += 1;
    if (f.invitesSent >= REF_ACTION_INVITES_MIN) a.invites_sent += 1;
    if (f.topEventRsvps >= REF_ACTION_RSVPS_MIN) a.got_5_rsvps += 1;
    out.set(f.code, a);
  }
  return out;
}
