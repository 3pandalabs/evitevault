import { and, eq, gt, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { verifySecret } from "../auth/password.js";
import { db } from "../db/index.js";
import {
  eventTemplates,
  events,
  gifts,
  greetings,
  hostAddresses,
  passwordResetTokens,
  sessions,
  users,
} from "../db/schema.js";
import { rateLimiter } from "../lib/rateLimit.js";
import { addressFieldsSchema, fromBody, normalizeUsAddress } from "../lib/print/address.js";
import { deleteEventObjects, deleteGreetingObjects, deletePandaVideoObjects, deleteQuickCardObjects } from "../plugins/r2.js";

// Self-serve account deletion (the web's /delete-account page).
//
// What goes, and how:
//   - users row → sessions, password_reset_tokens, host templates
//     (event_templates.created_by) and events all reference it ON DELETE
//     CASCADE;
//   - events → guests, rsvp_log, guestbook_posts, announcements and
//     event_views all reference events ON DELETE CASCADE.
// The deletes below are nevertheless spelled out child-first inside one
// transaction, so the route does not silently start leaving rows behind if a
// future FK is added without a cascade — it fails loudly instead, and rolls
// back whole.
//
// R2 objects are removed after the commit and best-effort: the rows are the
// thing that must be atomic, and a bucket hiccup must not resurrect an account
// the host has asked us to delete. A leftover object is unreachable anyway —
// every read is a presigned URL minted for an event that no longer exists.

// Per account, so a stolen access token cannot be used to brute-force the
// password confirmation.
const attempts = rateLimiter(5, 15 * 60_000);

const hostAddressBody = z.object({
  name: z.string().max(200).nullish(),
  ...addressFieldsSchema,
});

function toHostAddressView(row: typeof hostAddresses.$inferSelect | undefined) {
  if (!row) return { address: null };
  return {
    address: {
      name: row.name,
      addressLine1: row.line1,
      addressLine2: row.line2,
      city: row.city,
      region: row.region,
      postalCode: row.postalCode,
      country: row.country,
      updatedAt: row.updatedAt,
    },
  };
}

export async function accountRoutes(app: FastifyInstance) {
  // The host's own postal address (printed cards, migration 0025): where
  // ship-to-host orders go. Only ever the caller's own row.
  app.get("/me/address", { preHandler: requireAuth }, async (req) => {
    const [row] = await db.select().from(hostAddresses).where(eq(hostAddresses.userId, req.userId!)).limit(1);
    return toHostAddressView(row);
  });

  // All blank = delete it. Otherwise a name and a complete US address.
  app.put(
    "/me/address",
    { preHandler: requireAuth, schema: { body: hostAddressBody } },
    async (req, reply) => {
      const me = req.userId!;
      const body = req.body as z.infer<typeof hostAddressBody>;
      const r = normalizeUsAddress(fromBody(body));
      if (!r.ok) return reply.code(400).send({ error: r.error });
      if (!r.address) {
        await db.delete(hostAddresses).where(eq(hostAddresses.userId, me));
        return { address: null };
      }
      const name = (body.name ?? "").replace(/\s+/g, " ").trim();
      if (!name) return reply.code(400).send({ error: "name_required" });
      const values = {
        name,
        line1: r.address.line1,
        line2: r.address.line2,
        city: r.address.city,
        region: r.address.region,
        postalCode: r.address.postalCode,
        country: r.address.country,
        updatedAt: new Date(),
      };
      const [row] = await db
        .insert(hostAddresses)
        .values({ userId: me, ...values })
        .onConflictDoUpdate({ target: hostAddresses.userId, set: values })
        .returning();
      return toHostAddressView(row);
    },
  );

  app.post(
    "/me/delete",
    {
      preHandler: requireAuth,
      schema: { body: z.object({ password: z.string().min(1).max(200) }) },
    },
    async (req, reply) => {
      const me = req.userId!;
      const { password } = req.body as { password: string };

      if (!attempts(me)) return reply.code(429).send({ error: "rate_limited" });

      const [user] = await db
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, me))
        .limit(1);
      // The access token outlives the account by up to 15 minutes.
      if (!user) return reply.code(401).send({ error: "not_authenticated" });

      if (!(await verifySecret(password, user.passwordHash))) {
        return reply.code(403).send({ error: "wrong_password" });
      }

      // Cash gifts: we are liable for refunds and chargebacks on gifts paid to
      // this host, and a card dispute can arrive up to 120 days later. Deleting
      // the account would delete the gift records we need to answer it, so a
      // host with a live (not test) gift paid in the last 120 days, or one
      // still disputed, deletes after that window (support can help sooner).
      const [recent] = await db
        .select({ id: gifts.id })
        .from(gifts)
        .where(
          and(
            eq(gifts.hostId, me),
            eq(gifts.testMode, false),
            or(
              eq(gifts.status, "disputed"),
              and(eq(gifts.status, "paid"), gt(gifts.paidAt, new Date(Date.now() - 120 * 24 * 60 * 60 * 1000))),
            ),
          ),
        )
        .limit(1);
      if (recent) return reply.code(409).send({ error: "recent_gifts" });

      const { eventIds, greetingIds } = await db.transaction(async (tx) => {
        const owned = await tx
          .delete(events)
          .where(eq(events.hostId, me))
          .returning({ id: events.id });
        // Explicit (greetings would cascade on the users delete anyway) so we
        // capture the ids and can sweep their photos from the bucket after.
        const ownedGreetings = await tx
          .delete(greetings)
          .where(eq(greetings.hostId, me))
          .returning({ id: greetings.id });
        await tx.delete(eventTemplates).where(eq(eventTemplates.createdBy, me));
        await tx.delete(hostAddresses).where(eq(hostAddresses.userId, me));
        await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, me));
        await tx.delete(sessions).where(eq(sessions.userId, me));
        await tx.delete(users).where(eq(users.id, me));
        return { eventIds: owned.map((e) => e.id), greetingIds: ownedGreetings.map((g) => g.id) };
      });

      req.log.info(
        { userId: me, events: eventIds.length, greetings: greetingIds.length },
        "account deleted",
      );

      // After the commit, and not awaited by the response: a host with many
      // events should not sit watching a spinner while the bucket is swept.
      void (async () => {
        let objects = 0;
        for (const id of eventIds) {
          try {
            objects += await deleteEventObjects(id);
          } catch (err) {
            req.log.warn({ eventId: id, err: String(err) }, "R2 cleanup failed after account deletion");
          }
        }
        for (const id of greetingIds) {
          try {
            objects += await deleteGreetingObjects(id);
          } catch (err) {
            req.log.warn({ greetingId: id, err: String(err) }, "R2 cleanup failed after account deletion");
          }
        }
        // Panda video exports live under the host's own prefix (rows cascade
        // with the user; the bucket needs this sweep).
        try {
          objects += await deletePandaVideoObjects(me);
        } catch (err) {
          req.log.warn({ err: String(err) }, "R2 panda video cleanup failed after account deletion");
        }
        // Quick share animated card MP4s (no greeting row to hang them on).
        try {
          objects += await deleteQuickCardObjects(me);
        } catch (err) {
          req.log.warn({ err: String(err) }, "R2 quick card cleanup failed after account deletion");
        }
        req.log.info({ userId: me, objects }, "R2 cleanup after account deletion finished");
      })();

      return reply.code(204).send();
    },
  );
}
