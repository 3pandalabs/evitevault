// Which market an account is in (users.market, ISO-2, migration 0032), and
// what that market allows. Pure; the database lookup is in access.ts.
//
// India launches FREE ONLY (Anil, 2026-12-19): an IN account never sees or
// buys anything paid (video invite paid tiers, cash gifts, paid upgrades and
// their guest cap, printed / holiday cards, business cards). Every paid
// access check asks `freeOnlyMarket` for the EVENT OWNER's market.

export const SUPPORTED_MARKETS = ["US", "IN"] as const;
export type Market = (typeof SUPPORTED_MARKETS)[number];
export const DEFAULT_MARKET: Market = "US";

/** A supported market code (case/space-insensitive), or null. */
export function parseMarket(value: unknown): Market | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return (SUPPORTED_MARKETS as readonly string[]).includes(code) ? (code as Market) : null;
}

/**
 * The market for a new sign-up from Cloudflare's CF-IPCountry header. Only
 * India maps to IN today; every other country (and XX / T1 / missing) is US.
 */
export function marketFromCountry(header: string | string[] | undefined): Market {
  const raw = Array.isArray(header) ? header[0] : header;
  return parseMarket(raw) === "IN" ? "IN" : DEFAULT_MARKET;
}

/** A stored value as a market; anything unknown is treated as the default. */
export function asMarket(value: string | null | undefined): Market {
  return parseMarket(value) ?? DEFAULT_MARKET;
}

/** Markets where nothing paid is shown or sold. */
export function freeOnlyMarket(market: string | null | undefined): boolean {
  return asMarket(market) === "IN";
}

/**
 * /auth/me `features.payments`: may any purchase show at all? False in a
 * free-only market, or when no paid feature is visible to the account.
 */
export function paymentsVisible(market: string | null | undefined, paidFeatures: Record<string, boolean>): boolean {
  return !freeOnlyMarket(market) && Object.values(paidFeatures).some(Boolean);
}
