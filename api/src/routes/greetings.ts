import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { db } from "../db/index.js";
import { eventTemplates, greetings, printOrders, scheduledSends } from "../db/schema.js";
import { buildGreetingEmail } from "../lib/emails/greeting.js";
import { mergeSentRecipients } from "../lib/greetingRecipients.js";
import { greetingViewUrl } from "../lib/greetingViewLink.js";
import { greetingPrintBadges } from "../lib/print/greetingStatus.js";
import { mailerConfigured } from "../lib/mailer.js";
import { sendGuestMail } from "../lib/testMode/index.js";
import { loadOwnedGreeting } from "../lib/ownership.js";
import { themeOverridesSchema } from "../lib/theme.js";
import {
  deleteGreetingObjects,
  deleteObject,
  extForType,
  greetingIdForKey,
  greetingPhotoKey,
  isAllowedImageType,
  presignDownload,
  presignUpload,
  putObject,
  scheduledSendKey,
} from "../plugins/r2.js";

// One pending or completed scheduled send, shaped for the host UI. Never leaks
// the R2 key — the browser doesn't need it.
function serializeScheduled(row: typeof scheduledSends.$inferSelect) {
  return {
    id: row.id,
    scheduledAt: row.scheduledAt.toISOString(),
    recipients: row.recipients,
    recipientCount: row.recipients.length,
    status: row.status,
    hasImage: Boolean(row.imageKey),
    createdAt: row.createdAt.toISOString(),
  };
}

// A greeting is the event model with everything guest-facing removed: just a
// title, a message, who it's from, and a chosen design. No timing, location,
// RSVP config, slug or status — see the table comment in db/schema.ts.
const greetingBody = z.object({
  title: z.string().min(1).max(200),
  message: z.string().max(5000).nullish(),
  hostDisplayName: z.string().max(120).nullish(),
  occasion: z.string().max(60).nullish(),
  templateId: z.string().uuid().nullish(),
  themeOverrides: themeOverridesSchema.nullish(),
});

// Patch can also set the uploaded photo's R2 key (or clear it with null). It is
// not on the create body: the key is scoped to the greeting's id, which doesn't
// exist until after creation — the same "upload after it exists" rule as events.
const greetingPatch = greetingBody.partial().extend({
  photoKey: z.string().max(300).nullish(),
});

export async function greetingRoutes(app: FastifyInstance) {
  app.addHook("onRequest", requireAuth);

  // --- list -----------------------------------------------------------------
  // No joins or tallies, unlike /events — a greeting has no children to count.
  app.get("/greetings", async (req) => {
    const rows = await db
      .select({
        id: greetings.id,
        title: greetings.title,
        message: greetings.message,
        hostDisplayName: greetings.hostDisplayName,
        occasion: greetings.occasion,
        templateId: greetings.templateId,
        createdAt: greetings.createdAt,
        updatedAt: greetings.updatedAt,
        // Status on each card in the list: emailed to how many, and the
        // newest paid print order (lib/print/greetingStatus.ts).
        sentCount: sql<number>`coalesce(jsonb_array_length(${greetings.sentRecipients}), 0)`.mapWith(Number),
      })
      .from(greetings)
      .where(eq(greetings.hostId, req.userId!))
      .orderBy(desc(greetings.createdAt));

    const ids = rows.map((r) => r.id);
    const orders = ids.length
      ? await db
          .select({
            id: printOrders.id,
            greetingId: printOrders.greetingId,
            parentOrderId: printOrders.parentOrderId,
            status: printOrders.status,
            refundNeeded: printOrders.refundNeeded,
            quantity: printOrders.quantity,
            mode: printOrders.deliveryMode,
            sendDate: printOrders.sendDate,
            createdAt: printOrders.createdAt,
          })
          .from(printOrders)
          .where(and(eq(printOrders.hostId, req.userId!), inArray(printOrders.greetingId, ids), isNotNull(printOrders.paidAt)))
      : [];
    const badges = greetingPrintBadges(orders);
    return { greetings: rows.map((r) => ({ ...r, print: badges.get(r.id) ?? null })) };
  });

  // --- create ---------------------------------------------------------------
  app.post("/greetings", { schema: { body: greetingBody } }, async (req, reply) => {
    const body = req.body as z.infer<typeof greetingBody>;

    if (body.templateId) {
      const [tpl] = await db
        .select({ id: eventTemplates.id })
        .from(eventTemplates)
        .where(eq(eventTemplates.id, body.templateId))
        .limit(1);
      if (!tpl) return reply.code(400).send({ error: "unknown_template" });
    }

    const [created] = await db
      .insert(greetings)
      .values({ ...body, hostId: req.userId! })
      .returning();

    return reply.code(201).send(created);
  });

  // --- read -----------------------------------------------------------------
  app.get(
    "/greetings/:greetingId",
    { schema: { params: z.object({ greetingId: z.string().uuid() }) } },
    async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      const greeting = await loadOwnedGreeting(greetingId, req.userId!, reply);
      if (!greeting) return;
      // The bucket is private, so hand the browser a short-lived read URL for
      // the photo rather than the key it can't fetch directly.
      const photoUrl = greeting.photoKey ? await presignDownload(greeting.photoKey) : null;
      return { ...greeting, photoUrl };
    },
  );

  // --- update ---------------------------------------------------------------
  app.patch(
    "/greetings/:greetingId",
    { schema: { params: z.object({ greetingId: z.string().uuid() }), body: greetingPatch } },
    async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      const body = req.body as z.infer<typeof greetingPatch>;

      const greeting = await loadOwnedGreeting(greetingId, req.userId!, reply);
      if (!greeting) return;

      if (body.templateId) {
        const [tpl] = await db
          .select({ id: eventTemplates.id })
          .from(eventTemplates)
          .where(eq(eventTemplates.id, body.templateId))
          .limit(1);
        if (!tpl) return reply.code(400).send({ error: "unknown_template" });
      }

      // A photo key must sit under this greeting's own prefix — the client
      // can't point the greeting at another greeting's (or anyone's) object.
      // null is allowed: it clears the photo.
      if (body.photoKey && greetingIdForKey(body.photoKey) !== greetingId) {
        return reply.code(400).send({ error: "invalid_photo_key" });
      }

      const [updated] = await db
        .update(greetings)
        .set({ ...body, updatedAt: new Date() })
        .where(and(eq(greetings.id, greetingId), eq(greetings.hostId, req.userId!)))
        .returning();

      // When the photo was replaced or cleared, drop the object it pointed at so
      // a swapped-out photo doesn't linger in the bucket. Best-effort.
      if (body.photoKey !== undefined && greeting.photoKey && greeting.photoKey !== body.photoKey) {
        await deleteObject(greeting.photoKey).catch(() => {});
      }

      const photoUrl = updated.photoKey ? await presignDownload(updated.photoKey) : null;
      return { ...updated, photoUrl };
    },
  );

  // --- send -----------------------------------------------------------------
  // Email the greeting to a raw list of addresses. Greetings have no guests
  // table and no RSVP, so recipients are not stored — this is a one-shot send,
  // deliberately the small version of the event announcement flow. The card
  // image is rendered in the browser and inlined per message.
  const sendBody = z.object({
    recipients: z
      .array(z.object({ email: z.string().email().max(320), name: z.string().max(120).nullish() }))
      .min(1)
      .max(200),
    // Base64 card image + its mime type. Optional: a text-only greeting sends.
    image: z
      .object({
        content: z.string().max(10_000_000),
        // GIF so an animated card actually animates in the recipient's inbox —
        // a flattened PNG/JPG of an animated card loses the motion the host
        // chose. The browser builds the GIF and sends it inline.
        type: z.enum(["image/png", "image/jpeg", "image/gif"]),
      })
      .nullish(),
    // Override the card title as the subject / the saved message as the body.
    subject: z.string().max(200).nullish(),
    message: z.string().max(5000).nullish(),
  });

  app.post(
    "/greetings/:greetingId/send",
    {
      // A base64 card image is a few hundred KB; the default 1 MB body limit
      // would reject the send. No R2 round trip — the browser already rendered
      // the card, so it rides along with the request.
      bodyLimit: 10 * 1024 * 1024,
      schema: { params: z.object({ greetingId: z.string().uuid() }), body: sendBody },
    },
    async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      const body = req.body as z.infer<typeof sendBody>;

      const greeting = await loadOwnedGreeting(greetingId, req.userId!, reply);
      if (!greeting) return;

      const subject = body.subject?.trim() || greeting.title;
      const message = body.message?.trim() ?? greeting.message ?? null;
      const viewUrl = await greetingViewUrl(greetingId, greeting.templateId, greeting.themeOverrides);

      const messages = body.recipients.map((r) =>
        buildGreetingEmail({
          to: r.email,
          title: subject,
          message,
          fromName: greeting.hostDisplayName,
          image: body.image ?? undefined,
          viewUrl,
        }),
      );

      // Guest mail: suppressed in test mode except to the admin (lib/testMode).
      const result = await sendGuestMail(greeting.hostId, messages, (m) => req.log.info({ greetingId }, m));

      // Record who the card was sent to, appending to whatever is already on
      // the greeting. Deduped by lowercased email, newest send time kept, so
      // sending the same card to new people grows the list rather than
      // replacing it. Only when the mailer actually ran — with no mailer
      // nothing left, so nothing is recorded.
      let sentRecipients = greeting.sentRecipients ?? [];
      if (mailerConfigured()) {
        sentRecipients = mergeSentRecipients(sentRecipients, body.recipients);
        await db
          .update(greetings)
          .set({ sentRecipients, updatedAt: new Date() })
          .where(and(eq(greetings.id, greetingId), eq(greetings.hostId, greeting.hostId)));
      }

      return reply.code(201).send({
        recipientCount: body.recipients.length,
        delivered: result.delivered,
        failed: result.failed,
        skipped: result.skipped,
        testSuppressed: result.testSuppressed,
        emailConfigured: mailerConfigured(),
        sentRecipients,
      });
    },
  );

  // --- schedule ("send later") ----------------------------------------------
  // Queue the same email the immediate send delivers, for a future time. The
  // card is rendered in the browser and rides along as base64 (as with the
  // immediate send); here it is frozen into R2 because the job that sends it
  // later cannot re-render a canvas. The interval job (jobs/scheduledSends.ts)
  // dispatches due rows.
  const scheduleBody = z.object({
    recipients: z
      .array(z.object({ email: z.string().email().max(320), name: z.string().max(120).nullish() }))
      .min(1)
      .max(200),
    image: z
      .object({
        content: z.string().max(10_000_000),
        type: z.enum(["image/png", "image/jpeg", "image/gif"]),
      })
      .nullish(),
    subject: z.string().max(200).nullish(),
    message: z.string().max(5000).nullish(),
    scheduledAt: z.string().datetime(),
  });

  app.post(
    "/greetings/:greetingId/schedule",
    {
      bodyLimit: 10 * 1024 * 1024,
      schema: { params: z.object({ greetingId: z.string().uuid() }), body: scheduleBody },
    },
    async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      const body = req.body as z.infer<typeof scheduleBody>;

      const greeting = await loadOwnedGreeting(greetingId, req.userId!, reply);
      if (!greeting) return;

      const when = new Date(body.scheduledAt);
      // At least a minute out (so the job has a tick to catch it) and within a
      // year (a far-future row is almost always a mistake, and it would pin the
      // card image in R2 indefinitely).
      if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now() + 60_000) {
        return reply.code(400).send({ error: "schedule_in_past" });
      }
      if (when.getTime() > Date.now() + 365 * 24 * 60 * 60 * 1000) {
        return reply.code(400).send({ error: "schedule_too_far" });
      }

      let imageKey: string | null = null;
      let imageType: string | null = null;
      if (body.image) {
        const ext =
          body.image.type === "image/gif" ? "gif" : body.image.type === "image/png" ? "png" : "jpg";
        imageKey = scheduledSendKey(greetingId, ext);
        imageType = body.image.type;
        await putObject(imageKey, Buffer.from(body.image.content, "base64"), imageType);
      }

      const [row] = await db
        .insert(scheduledSends)
        .values({
          hostId: greeting.hostId,
          greetingId,
          recipients: body.recipients.map((r) => ({ email: r.email, name: r.name ?? null })),
          subject: body.subject?.trim() || null,
          message: body.message?.trim() ?? null,
          imageKey,
          imageType,
          scheduledAt: when,
        })
        .returning();

      return reply.code(201).send(serializeScheduled(row));
    },
  );

  // Pending scheduled sends for this greeting, soonest first.
  app.get(
    "/greetings/:greetingId/scheduled",
    { schema: { params: z.object({ greetingId: z.string().uuid() }) } },
    async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;

      const rows = await db
        .select()
        .from(scheduledSends)
        .where(and(eq(scheduledSends.greetingId, greetingId), eq(scheduledSends.status, "pending")))
        .orderBy(asc(scheduledSends.scheduledAt));

      return { scheduled: rows.map(serializeScheduled) };
    },
  );

  // Cancel a pending scheduled send and drop its stored card image. Only while
  // it is still pending — one already sent or in flight can't be unsent.
  app.delete(
    "/greetings/:greetingId/scheduled/:sendId",
    {
      schema: {
        params: z.object({ greetingId: z.string().uuid(), sendId: z.string().uuid() }),
      },
    },
    async (req, reply) => {
      const { greetingId, sendId } = req.params as { greetingId: string; sendId: string };
      if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;

      const [row] = await db
        .select()
        .from(scheduledSends)
        .where(and(eq(scheduledSends.id, sendId), eq(scheduledSends.greetingId, greetingId)))
        .limit(1);
      if (!row) return reply.code(404).send({ error: "not_found" });
      if (row.status !== "pending") return reply.code(409).send({ error: "not_cancelable" });

      await db.delete(scheduledSends).where(eq(scheduledSends.id, sendId));
      if (row.imageKey) await deleteObject(row.imageKey).catch(() => {});
      return reply.code(204).send();
    },
  );

  // --- photo upload ---------------------------------------------------------
  // Mint a presigned PUT so the browser uploads the photo straight to R2,
  // bytes never crossing the API. The key is generated server-side from the
  // greeting id — never accepted from the client — then stored via PATCH.
  app.post(
    "/greetings/:greetingId/photo/presign-upload",
    {
      schema: {
        params: z.object({ greetingId: z.string().uuid() }),
        body: z.object({ contentType: z.string().max(100) }),
      },
    },
    async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      const { contentType } = req.body as { contentType: string };
      if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;

      if (!isAllowedImageType(contentType)) {
        return reply.code(400).send({ error: "unsupported_content_type" });
      }

      const key = greetingPhotoKey(greetingId, extForType(contentType));
      return { key, uploadUrl: await presignUpload(key, contentType) };
    },
  );

  // --- delete ---------------------------------------------------------------
  app.delete(
    "/greetings/:greetingId",
    { schema: { params: z.object({ greetingId: z.string().uuid() }) } },
    async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      const greeting = await loadOwnedGreeting(greetingId, req.userId!, reply);
      if (!greeting) return;

      // Holiday cards: the print PDFs live under this greeting's prefix and are
      // swept below. While an order has not reached the provider yet, keep them.
      const [busy] = await db
        .select({ id: printOrders.id })
        .from(printOrders)
        .where(and(eq(printOrders.greetingId, greetingId), inArray(printOrders.status, ["pending_payment", "paid", "submitting"])))
        .limit(1);
      if (busy) return reply.code(409).send({ error: "print_order_in_progress" });

      await db.delete(greetings).where(eq(greetings.id, greetingId));
      // Take the uploaded photo with it — best-effort, the row is already gone.
      await deleteGreetingObjects(greetingId).catch(() => {});
      return reply.code(204).send();
    },
  );
}
