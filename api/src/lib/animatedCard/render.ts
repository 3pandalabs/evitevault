import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyBaseLogger } from "fastify";
import { deleteObject, getObjectBytes, listObjects, putVideo } from "../../plugins/r2.js";
import { probe, run } from "../videoInvites/compose.js";
import { isMp4Key, loopPlan, mp4Args, outputSize, pngSize } from "./policy.js";

// The animated card render: clip (from R2) + the browser's overlay PNG ->
// MP4 in R2. Same ffmpeg conventions as video invites (compose.ts): a fresh
// temp dir as cwd, an argument array (no shell), fixed file names, the dir
// deleted afterwards. No user text reaches ffmpeg: it is already pixels.
//
// Renders run in the background, ONE at a time (the API box is small), and
// the client polls GET .../animated-card. State is in memory on purpose: the
// finished MP4 in R2 is the durable "ready", and a render lost to a restart
// just reads as "none" so the client asks again. Like the other in-process
// jobs this assumes one API copy (CLAUDE.md "One API copy per database"); two
// copies would at worst render the same MP4 twice.

type JobState = { status: "rendering"; since: number } | { status: "failed"; error: string; at: number };

const jobs = new Map<string, JobState>();
const FAILED_TTL_MS = 10 * 60_000;
/** An old MP4 in a Quick share folder older than this is pruned on the next render. */
const QUICK_KEEP_MS = 24 * 60 * 60_000;

let chain: Promise<void> = Promise.resolve();

export function jobState(mp4Key: string, now = Date.now()): JobState | null {
  const j = jobs.get(mp4Key);
  if (!j) return null;
  if (j.status === "failed" && now - j.at > FAILED_TTL_MS) {
    jobs.delete(mp4Key);
    return null;
  }
  return j;
}

/** Clip bytes + overlay PNG bytes -> MP4 bytes, with the plan it used. */
export async function renderAnimatedCardMp4(
  clip: Buffer,
  overlay: Buffer,
): Promise<{ mp4: Buffer; seconds: number; width: number; height: number }> {
  const size = pngSize(overlay);
  const out = size ? outputSize(size.width, size.height) : null;
  if (!out) throw new Error("overlay is not a usable PNG");
  const dir = await mkdtemp(join(tmpdir(), "animated-card-"));
  try {
    await writeFile(join(dir, "clip.mp4"), clip);
    await writeFile(join(dir, "overlay.png"), overlay);
    const info = await probe("clip.mp4", dir);
    const plan = loopPlan(info.seconds);
    await run("ffmpeg", mp4Args({ ...out, ...plan }), dir);
    return { mp4: await readFile(join(dir, "out.mp4")), seconds: plan.seconds, ...out };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Queues a render (no-op if one for this MP4 is already running). The
 * overlay is an input only: it is deleted once the render ends either way.
 * After a success, older MP4s in the same folder are pruned (all of them for
 * an event or greeting, whose newest card is the only one worth sharing; a
 * day old for Quick share, where several cards may be in flight).
 */
export function startRender(args: {
  prefix: string;
  mp4Key: string;
  clipKey: string;
  overlayKey: string;
  overlay: Buffer;
  pruneAll: boolean;
  /** Other MP4s that must survive the prune (the event's shared video). */
  keep?: string[];
  log: FastifyBaseLogger;
}): void {
  if (jobState(args.mp4Key)?.status === "rendering") return;
  jobs.set(args.mp4Key, { status: "rendering", since: Date.now() });
  chain = chain.then(() => doRender(args)).catch(() => {});
}

async function doRender({
  prefix,
  mp4Key,
  clipKey,
  overlayKey,
  overlay,
  pruneAll,
  keep = [],
  log,
}: Parameters<typeof startRender>[0]): Promise<void> {
  const started = Date.now();
  try {
    const clip = await getObjectBytes(clipKey);
    const r = await renderAnimatedCardMp4(clip, overlay);
    await putVideo(mp4Key, r.mp4);
    jobs.delete(mp4Key);
    log.info(
      { mp4Key, ms: Date.now() - started, bytes: r.mp4.length, seconds: r.seconds, w: r.width, h: r.height },
      "animated card rendered",
    );
    await prune(prefix, [mp4Key, ...keep], pruneAll).catch((err) => log.warn({ err: String(err) }, "animated card prune failed"));
  } catch (err) {
    jobs.set(mp4Key, { status: "failed", error: "render_failed", at: Date.now() });
    log.warn({ mp4Key, err: String(err).slice(0, 500) }, "animated card render failed");
  } finally {
    await deleteObject(overlayKey).catch(() => {});
  }
}

async function prune(prefix: string, keep: string[], all: boolean): Promise<void> {
  const now = Date.now();
  for (const o of await listObjects(prefix)) {
    if (keep.includes(o.key) || !isMp4Key(prefix, o.key)) continue;
    if (jobState(o.key)?.status === "rendering") continue;
    const old = o.lastModified ? now - o.lastModified.getTime() > QUICK_KEEP_MS : true;
    if (all || old) await deleteObject(o.key).catch(() => {});
  }
}
