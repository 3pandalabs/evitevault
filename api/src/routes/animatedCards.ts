import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { loadManagedEvent } from "../lib/eventAccess.js";
import { loadOwnedGreeting } from "../lib/ownership.js";
import { rateLimiter } from "../lib/rateLimit.js";
import {
  animatedPrefix,
  cacheKey,
  clipChoiceOf,
  isMp4Key,
  isOverlayKey,
  latestKeyFor,
  mp4KeyFor,
  OVERLAY_MAX_BYTES,
  overlayKeyFor,
  overlaySizeOk,
  pngSize,
  type AnimatedScope,
} from "../lib/animatedCard/policy.js";
import { jobState, startRender } from "../lib/animatedCard/render.js";
import { ffmpegAvailable } from "../lib/videoInvites/compose.js";
import {
  ANIMATED_BG_VARIANTS,
  animatedBgKey,
  deleteObject,
  getObjectBytes,
  headObject,
  presignDownload,
  presignUploadSized,
  putObject,
} from "../plugins/r2.js";

// Animated card MP4 (2026-12-19) — see lib/animatedCard/policy.ts. Host-only
// routes, three owners of the same flow:
//   /events/:eventId/animated-card...       owner or co-host ("edit")
//   /greetings/:greetingId/animated-card... owner
//   /quick/animated-card...                 the signed-in host (Quick share
//                                           has no saved greeting)
// Each has: POST .../overlay (presigned PUT for the overlay PNG), POST ...
// (queue the render, or answer "ready" from the cache) and GET ...?key=
// (status; without key = the newest render, events/greetings only).

// Real renders only (a cached MP4 costs nothing): a burst cap and a daily cap
// per host, in memory like the other small limiters here.
const perMinute = rateLimiter(6, 60_000);
const perDay = rateLimiter(40, 24 * 60 * 60_000);

type Scope = { scope: AnimatedScope; prefix: string; storedClip?: { category: string; slug: string } | null; cardImageKey?: string | null };

type Latest = { mp4Key: string; clipKey: string; cardImageKey: string | null; at: string };

function clipKeyFor(choice: { category: string; slug: string } | null | undefined): string | null {
  if (!choice) return null;
  if (!ANIMATED_BG_VARIANTS[choice.category]?.includes(choice.slug)) return null;
  return animatedBgKey(choice.category, choice.slug);
}

async function readLatest(prefix: string): Promise<Latest | null> {
  try {
    const j = JSON.parse((await getObjectBytes(latestKeyFor(prefix))).toString("utf8")) as Latest;
    return j && typeof j.mp4Key === "string" && isMp4Key(prefix, j.mp4Key) ? j : null;
  } catch {
    return null;
  }
}

async function statusOf(mp4Key: string) {
  const state = jobState(mp4Key);
  if (state?.status === "rendering") return { status: "rendering" as const, key: mp4Key };
  if (await headObject(mp4Key)) return { status: "ready" as const, key: mp4Key, url: await presignDownload(mp4Key) };
  if (state?.status === "failed") return { status: "failed" as const, key: mp4Key, error: state.error };
  return { status: "none" as const, key: mp4Key };
}

const clipBody = z.object({ category: z.string().max(40), slug: z.string().max(60) });

export async function animatedCardRoutes(app: FastifyInstance) {
  app.addHook("onRequest", requireAuth);

  async function eventScope(req: FastifyRequest, reply: FastifyReply): Promise<Scope | null> {
    const { eventId } = req.params as { eventId: string };
    const event = await loadManagedEvent(eventId, req.userId!, reply, "edit");
    if (!event) return null;
    return {
      scope: "event",
      prefix: animatedPrefix("event", event.id),
      storedClip: clipChoiceOf(event.themeOverrides),
      cardImageKey: event.cardImageKey,
    };
  }

  async function greetingScope(req: FastifyRequest, reply: FastifyReply): Promise<Scope | null> {
    const { greetingId } = req.params as { greetingId: string };
    const greeting = await loadOwnedGreeting(greetingId, req.userId!, reply);
    if (!greeting) return null;
    return { scope: "greeting", prefix: animatedPrefix("greeting", greeting.id) };
  }

  async function quickScope(req: FastifyRequest): Promise<Scope> {
    return { scope: "quick", prefix: animatedPrefix("quick", req.userId!) };
  }

  const scopes: { base: string; params: z.ZodTypeAny | undefined; resolve: (req: FastifyRequest, reply: FastifyReply) => Promise<Scope | null> }[] = [
    { base: "/events/:eventId/animated-card", params: z.object({ eventId: z.string().uuid() }), resolve: eventScope },
    { base: "/greetings/:greetingId/animated-card", params: z.object({ greetingId: z.string().uuid() }), resolve: greetingScope },
    { base: "/quick/animated-card", params: undefined, resolve: quickScope },
  ];

  for (const { base, params, resolve } of scopes) {
    // The overlay PNG goes straight from the browser to R2. The key is minted
    // here under the owner's prefix and the exact size is signed in.
    app.post(
      `${base}/overlay`,
      { schema: { ...(params ? { params } : {}), body: z.object({ size: z.number().int().positive() }) } },
      async (req, reply) => {
        const s = await resolve(req, reply);
        if (!s) return;
        const { size } = req.body as { size: number };
        if (size > OVERLAY_MAX_BYTES) return reply.code(400).send({ error: "overlay_too_large" });
        const key = overlayKeyFor(s.prefix, crypto.randomUUID());
        return { key, uploadUrl: await presignUploadSized(key, "image/png", size) };
      },
    );

    // Queue the MP4, or answer straight from the cache.
    app.post(
      base,
      {
        schema: {
          ...(params ? { params } : {}),
          body: z.object({ overlayKey: z.string().max(300), clip: clipBody.nullish(), latest: z.boolean().optional() }),
        },
      },
      async (req, reply) => {
        const s = await resolve(req, reply);
        if (!s) return;
        const { overlayKey, clip, latest: setLatest } = req.body as {
          overlayKey: string;
          clip?: { category: string; slug: string } | null;
          latest?: boolean;
        };
        if (!isOverlayKey(s.prefix, overlayKey)) return reply.code(400).send({ error: "invalid_key" });

        // Events: the clip is the SAVED one (the designer saves before it
        // renders), so a share always matches what guests see. Greetings and
        // Quick share render what is on screen, which may be unsaved.
        const clipKey = clipKeyFor(s.scope === "event" ? s.storedClip : clip);
        if (!clipKey) {
          await deleteObject(overlayKey).catch(() => {});
          return reply.code(409).send({ error: "not_animated" });
        }
        if (!ffmpegAvailable()) return reply.code(503).send({ error: "animated_card_unavailable" });

        const head = await headObject(overlayKey);
        if (!head || head.size > OVERLAY_MAX_BYTES) return reply.code(400).send({ error: "overlay_missing" });
        const overlay = await getObjectBytes(overlayKey);
        if (!overlaySizeOk(pngSize(overlay))) {
          await deleteObject(overlayKey).catch(() => {});
          return reply.code(400).send({ error: "overlay_invalid" });
        }

        const mp4Key = mp4KeyFor(s.prefix, cacheKey(clipKey, overlay));
        // latest=false: a one-off (the designer's "Download video" of unsaved
        // edits) that must not become what "Share invitation" sends.
        if (s.scope !== "quick" && setLatest !== false) {
          const latest: Latest = { mp4Key, clipKey, cardImageKey: s.cardImageKey ?? null, at: new Date().toISOString() };
          await putObject(latestKeyFor(s.prefix), Buffer.from(JSON.stringify(latest)), "application/json");
        }

        const current = await statusOf(mp4Key);
        if (current.status === "ready" || current.status === "rendering") {
          if (current.status === "ready") await deleteObject(overlayKey).catch(() => {});
          return current;
        }

        const who = req.userId!;
        if (!perMinute(who) || !perDay(who)) {
          await deleteObject(overlayKey).catch(() => {});
          return reply.code(429).send({ error: "animated_card_limit" });
        }
        // A one-off must not prune the video the saved card shares.
        const keep = setLatest === false && s.scope !== "quick" ? [(await readLatest(s.prefix))?.mp4Key ?? ""] : [];
        startRender({ prefix: s.prefix, mp4Key, clipKey, overlayKey, overlay, pruneAll: s.scope !== "quick", keep, log: req.log });
        return reply.code(202).send({ status: "rendering", key: mp4Key });
      },
    );

    // Status. With ?key= that MP4; without, the newest render (events: only
    // while it still belongs to the saved card and clip, else "stale").
    app.get(
      base,
      {
        schema: {
          ...(params ? { params } : {}),
          querystring: z.object({ key: z.string().max(300).optional() }),
        },
      },
      async (req, reply) => {
        const s = await resolve(req, reply);
        if (!s) return;
        const { key } = req.query as { key?: string };
        if (key) {
          if (!isMp4Key(s.prefix, key)) return reply.code(400).send({ error: "invalid_key" });
          return statusOf(key);
        }
        if (s.scope === "quick") return { status: "none" };
        const latest = await readLatest(s.prefix);
        if (!latest) return { status: "none" };
        if (s.scope === "event") {
          const clipKey = clipKeyFor(s.storedClip);
          if (!clipKey) return { status: "none" };
          if (latest.clipKey !== clipKey || (latest.cardImageKey ?? null) !== (s.cardImageKey ?? null)) {
            return { status: "stale", key: latest.mp4Key };
          }
        }
        return statusOf(latest.mp4Key);
      },
    );
  }
}
