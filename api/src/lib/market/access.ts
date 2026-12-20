import { eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { users } from "../../db/schema.js";
import { asMarket, freeOnlyMarket, type Market } from "./policy.js";

/** The account's market (users.market); an unknown user counts as the default. */
export async function userMarket(userId: string): Promise<Market> {
  const [row] = await db.select({ market: users.market }).from(users).where(eq(users.id, userId)).limit(1);
  return asMarket(row?.market);
}

/**
 * Whether this account (always pass the EVENT OWNER for event-scoped checks)
 * is in a free-only market: every paid access check answers "off" for it.
 */
export async function freeOnlyUser(userId: string): Promise<boolean> {
  return freeOnlyMarket(await userMarket(userId));
}
