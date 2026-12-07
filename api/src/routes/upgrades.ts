import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { db } from "../db/index.js";
import { entitlements, users } from "../db/schema.js";
import { env } from "../env.js";
import { loadOwnedEvent } from "../lib/ownership.js";
import { hostIdentity } from "../lib/testMode/index.js";
import { chargeCents, isUndeliverableEmail } from "../lib/testMode/policy.js";
import { activeEntitlements, guestCap, paidUpgradesOn } from "../lib/upgrades/access.js";
import {
  hasEntitlement,
  PANDA_FESTIVAL_PER_DAY,
  PANDA_FREE_PER_DAY,
  safeReturnPath,
  UPGRADE_KINDS,
  UPGRADE_LABELS,
  upgradePriceCents,
  type UpgradeKind,
} from "../lib/upgrades/policy.js";
import { createUpgradeCheckoutSession, upgradesStripeConfigured } from "../lib/upgrades/stripe.js";

// Paid upgrades, Phase 1 (lib/upgrades). Off unless PAID_UPGRADES is on for
// the caller (on | admins): every route here answers 404 otherwise. Only the
// signed webhook (POST /webhooks/stripe, routes/videoInvites.ts) activates a
// purchase; these routes create the pending row and its Checkout session.

function prices(): Record<UpgradeKind, number> {
  return {
    festival_pack: upgradePriceCents("festival_pack", process.env.UPGRADE_PRICE_FESTIVAL_PACK_CENTS),
    event_upgrade: upgradePriceCents("event_upgrade", process.env.UPGRADE_PRICE_EVENT_CENTS),
    yearly: upgradePriceCents("yearly", process.env.UPGRADE_PRICE_YEARLY_CENTS),
  };
}

const checkoutBody = z.object({
  kind: z.enum(UPGRADE_KINDS),
  eventId: z.string().uuid().nullish(),
  // Where Checkout sends the host back (dashboard paths only).
  returnPath: z.string().max(200).nullish(),
});

export async function upgradeRoutes(app: FastifyInstance) {
  app.register(async (host) => {
    host.addHook("onRequest", requireAuth);
    host.addHook("onRequest", async (req, reply) => {
      if (!req.userId) return;
      if (!(await paidUpgradesOn(req.userId))) return reply.code(404).send({ error: "not_found" });
    });

    // Prices (50 cents in test mode), the free limits, and what the host owns now.
    host.get("/upgrades", async (req) => {
      const { testMode } = await hostIdentity(req.userId!);
      const real = prices();
      const now = new Date();
      const rows = await db
        .select()
        .from(entitlements)
        .where(and(eq(entitlements.hostId, req.userId!), eq(entitlements.status, "active")))
        .orderBy(desc(entitlements.createdAt));
      const current = rows.filter((r) => hasEntitlement([r], r.kind as UpgradeKind, r.eventId, now));
      return {
        available: upgradesStripeConfigured(),
        testMode,
        prices: {
          festival_pack: chargeCents(real.festival_pack, testMode),
          event_upgrade: chargeCents(real.event_upgrade, testMode),
          yearly: chargeCents(real.yearly, testMode),
        },
        freeGuestCap: guestCap(),
        pandaPerDay: { free: PANDA_FREE_PER_DAY, festivalPack: PANDA_FESTIVAL_PER_DAY },
        entitlements: current.map((r) => ({
          id: r.id,
          kind: r.kind,
          eventId: r.eventId,
          startsAt: r.startsAt,
          endsAt: r.endsAt,
          testMode: r.testMode,
        })),
      };
    });

    host.post("/upgrades/checkout", { schema: { body: checkoutBody } }, async (req, reply) => {
      const body = req.body as z.infer<typeof checkoutBody>;
      if (!upgradesStripeConfigured()) return reply.code(503).send({ error: "upgrades_unavailable" });

      let eventId: string | null = null;
      if (body.kind === "event_upgrade") {
        if (!body.eventId) return reply.code(400).send({ error: "event_required" });
        // Owner only: a co-host never buys for someone else's event.
        const event = await loadOwnedEvent(body.eventId, req.userId!, reply);
        if (!event) return;
        eventId = event.id;
        if (hasEntitlement(await activeEntitlements(req.userId!), "event_upgrade", eventId, new Date())) {
          return reply.code(409).send({ error: "already_upgraded" });
        }
      }

      const [me] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.userId!)).limit(1);
      if (!me) return reply.code(401).send({ error: "not_authenticated" });

      // Admin testing as host / test host: 50 cents, tagged test_mode=1, never revenue.
      const identity = await hostIdentity(req.userId!);
      const amount = chargeCents(prices()[body.kind], identity.testMode);
      const [row] = await db
        .insert(entitlements)
        .values({ hostId: req.userId!, kind: body.kind, eventId, amountCents: amount, testMode: identity.testMode })
        .returning();

      const fallback = eventId ? `/dashboard/events/${eventId}?tab=guests` : "/dashboard/quick";
      const back = `${env.WEB_ORIGIN}${safeReturnPath(body.returnPath, fallback)}`;
      const sep = back.includes("?") ? "&" : "?";
      try {
        const session = await createUpgradeCheckoutSession({
          entitlementId: row.id,
          kind: body.kind,
          eventId,
          hostEmail: isUndeliverableEmail(me.email) ? null : me.email,
          amountCents: amount,
          testMode: identity.testMode,
          productName: UPGRADE_LABELS[body.kind],
          successUrl: `${back}${sep}upgrade=paid`,
          cancelUrl: `${back}${sep}upgrade=cancelled`,
        });
        await db.update(entitlements).set({ stripeSessionId: session.id }).where(eq(entitlements.id, row.id));
        return { checkoutUrl: session.url };
      } catch (err) {
        req.log.error(err);
        await db.delete(entitlements).where(and(eq(entitlements.id, row.id), eq(entitlements.status, "pending")));
        return reply.code(502).send({ error: "checkout_failed" });
      }
    });
  });
}
