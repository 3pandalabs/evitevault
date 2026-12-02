import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Panda voiceover export: the picked panda clip looped under the host's
// spoken wishes, with the category's background music ducked beneath the
// voice. Narration over the video — the pandas' mouths do not move.
//
// The mix (matching the reference app.py):
//   - loop the clip until the voice (+1.5s tail) ends, then cut (-t)
//   - voice starts 700ms in, normalised with loudnorm I=-16:TP=-1.5
//   - music at base volume (default 0.15), sidechain-ducked under the voice
//     (threshold=0.02 ratio=8 attack=50 release=400)
//   - fade the audio out over the last 1.5s
//   - H.264 + AAC (libx264, yuv420p) so it plays on Android/iOS/WhatsApp
//   - no music file for the category -> voice only
//
// Only trusted relative filenames enter the filter graph (clip.mp4,
// voice.mp3, music.mp3 in a fresh temp dir); host text never does — it was
// already turned into voice.mp3 by tts.ts. Arguments go to spawn() as an
// array, never through a shell.

export const VOICE_START_DELAY_MS = 700;
const TAIL_SECONDS = 1.5;
const FADE_SECONDS = 1.5;
const FFMPEG_TIMEOUT_MS = 120_000;

/** Where the bundled per-category music lives (api/music/<category>.mp3). */
export function musicPath(category: string): string {
  return resolve(process.cwd(), "music", `${category.toLowerCase()}.mp3`);
}

export type VoiceoverPlan = {
  /** Output length: voice + start delay + tail. */
  totalSeconds: number;
  hasMusic: boolean;
  musicVolume: number;
};

export function voiceoverPlan(voiceSeconds: number, hasMusic: boolean, musicVolume: number): VoiceoverPlan {
  return {
    totalSeconds: voiceSeconds + VOICE_START_DELAY_MS / 1000 + TAIL_SECONDS,
    hasMusic,
    musicVolume,
  };
}

/**
 * The ffmpeg arguments (exported for tests). Inputs are clip.mp4 + voice.mp3
 * (+ music.mp3), output out.mp4, all relative to the job directory.
 */
export function voiceoverArgs({ totalSeconds, hasMusic, musicVolume }: VoiceoverPlan): string[] {
  const total = totalSeconds.toFixed(2);
  const fadeStart = Math.max(totalSeconds - FADE_SECONDS, 0).toFixed(2);
  const delay = `adelay=${VOICE_START_DELAY_MS}:all=1`;
  const norm = "loudnorm=I=-16:TP=-1.5";

  // Two deliberate differences from the reference app.py's graph: the voice
  // is consumed twice when there is music (once in the mix, once as the
  // compressor's sidechain) and a labelled pad only feeds one filter, so it
  // goes through asplit; and amix gets normalize=0, because its default
  // halves every input and left the with-music export 6 dB quieter than the
  // voice-only one — the ducked music is far too quiet to clip the sum.
  const audioGraph = hasMusic
    ? `[1:a]${delay},${norm},apad,asplit=2[vmix][vsc];` +
      `[2:a]atrim=0:${total},volume=${musicVolume}[music];` +
      `[music][vsc]sidechaincompress=threshold=0.02:ratio=8:attack=50:release=400[ducked];` +
      `[vmix][ducked]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,` +
      `afade=t=out:st=${fadeStart}:d=${FADE_SECONDS}[a]`
    : `[1:a]${delay},${norm},apad,atrim=0:${total},afade=t=out:st=${fadeStart}:d=${FADE_SECONDS}[a]`;

  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    // Loop the clip (and music) until -t cuts the output.
    "-stream_loop",
    "-1",
    "-i",
    "clip.mp4",
    "-i",
    "voice.mp3",
    ...(hasMusic ? ["-stream_loop", "-1", "-i", "music.mp3"] : []),
    "-filter_complex",
    audioGraph,
    "-map",
    "0:v",
    "-map",
    "[a]",
    "-t",
    total,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    "out.mp4",
  ];
}

function run(cmd: "ffmpeg" | "ffprobe", args: string[], cwd: string): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr = (stderr + String(d)).slice(-2000);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), FFMPEG_TIMEOUT_MS);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolvePromise(stdout);
      else reject(new Error(`${cmd} exited ${code}: ${stderr.trim().slice(-500)}`));
    });
  });
}

async function probeSeconds(file: string, cwd: string): Promise<number> {
  const out = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], cwd);
  return Number(out.trim()) || 0;
}

/** Panda clip + spoken wishes (+ optional category music) -> MP4 bytes. */
export async function composeVoiceoverVideo(
  clip: Buffer,
  voice: Buffer,
  music: Buffer | null,
  musicVolume: number,
): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "panda-voiceover-"));
  try {
    await writeFile(join(dir, "clip.mp4"), clip);
    await writeFile(join(dir, "voice.mp3"), voice);
    if (music) await writeFile(join(dir, "music.mp3"), music);
    const voiceSeconds = await probeSeconds("voice.mp3", dir);
    if (!voiceSeconds) throw new Error("voice track has no duration");
    const plan = voiceoverPlan(voiceSeconds, music !== null, musicVolume);
    await run("ffmpeg", voiceoverArgs(plan), dir);
    return await readFile(join(dir, "out.mp4"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
