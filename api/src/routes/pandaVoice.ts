import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { db } from "../db/index.js";
import { pandaVideos, scheduledSends } from "../db/schema.js";
import { env } from "../env.js";
import { buildPandaVideoEmail } from "../lib/emails/pandaVideo.js";
import { mergeSentRecipients } from "../lib/greetingRecipients.js";
import { mailerConfigured } from "../lib/mailer.js";
import { sendGuestMail } from "../lib/testMode/index.js";
import { hostHas, paidUpgradesOn } from "../lib/upgrades/access.js";
import { PANDA_FREE_PER_DAY, pandaDailyCap } from "../lib/upgrades/policy.js";
import { ffmpegAvailable } from "../lib/videoInvites/compose.js";
import { CARD_TEXT_MAX, composeVoiceoverVideo, musicPath } from "../lib/pandaVoice/compose.js";
import { edgeTtsAvailable, pandaSpeak, PANDA_RATES, type PandaRate } from "../lib/pandaVoice/tts.js";
import { PANDA_MAX_CHARS, PANDA_VOICES, pandaVoiceId } from "../lib/pandaVoice/voices.js";
import {
  ANIMATED_BG_VARIANTS,
  getObjectBytes,
  PANDA_BG_SLUGS,
  PANDA_OCCASIONS,
  pandaVideoKey,
  pandaVideoPosterKey,
  pandaVideoResultKey,
  deleteObject,
  presignDownload,
  putObject,
} from "../plugins/r2.js";

// Panda voiceover maker: a host picks one of the category's panda clips,
// types the wishes to be read aloud, picks a free edge-tts voice, previews
// it, and exports an MP4 where the voice narrates over the looping clip with
// the category's music ducked underneath (lib/pandaVoice/*). Endpoint names
// and fields match the reference implementation (app.py) by agreement:
// GET /voices, POST /preview-voice, POST /make-video. card_text, rate and
// the saved public link are our additions on top.

// Exports cost a few seconds of ffmpeg CPU each and are free, so they are
// capped per host per UTC day (429 free_daily_limit), like free Simple
// video invites — generous for a host, boring for a loop. With PAID_UPGRADES
// on for the host and an active Festival pack the cap is 100/day (fair use,
// lib/upgrades); over that the error is `daily_limit`, not the free one, so
// the web doesn't offer a pack the host already has.
export { PANDA_FREE_PER_DAY };

const voiceBody = z.object({
  text: z.string().min(1).max(PANDA_MAX_CHARS),
  voice: z.string().max(40).default("female_en"),
  rate: z.enum(Object.keys(PANDA_RATES) as [PandaRate, ...PandaRate[]]).default("normal"),
});

const videoBody = voiceBody.extend({
  category: z.string().max(40),
  // One of the category's panda clips, with or without the .mp4 suffix.
  video: z.string().max(40),
  // Optional festival with its own clip set (PANDA_OCCASIONS); unknown = ignored.
  occasion: z.string().max(40).optional(),
  // Optional text written onto the video itself (narration covers the rest).
  card_text: z.string().max(CARD_TEXT_MAX).optional(),
  // The sender's own name (optional) — used by the share email's subject/sign-off.
  from_name: z.string().max(120).optional(),
  music_volume: z.number().min(0).max(1).default(0.15),
});

export async function pandaVoiceRoutes(app: FastifyInstance) {
  app.register(async (host) => {
    host.addHook("onRequest", requireAuth);

    host.get("/voices", async () => ({
      voices: Object.keys(PANDA_VOICES),
      max_chars: PANDA_MAX_CHARS,
      card_text_max: CARD_TEXT_MAX,
      available: edgeTtsAvailable(),
    }));

    // The host's saved exports, newest first — the "Your videos" list on the
    // maker page. Short-lived presigned URLs, same as every media read here.
    host.get("/panda-videos", async (req) => {
      const rows = await db
        .select()
        .from(pandaVideos)
        .where(eq(pandaVideos.hostId, req.userId!))
        .orderBy(desc(pandaVideos.createdAt))
        .limit(24);
      return {
        videos: await Promise.all(
          rows.map(async (r) => ({
            id: r.id,
            category: r.category,
            // The maker's own inputs, so a saved video can be reopened in the
            // form (Edit a draft / Resend a sent one) — all the host's own data.
            clip: r.clip,
            voice: r.voice,
            speakText: r.speakText,
            cardText: r.cardText,
            fromName: r.fromName,
            createdAt: r.createdAt,
            sentRecipients: r.sentRecipients ?? [],
            videoUrl: await presignDownload(r.videoKey),
          })),
        ),
      };
    });

    host.post("/preview-voice", { schema: { body: voiceBody } }, async (req, reply) => {
      const { text, voice, rate } = req.body as z.infer<typeof voiceBody>;
      const voiceId = pandaVoiceId(voice);
      if (!voiceId) return reply.code(400).send({ error: "unknown_voice" });
      if (!text.trim()) return reply.code(400).send({ error: "empty_text" });
      if (!edgeTtsAvailable()) return reply.code(503).send({ error: "voiceover_unavailable" });

      const mp3 = await pandaSpeak(voiceId, text, rate);
      return reply.type("audio/mpeg").send(mp3);
    });

    host.post("/make-video", { schema: { body: videoBody } }, async (req, reply) => {
      const { text, voice, rate, category, video, occasion, card_text, from_name, music_volume } = req.body as z.infer<typeof videoBody>;
      const voiceId = pandaVoiceId(voice);
      if (!voiceId) return reply.code(400).send({ error: "unknown_voice" });
      if (!text.trim()) return reply.code(400).send({ error: "empty_text" });
      if (!edgeTtsAvailable() || !ffmpegAvailable()) {
        return reply.code(503).send({ error: "voiceover_unavailable" });
      }

      // Only clips this app uploaded can be named — the key is built from an
      // allowlisted category and slug, never from raw caller strings.
      const cat = category.toLowerCase();
      const slug = video.toLowerCase().replace(/\.mp4$/, "");
      if (!ANIMATED_BG_VARIANTS[cat] || !PANDA_BG_SLUGS.includes(slug)) {
        return reply.code(404).send({ error: "video_not_found" });
      }

      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(pandaVideos)
        .where(and(eq(pandaVideos.hostId, req.userId!), gte(pandaVideos.createdAt, dayStart)));
      if (n >= PANDA_FREE_PER_DAY) {
        const pack = (await paidUpgradesOn(req.userId!)) && (await hostHas(req.userId!, "festival_pack"));
        if (!pack) return reply.code(429).send({ error: "free_daily_limit" });
        if (n >= pandaDailyCap(true)) return reply.code(429).send({ error: "daily_limit" });
      }

      const occ = occasion?.toLowerCase();
      const own = occ && PANDA_OCCASIONS.includes(occ)
        ? await getObjectBytes(pandaVideoKey(occ, slug)).catch(() => null)
        : null;
      const clip = own ?? (await getObjectBytes(pandaVideoKey(cat, slug)).catch(() => null));
      if (!clip) return reply.code(404).send({ error: "video_not_found" });

      const voiceBytes = await pandaSpeak(voiceId, text, rate);
      // No music file for the category -> voice only, by design.
      const music = await readFile(musicPath(cat)).catch(() => null);

      const { mp4, poster } = await composeVoiceoverVideo(clip, voiceBytes, music, music_volume, card_text);

      // Save the export so the host gets a shareable /p/<id> link alongside
      // the bytes. The id is the only credential for the public page (random
      // uuid — the same boundary as event slugs). A failed save still returns
      // the video: download must not break because R2 hiccuped.
      const id = randomUUID();
      try {
        await putObject(pandaVideoResultKey(req.userId!, id), mp4, "video/mp4");
        if (poster) await putObject(pandaVideoPosterKey(req.userId!, id), poster, "image/jpeg");
        await db.insert(pandaVideos).values({
          id,
          hostId: req.userId!,
          videoKey: pandaVideoResultKey(req.userId!, id),
          category: cat,
          clip: slug,
          voice,
          speakText: text,
          cardText: card_text || null,
          fromName: from_name?.trim() || null,
        });
        reply.header("x-panda-video-id", id);
      } catch (err) {
        req.log.warn({ err: String(err) }, "panda video save failed; export returned unsaved");
      }

      return reply.type("video/mp4").send(mp4);
    });

    // --- email ("send" / "send later"), mirroring the greeting card flow ----
    // The video already lives behind its public /p/<id> page, so the email is
    // just a message plus a watch button — nothing to render or freeze.

    const emailBody = z.object({
      recipients: z
        .array(z.object({ email: z.string().email().max(320), name: z.string().max(120).nullish() }))
        .min(1)
        .max(200),
      subject: z.string().max(200).nullish(),
      message: z.string().max(5000).nullish(),
    });

    const loadOwnVideo = async (id: string, hostId: string, reply: FastifyReply) => {
      if (!/^[0-9a-f-]{36}$/i.test(id)) {
        reply.code(404).send({ error: "not_found" });
        return null;
      }
      const [row] = await db
        .select()
        .from(pandaVideos)
        .where(and(eq(pandaVideos.id, id), eq(pandaVideos.hostId, hostId)))
        .limit(1);
      if (!row) {
        reply.code(404).send({ error: "not_found" });
        return null;
      }
      return row;
    };

    // The video's saved poster frame as an inline email thumbnail — fetched
    // once per send. Missing (older export, or the frame grab failed) just
    // falls back to the panda face.
    const loadPoster = (row: typeof pandaVideos.$inferSelect) =>
      getObjectBytes(pandaVideoPosterKey(row.hostId, row.id))
        .then((b) => ({ content: b.toString("base64"), type: "image/jpeg" }))
        .catch(() => null);

    const buildMessages = (
      row: typeof pandaVideos.$inferSelect,
      recipients: { email: string }[],
      message: string | null | undefined,
      poster: { content: string; type: string } | null,
    ) =>
      recipients.map((r) =>
        buildPandaVideoEmail({
          to: r.email,
          fromName: row.fromName,
          cardMessage: row.cardText,
          message: message?.trim() || null,
          viewUrl: `${env.WEB_ORIGIN}/p/${row.id}`,
          poster,
        }),
      );

    host.post(
      "/panda-videos/:id/send",
      { schema: { params: z.object({ id: z.string().uuid() }), body: emailBody } },
      async (req, reply) => {
        const { id } = req.params as { id: string };
        const body = req.body as z.infer<typeof emailBody>;
        const row = await loadOwnVideo(id, req.userId!, reply);
        if (!row) return;

        // Guest mail: suppressed in test mode except to the admin (lib/testMode).
        const poster = await loadPoster(row);
        const result = await sendGuestMail(
          row.hostId,
          buildMessages(row, body.recipients, body.message, poster),
          (m) => req.log.info({ pandaVideoId: id }, m),
        );

        // Record who the video was sent to, appended to whatever is already
        // on the row — same accumulation as greeting cards. Only when the
        // mailer actually ran: with none configured nothing left, so nothing
        // is recorded.
        let sentRecipients = row.sentRecipients ?? [];
        if (mailerConfigured()) {
          sentRecipients = mergeSentRecipients(sentRecipients, body.recipients);
          await db
            .update(pandaVideos)
            .set({ sentRecipients })
            .where(and(eq(pandaVideos.id, id), eq(pandaVideos.hostId, row.hostId)));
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

    host.post(
      "/panda-videos/:id/schedule",
      {
        schema: {
          params: z.object({ id: z.string().uuid() }),
          body: emailBody.extend({ scheduledAt: z.string().datetime() }),
        },
      },
      async (req, reply) => {
        const { id } = req.params as { id: string };
        const body = req.body as z.infer<typeof emailBody> & { scheduledAt: string };
        const row = await loadOwnVideo(id, req.userId!, reply);
        if (!row) return;

        // Same window as greeting schedules: at least a minute out (so the
        // job has a tick to catch it), at most a year.
        const when = new Date(body.scheduledAt);
        if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now() + 60_000) {
          return reply.code(400).send({ error: "schedule_in_past" });
        }
        if (when.getTime() > Date.now() + 365 * 24 * 60 * 60 * 1000) {
          return reply.code(400).send({ error: "schedule_too_far" });
        }

        const [sched] = await db
          .insert(scheduledSends)
          .values({
            hostId: row.hostId,
            pandaVideoId: id,
            recipients: body.recipients.map((r) => ({ email: r.email, name: r.name ?? null })),
            subject: body.subject?.trim() || null,
            message: body.message?.trim() || null,
            scheduledAt: when,
          })
          .returning();
        return reply.code(201).send(serializeScheduled(sched));
      },
    );

    host.get(
      "/panda-videos/:id/scheduled",
      { schema: { params: z.object({ id: z.string().uuid() }) } },
      async (req, reply) => {
        const { id } = req.params as { id: string };
        if (!(await loadOwnVideo(id, req.userId!, reply))) return;
        const rows = await db
          .select()
          .from(scheduledSends)
          .where(and(eq(scheduledSends.pandaVideoId, id), eq(scheduledSends.status, "pending")))
          .orderBy(asc(scheduledSends.scheduledAt));
        return { scheduled: rows.map(serializeScheduled) };
      },
    );

    // Delete a saved export: the row (pending scheduled sends cascade with
    // it, migration 0021) and the MP4 in R2. The public /p/<id> link dies
    // with the row — that's the point of deleting.
    host.delete(
      "/panda-videos/:id",
      { schema: { params: z.object({ id: z.string().uuid() }) } },
      async (req, reply) => {
        const { id } = req.params as { id: string };
        const row = await loadOwnVideo(id, req.userId!, reply);
        if (!row) return;
        await db.delete(pandaVideos).where(and(eq(pandaVideos.id, id), eq(pandaVideos.hostId, row.hostId)));
        await deleteObject(row.videoKey).catch(() => undefined);
        await deleteObject(pandaVideoPosterKey(row.hostId, id)).catch(() => undefined);
        return reply.code(204).send();
      },
    );

    host.delete(
      "/panda-videos/:id/scheduled/:sendId",
      { schema: { params: z.object({ id: z.string().uuid(), sendId: z.string().uuid() }) } },
      async (req, reply) => {
        const { id, sendId } = req.params as { id: string; sendId: string };
        if (!(await loadOwnVideo(id, req.userId!, reply))) return;
        const [row] = await db
          .select()
          .from(scheduledSends)
          .where(and(eq(scheduledSends.id, sendId), eq(scheduledSends.pandaVideoId, id)))
          .limit(1);
        if (!row) return reply.code(404).send({ error: "not_found" });
        if (row.status !== "pending") return reply.code(409).send({ error: "not_cancelable" });
        await db.delete(scheduledSends).where(eq(scheduledSends.id, sendId));
        return reply.code(204).send();
      },
    );
  });
}

// Same shape the greeting routes use for their scheduled list.
function serializeScheduled(row: typeof scheduledSends.$inferSelect) {
  return {
    id: row.id,
    scheduledAt: row.scheduledAt.toISOString(),
    recipients: row.recipients,
    recipientCount: row.recipients.length,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

// The public half: anyone holding a /p/<id> link can watch that one video.
// Registered with the other anonymous routes in index.ts, never inside the
// requireAuth scope above. Returns only the video and its category — never
// the host, the wishes text or anything else from the row.
export async function publicPandaVideoRoutes(app: FastifyInstance) {
  app.get("/public/panda-videos/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) return reply.code(404).send({ error: "not_found" });
    const [row] = await db.select().from(pandaVideos).where(eq(pandaVideos.id, id)).limit(1);
    if (!row) return reply.code(404).send({ error: "not_found" });
    return { videoUrl: await presignDownload(row.videoKey), category: row.category };
  });
}
