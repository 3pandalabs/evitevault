// Printer accounts: is mail being held because we haven't paid? (Pure, tested.)
//
// - Lob bills from prepaid Lob Credits. A postcard sent while the balance is
//   empty is accepted but HELD: `lob_credits_funding_status: "funding_hold"`
//   on the piece (seen 2026-12-13 on our first live postcard). Lob has no API
//   for the balance itself, so the hold is what we can see.
// - Gelato charges each API order to the account's default payment method
//   (or a wallet in that currency); without one it "does not dispatch". How
//   such an order looks in the API is NOT verified yet: we flag anything not
//   draft whose financial status is refused, or still pending after 2 hours,
//   and anything whose fulfilment is on hold.

export type LobPieceLite = {
  id: string;
  date_created?: string;
  lob_credits_funding_status?: string | null;
  metadata?: Record<string, string> | null;
  deleted?: boolean;
};

export type FundingIssue = { id: string; orderId: string | null; createdAt: string | null; detail: string };

export function lobFundingHolds(pieces: readonly LobPieceLite[]): FundingIssue[] {
  return pieces
    .filter((p) => !p.deleted && p.lob_credits_funding_status === "funding_hold")
    .map((p) => ({ id: p.id, orderId: p.metadata?.order_id ?? null, createdAt: p.date_created ?? null, detail: "funding hold" }));
}

export type GelatoOrderLite = {
  id: string;
  orderReferenceId?: string | null;
  orderType?: string | null;
  financialStatus?: string | null;
  fulfillmentStatus?: string | null;
  createdAt?: string | null;
};

const PENDING_GRACE_MS = 2 * 60 * 60 * 1000;

export function gelatoPaymentProblems(orders: readonly GelatoOrderLite[], now: Date): FundingIssue[] {
  return orders
    .filter((o) => o.orderType !== "draft")
    .filter((o) => {
      const fin = (o.financialStatus ?? "").toLowerCase();
      const ful = (o.fulfillmentStatus ?? "").toLowerCase();
      if (fin === "canceled" || ful === "canceled") return false;
      const age = o.createdAt ? now.getTime() - new Date(o.createdAt).getTime() : 0;
      return fin === "refused" || ful === "on_hold" || (fin === "pending" && age > PENDING_GRACE_MS);
    })
    .map((o) => ({
      id: o.id,
      orderId: o.orderReferenceId?.startsWith("rsvpvault-") ? o.orderReferenceId.slice("rsvpvault-".length) : null,
      createdAt: o.createdAt ?? null,
      detail: `financial ${o.financialStatus ?? "?"}, fulfilment ${o.fulfillmentStatus ?? "?"}`,
    }));
}

/** Issues not alerted before (by provider:id); marks them as alerted. */
export function newIssues(issues: readonly { provider: string; id: string }[], alerted: Set<string>): string[] {
  const fresh = issues.map((i) => `${i.provider}:${i.id}`).filter((k) => !alerted.has(k));
  for (const k of fresh) alerted.add(k);
  return fresh;
}
