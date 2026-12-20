import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { loadOwnedGreeting } from "../lib/ownership.js";
import { loadManagedEvent } from "../lib/eventAccess.js";
import {
  coverImageKey,
  eventIdForKey,
  extForType,
  greetingIdForKey,
  isAllowedImageType,
  isAnimatedBgKey,
  ownCardKey,
  presignDownload,
  presignUpload,
  shareCardKey,
} from "../plugins/r2.js";

export async function storageRoutes(app: FastifyInstance) {
  app.addHook("onRequest", requireAuth);

  // The key is generated server-side from the event id, never accepted from
  // the client — a client-supplied key is a write primitive over the whole
  // bucket, no matter how carefully it is validated afterwards.
  app.post(
    "/events/:eventId/cover/presign-upload",
    {
      schema: {
        params: z.object({ eventId: z.string().uuid() }),
        body: z.object({ contentType: z.string().max(100) }),
      },
    },
    async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      const { contentType } = req.body as { contentType: string };
      if (!(await loadManagedEvent(eventId, req.userId!, reply))) return;

      if (!isAllowedImageType(contentType)) {
        return reply.code(400).send({ error: "unsupported_content_type" });
      }

      const key = coverImageKey(eventId, extForType(contentType));
      return { key, uploadUrl: await presignUpload(key, contentType) };
    },
  );

  // The flattened card the designer renders in the browser. Same shape as the
  // cover presign above and deliberately so — the bytes go straight from the
  // canvas to R2 without passing through Fastify, which is what keeps a 3MB
  // export off the API's event loop.
  app.post(
    "/events/:eventId/card/presign-upload",
    {
      schema: {
        params: z.object({ eventId: z.string().uuid() }),
        body: z.object({ contentType: z.string().max(100) }),
      },
    },
    async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      const { contentType } = req.body as { contentType: string };
      if (!(await loadManagedEvent(eventId, req.userId!, reply))) return;

      if (!isAllowedImageType(contentType)) {
        return reply.code(400).send({ error: "unsupported_content_type" });
      }

      const key = shareCardKey(eventId, extForType(contentType));
      return { key, uploadUrl: await presignUpload(key, contentType) };
    },
  );

  // "Upload your own card": the host's finished artwork, kept as uploaded so
  // the layout around it can change later without re-uploading. Same shape and
  // same checks as the card presign above; the key only becomes the event's
  // own card when a PATCH stores it in themeOverrides.ownCard.
  app.post(
    "/events/:eventId/own-card/presign-upload",
    {
      schema: {
        params: z.object({ eventId: z.string().uuid() }),
        body: z.object({ contentType: z.string().max(100) }),
      },
    },
    async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      const { contentType } = req.body as { contentType: string };
      if (!(await loadManagedEvent(eventId, req.userId!, reply))) return;

      if (!isAllowedImageType(contentType)) {
        return reply.code(400).send({ error: "unsupported_content_type" });
      }

      const key = ownCardKey(eventId, extForType(contentType));
      return { key, uploadUrl: await presignUpload(key, contentType) };
    },
  );

  // Reading is authorized by the key's owning-resource prefix, so a host can
  // only mint a download URL for objects under an event or greeting they own.
  app.post(
    "/storage/presign-download",
    { schema: { body: z.object({ key: z.string().min(1).max(300) }) } },
    async (req, reply) => {
      const { key } = req.body as { key: string };

      const eventId = eventIdForKey(key);
      if (eventId) {
        if (!(await loadManagedEvent(eventId, req.userId!, reply))) return;
        return { url: await presignDownload(key) };
      }

      const greetingId = greetingIdForKey(key);
      if (greetingId) {
        if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;
        return { url: await presignDownload(key) };
      }

      // A shared template asset (an animated background), not any one host's
      // data — any signed-in host may read it, no ownership check needed.
      if (isAnimatedBgKey(key)) {
        return { url: await presignDownload(key) };
      }

      return reply.code(400).send({ error: "invalid_key" });
    },
  );
}
