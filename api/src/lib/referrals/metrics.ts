// The referral + nudge aggregate for GET /metrics. Counts only: a code and
// numbers, never a user id, email or anything per person. The SQL mirrors the
// pure rules in ./policy.ts (isQualified, nudgeDue) and reads the same
// constants, so changing a threshold there changes both.

import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import {
  NUDGE_MIN_ACCOUNT_DAYS,
  NUDGE_NO_EVENT_DAYS,
  REF_ACTIVATION_DAYS,
  REF_RETURN_FROM_DAY,
  REF_RETURN_TO_DAY,
} from "./policy.js";
import { referralActionCounts, type ReferralActions } from "./policy.js";
import { shapeNudgeCounts, shapeReferralRows, type NudgeCounts, type ReferralRow } from "./shape.js";

const days = (n: number) => sql.raw(`interval '${Math.trunc(n)} days'`);

// Our own accounts (admins, test hosts, internal, marked test) never count.
const REAL = sql`u.role = 'host' and u.test_owner_id is null and not u.is_internal and not u.marked_test`;

export async function referralMetrics(): Promise<{ referrals: ReferralRow[]; nudges: NudgeCounts }> {
  const activatedInTime = sql`(u.activated_at is not null and u.activated_at >= u.created_at
    and u.activated_at <= u.created_at + ${days(REF_ACTIVATION_DAYS)})`;
  const returned = sql`(u.ref_returned_at is not null
    and u.ref_returned_at >= u.created_at + ${days(REF_RETURN_FROM_DAY)}
    and u.ref_returned_at < u.created_at + ${days(REF_RETURN_TO_DAY + 1)})`;

  const refs = await db.execute(sql`
    select u.ref_code as code,
      count(*)::int as signups,
      count(*) filter (where ${activatedInTime})::int as activated,
      count(*) filter (where not u.ref_flag and ${activatedInTime} and ${returned})::int as qualified,
      count(*) filter (where u.ref_flag)::int as flagged
    from users u
    where u.ref_code is not null and ${REAL}
    group by u.ref_code
  `);

  // Per-action facts, one row per referred user (no id leaves this function:
  // referralActionCounts folds them into per-code counts). Flagged users are
  // dropped here and again in referralActionCounts. A reply is the host's own
  // (and does not count) by the same rule as sweepNoRealGuests / isRealGuestReply.
  // Never let the newer per-action query take /metrics down: on any error the
  // response simply has no `actions` (RefVault reads that as "not available").
  let actions: Map<string, ReferralActions> | null = null;
  try {
  const facts = await db.execute(sql`
    select u.ref_code as code, u.ref_flag as flagged,
      (select count(*) from events e where e.host_id = u.id)::int as events,
      (select count(*) from guests g join events e on e.id = g.event_id
        where e.host_id = u.id and g.invited_at is not null)::int as invites_sent,
      coalesce((select max(per_event.n) from (
        select count(*) as n from guests g
          join events e on e.id = g.event_id
          left join guest_responders r on r.guest_id = g.id
        where e.host_id = u.id
          and g.responded_at is not null
          and (r.responder_user_id is null or r.responder_user_id <> u.id)
          and (g.email is null or lower(trim(g.email)) <> lower(u.email))
          and (r.device_hash is null or u.device_hash is null or r.device_hash <> u.device_hash)
        group by g.event_id
      ) per_event), 0)::int as top_event_rsvps
    from users u
    where u.ref_code is not null and not u.ref_flag and ${REAL}
  `);
  actions = referralActionCounts(
    (facts.rows as Array<Record<string, unknown>>).map((r) => ({
      code: String(r.code),
      flagged: r.flagged === true,
      events: Number(r.events) || 0,
      invitesSent: Number(r.invites_sent) || 0,
      topEventRsvps: Number(r.top_event_rsvps) || 0,
    })),
  );
  } catch (e) {
    console.warn("referral action counts failed", e instanceof Error ? e.message : String(e));
    actions = null;
  }

  const nudges = await db.execute(sql`
    select
      count(*) filter (where u.created_at <= now() - ${days(NUDGE_MIN_ACCOUNT_DAYS)}
        and not exists (select 1 from events e where e.host_id = u.id and e.created_at > now() - ${days(NUDGE_NO_EVENT_DAYS)}))::int as due,
      count(*) filter (where u.nudged_at is not null)::int as nudged,
      count(*) filter (where u.nudge_converted_at is not null)::int as converted
    from users u
    where ${REAL}
  `);

  return {
    referrals: shapeReferralRows(refs.rows as Array<Record<string, unknown>>, actions),
    nudges: shapeNudgeCounts(nudges.rows[0] as Record<string, unknown> | undefined),
  };
}
