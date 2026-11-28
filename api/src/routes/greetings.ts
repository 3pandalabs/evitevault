import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { db } from "../db/index.js";
import { eventTemplates, greetings } from "../db/schema.js";
import { buildGreetingEmail } from "../lib/emails/greeting.js";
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
} from "../plugins/r2.js";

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
      })
      .from(greetings)
      .where(eq(greetings.hostId, req.userId!))
      .orderBy(desc(greetings.createdAt));

    return { greetings: rows };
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

      const messages = body.recipients.map((r) =>
        buildGreetingEmail({
          to: r.email,
          title: subject,
          message,
          fromName: greeting.hostDisplayName,
          image: body.image ?? undefined,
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
        const byEmail = new Map(sentRecipients.map((r) => [r.email.toLowerCase(), r]));
        const sentAt = new Date().toISOString();
        for (const r of body.recipients) {
          byEmail.set(r.email.toLowerCase(), { email: r.email, name: r.name ?? null, sentAt });
        }
        sentRecipients = Array.from(byEmail.values());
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

      await db.delete(greetings).where(eq(greetings.id, greetingId));
      // Take the uploaded photo with it — best-effort, the row is already gone.
      await deleteGreetingObjects(greetingId).catch(() => {});
      return reply.code(204).send();
    },
  );
}
