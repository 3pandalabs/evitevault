import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { edgeTtsCacheKey, PANDA_RATES, type PandaRate } from "./voices.js";
import { r2 } from "../../plugins/r2.js";

// The panda voiceover narrator: edge-tts (free Microsoft neural voices, no
// API key), installed in the API image as a Python CLI (api/Dockerfile).
// Deliberately separate from lib/videoInvites/tts.ts, which is the paid
// Google/fal narrator with ONE fixed voice — here the host picks the voice,
// and a missing edge-tts must not degrade video invites (or vice versa).
//
// SAFETY: host text goes to the CLI as one spawn() argument, never through a
// shell, so it cannot grow flags or commands.
//
// Identical (voice, text) is synthesized once and cached in R2 under
// tts/edge/<sha256(voiceId|text)>.mp3, so previewing and then exporting the
// same wishes costs one synthesis.

const BUCKET = () => process.env.R2_BUCKET ?? "";
const EDGE_TTS_TIMEOUT_MS = 60_000;

export { edgeTtsCacheKey, PANDA_RATES, type PandaRate } from "./voices.js";

let edgeTtsOk: boolean | null = null;

/** Whether the edge-tts CLI runs here (cached). False on a dev box without it. */
export function edgeTtsAvailable(): boolean {
  if (edgeTtsOk === null) {
    const r = spawnSync("edge-tts", ["--help"], { stdio: "ignore", timeout: 10_000 });
    edgeTtsOk = r.status === 0;
  }
  return edgeTtsOk;
}

async function cached(key: string): Promise<Buffer | null> {
  try {
    const obj = await r2.send(new GetObjectCommand({ Bucket: BUCKET(), Key: key }));
    return Buffer.from(await obj.Body!.transformToByteArray());
  } catch {
    return null;
  }
}

async function store(key: string, bytes: Buffer): Promise<void> {
  await r2
    .send(new PutObjectCommand({ Bucket: BUCKET(), Key: key, Body: bytes, ContentType: "audio/mpeg" }))
    .catch(() => undefined);
}

function runEdgeTts(text: string, voiceId: string, rate: PandaRate, outFile: string, cwd: string): Promise<void> {
  const rateArgs = PANDA_RATES[rate] ? [`--rate=${PANDA_RATES[rate]}`] : [];
  return new Promise((resolve, reject) => {
    const child = spawn("edge-tts", ["--voice", voiceId, ...rateArgs, "--text", text, "--write-media", outFile], {
      cwd,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr = (stderr + String(d)).slice(-1000);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), EDGE_TTS_TIMEOUT_MS);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`edge-tts exited ${code}: ${stderr.trim().slice(-300)}`));
    });
  });
}

/** `text` spoken by the edge-tts voice, from the cache or a fresh synthesis. */
export async function pandaSpeak(voiceId: string, text: string, rate: PandaRate = "normal"): Promise<Buffer> {
  const key = edgeTtsCacheKey(voiceId, text, rate);
  const hit = await cached(key);
  if (hit) return hit;

  const dir = await mkdtemp(join(tmpdir(), "panda-tts-"));
  try {
    await runEdgeTts(text.trim(), voiceId, rate, "voice.mp3", dir);
    const bytes = await readFile(join(dir, "voice.mp3"));
    if (bytes.length === 0) throw new Error("edge-tts produced an empty file");
    await store(key, bytes);
    return bytes;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
