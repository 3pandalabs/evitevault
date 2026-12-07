import { and, eq } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { db } from "../../db/index.js";
import { entitlements } from "../../db/schema.js";
import { activeEntitlements } from "./access.js";
import { decideUpgradePaid, entitlementWindow, type UpgradeKind, type UpgradeWebhookAction } from "./policy.js";

/**
 * Applies a routed upgrade webhook. Idempotent: Stripe retries, and completed
 * + async_payment_succeeded can both arrive; every write is conditional on the
 * row still being `pending`, so a second delivery changes nothing.
 */
export async function applyUpgradeEvent(
  action: Exclude<UpgradeWebhookAction, { kind: "none" }>,
  log: FastifyBaseLogger,
): Promise<"activated" | "already" | "dropped" | "not_found" | "amount_mismatch"> {
  const [row] = await db.select().from(entitlements).where(eq(entitlements.id, action.entitlementId)).limit(1);
  if (!row) return "not_found";

  if (action.kind === "upgrade_expired") {
    // Abandoned checkout: the pending row is just noise, nothing was bought.
    const gone = await db
      .delete(entitlements)
      .where(and(eq(entitlements.id, row.id), eq(entitlements.status, "pending")))
      .returning({ id: entitlements.id });
    return gone.length ? "dropped" : "already";
  }

  const decision = decideUpgradePaid(row, action.amountTotal);
  if (decision === "already") return "already";
  if (decision === "amount_mismatch") {
    log.error({ entitlementId: row.id, amountTotal: action.amountTotal }, "upgrade amount mismatch");
    return "amount_mismatch";
  }

  const now = new Date();
  const window = entitlementWindow(await activeEntitlements(row.hostId), row.kind as UpgradeKind, now);
  const updated = await db
    .update(entitlements)
    .set({
      status: "active",
      startsAt: window.startsAt,
      endsAt: window.endsAt,
      stripeSessionId: action.sessionId,
      stripePaymentIntent: action.paymentIntent,
    })
    .where(and(eq(entitlements.id, row.id), eq(entitlements.status, "pending")))
    .returning({ id: entitlements.id });
  if (updated.length) log.info({ entitlementId: row.id, kind: row.kind }, "upgrade activated");
  return updated.length ? "activated" : "already";
}
