// Pure shaping of the /metrics referral + nudge section (tested in
// shape.test.ts). Aggregates only: a code and counts. Nothing that names or
// identifies a person ever goes in here.

export type ReferralRow = { code: string; signups: number; activated: number; qualified: number; flagged: number };
export type NudgeCounts = { due: number; nudged: number; converted: number };

/** Shapes raw rows into the /metrics form: numbers coerced, sorted by code. */
export function shapeReferralRows(rows: Array<Record<string, unknown>>): ReferralRow[] {
  return rows
    .map((r) => ({
      code: String(r.code),
      signups: Number(r.signups) || 0,
      activated: Number(r.activated) || 0,
      qualified: Number(r.qualified) || 0,
      flagged: Number(r.flagged) || 0,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

export function shapeNudgeCounts(r: Record<string, unknown> | undefined): NudgeCounts {
  return { due: Number(r?.due) || 0, nudged: Number(r?.nudged) || 0, converted: Number(r?.converted) || 0 };
}

