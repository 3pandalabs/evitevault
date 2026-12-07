// Paid upgrades (infra/plans/paid-upgrades.md, Phase 1): the pure rules.
// Kept free of the database and env.ts so the tests import them directly.
//
//   festival_pack  $4.99, 60 days: the /make-video daily cap goes 10 -> 100.
//   event_upgrade  $9.99, one event, no end date: more than FREE_GUEST_CAP guests.
//   yearly         $29, 365 days: every event counts as upgraded.
//
// The API is the only place these are checked; the web only shows cards.

export const UPGRADE_KINDS = ["festival_pack", "event_upgrade", "yearly"] as const;
export type UpgradeKind = (typeof UPGRADE_KINDS)[number];

export const ENTITLEMENT_STATUSES = ["pending", "active", "refunded"] as const;
export type EntitlementStatus = (typeof ENTITLEMENT_STATUSES)[number];

export const DEFAULT_UPGRADE_PRICE_CENTS: Record<UpgradeKind, number> = {
  festival_pack: 499,
  event_upgrade: 999,
  yearly: 2900,
};

export const UPGRADE_LABELS: Record<UpgradeKind, string> = {
  festival_pack: "RsvpVault Festival pack (60 days)",
  event_upgrade: "RsvpVault Event upgrade",
  yearly: "RsvpVault Yearly upgrade (all events, 1 year)",
};

/** How long each kind lasts once paid; null = for good (the one event). */
export const UPGRADE_DAYS: Record<UpgradeKind, number | null> = {
  festival_pack: 60,
  event_upgrade: null,
  yearly: 365,
};

export const DEFAULT_FREE_GUEST_CAP = 25;
/** Panda video exports per host per UTC day: free, and with a Festival pack (fair use). */
export const PANDA_FREE_PER_DAY = 10;
export const PANDA_FESTIVAL_PER_DAY = 100;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Price in cents from the env override when it is a sane positive integer, else the default. */
export function upgradePriceCents(kind: UpgradeKind, override: string | undefined): number {
  const n = Number((override ?? "").trim());
  if (!override || !override.trim() || !Number.isInteger(n) || n < 50 || n > 100_000) {
    return DEFAULT_UPGRADE_PRICE_CENTS[kind];
  }
  return n;
}

/** FREE_GUEST_CAP from env, default 25; anything not a positive integer is the default. */
export function freeGuestCap(override: string | undefined): number {
  const n = Number((override ?? "").trim());
  if (!override || !override.trim() || !Number.isInteger(n) || n < 1) return DEFAULT_FREE_GUEST_CAP;
  return n;
}

export type EntitlementLike = {
  kind: string;
  eventId: string | null;
  status: string;
  startsAt: Date;
  endsAt: Date | null;
};

function current(row: EntitlementLike, now: Date): boolean {
  return (
    row.status === "active" &&
    row.startsAt.getTime() <= now.getTime() &&
    (row.endsAt === null || row.endsAt.getTime() > now.getTime())
  );
}

/**
 * Does the host hold `kind` right now? An `event_upgrade` question is answered
 * yes by an event_upgrade for THAT event or by any current `yearly`. Only
 * `active` rows in their window count (pending and refunded never do).
 */
export function hasEntitlement(
  rows: readonly EntitlementLike[],
  kind: UpgradeKind,
  eventId: string | null | undefined,
  now: Date,
): boolean {
  return rows.some((r) => {
    if (!current(r, now)) return false;
    if (kind === "event_upgrade") {
      if (r.kind === "yearly") return true;
      return r.kind === "event_upgrade" && !!eventId && r.eventId === eventId;
    }
    return r.kind === kind;
  });
}

/**
 * When a newly paid entitlement starts and ends. A second Festival pack or
 * Yearly bought while one is still running starts where the last one ends, so
 * buying early never loses days.
 */
export function entitlementWindow(
  rows: readonly EntitlementLike[],
  kind: UpgradeKind,
  now: Date,
): { startsAt: Date; endsAt: Date | null } {
  const days = UPGRADE_DAYS[kind];
  if (days === null) return { startsAt: now, endsAt: null };
  let start = now;
  for (const r of rows) {
    if (r.kind === kind && r.status === "active" && r.endsAt && r.endsAt.getTime() > start.getTime()) {
      start = r.endsAt;
    }
  }
  return { startsAt: start, endsAt: new Date(start.getTime() + days * DAY_MS) };
}

/**
 * Would adding `adding` NEW guests take a non-upgraded event over the cap?
 * Existing guests are never removed (grandfathered): an event already at 40
 * keeps them, it just cannot add more.
 */
export function guestCapExceeded(input: { existing: number; adding: number; cap: number; upgraded: boolean }): boolean {
  if (input.upgraded || input.adding <= 0) return false;
  return input.existing + input.adding > input.cap;
}

/** The /make-video daily cap for a host. */
export function pandaDailyCap(festivalPack: boolean): number {
  return festivalPack ? PANDA_FESTIVAL_PER_DAY : PANDA_FREE_PER_DAY;
}

// --- Stripe webhook routing ---------------------------------------------------

export type UpgradeStripeEvent = {
  type?: string;
  livemode?: boolean;
  data?: {
    object?: {
      id?: string;
      payment_status?: string;
      payment_intent?: string | null;
      amount_total?: number | null;
      metadata?: Record<string, string> | null;
    };
  };
};

export type UpgradeWebhookAction =
  | { kind: "none" }
  | {
      kind: "upgrade_paid";
      entitlementId: string;
      sessionId: string;
      paymentIntent: string | null;
      amountTotal: number | null;
    }
  | { kind: "upgrade_expired"; entitlementId: string };

/** Only Checkout sessions tagged app=rsvpvault, kind=upgrade are ours. */
export function routeUpgradeEvent(event: UpgradeStripeEvent): UpgradeWebhookAction {
  const obj = event.data?.object;
  const meta = obj?.metadata ?? {};
  if (!obj?.id || meta.app !== "rsvpvault" || meta.kind !== "upgrade" || !meta.entitlement_id) return { kind: "none" };
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    // "completed" also fires for delayed methods before the money arrives.
    if (obj.payment_status !== "paid") return { kind: "none" };
    return {
      kind: "upgrade_paid",
      entitlementId: meta.entitlement_id,
      sessionId: obj.id,
      paymentIntent: obj.payment_intent ?? null,
      amountTotal: obj.amount_total ?? null,
    };
  }
  if (event.type === "checkout.session.expired") return { kind: "upgrade_expired", entitlementId: meta.entitlement_id };
  return { kind: "none" };
}

/** pending -> active only, and only when Stripe charged what we asked for. */
export function decideUpgradePaid(
  row: { status: string; amountCents: number },
  amountTotal: number | null,
): "activate" | "already" | "amount_mismatch" {
  if (row.status !== "pending") return "already";
  if (amountTotal !== null && amountTotal !== row.amountCents) return "amount_mismatch";
  return "activate";
}

/** Only same-site dashboard paths are accepted as a return address after Checkout. */
export function safeReturnPath(path: string | null | undefined, fallback: string): string {
  if (!path) return fallback;
  return /^\/dashboard(\/[A-Za-z0-9_\-/]*)?(\?[A-Za-z0-9_=&\-]*)?$/.test(path) && !path.includes("//") ? path : fallback;
}
