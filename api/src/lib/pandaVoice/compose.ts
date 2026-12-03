import { spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FONT_PATH, scrimHeight } from "../videoInvites/compose.js";
import { cleanTextLines, FRAME, layoutTextLines, type DrawnLine } from "../videoInvites/policy.js";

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

export const CARD_TEXT_MAX = 80;

/**
 * The optional on-card text, laid out with the Simple video invites' tested
 * machinery (auto-shrink, two-line wrap, centred in the clip's top area) by
 * treating it as a lone headline. Empty text -> no lines -> nothing drawn.
 */
export function layoutCardText(cardText: string | null | undefined): DrawnLine[] {
  const lines = cleanTextLines({ headline: cardText ?? "" });
  if (!lines.headline) return [];
  return layoutTextLines(lines);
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
 * (+ music.mp3, font.ttf and line<i>.txt when text is drawn), output out.mp4,
 * all relative to the job directory.
 */
export function voiceoverArgs({ totalSeconds, hasMusic, musicVolume }: VoiceoverPlan, cardLines: DrawnLine[] = []): string[] {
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

  // Card text goes through the same drawing pipeline as the Simple video
  // invites: scale to the shared frame, a soft scrim band sized to the text
  // block, each line a textfile= drawtext (host text never enters the graph)
  // fading in one after the other.
  const band = scrimHeight(cardLines);
  const videoGraph = cardLines.length
    ? `[0:v]scale=${FRAME.width}:${FRAME.height}:force_original_aspect_ratio=increase,` +
      `crop=${FRAME.width}:${FRAME.height},setsar=1,` +
      `drawbox=x=0:y=0:w=iw:h=${band}:color=black@0.30:t=fill,` +
      `drawbox=x=0:y=${band}:w=iw:h=60:color=black@0.12:t=fill,` +
      cardLines
        .map(
          (l, i) =>
            `drawtext=fontfile=font.ttf:textfile=line${i}.txt:expansion=none:fontsize=${l.size}:fontcolor=white` +
            `:x=(w-text_w)/2:y=${l.y}:shadowcolor=black@0.6:shadowx=3:shadowy=3` +
            `:alpha='if(lt(t,${(0.3 + i * 0.25).toFixed(2)}),0,min(1,(t-${(0.3 + i * 0.25).toFixed(2)})/0.5))'`,
        )
        .join(",") +
      `,format=yuv420p[vout];`
    : "";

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
    `${videoGraph}${audioGraph}`,
    "-map",
    cardLines.length ? "[vout]" : "0:v",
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

/**
 * A still frame of the finished export, for the share email's thumbnail. Taken
 * a little in (so the card text has faded up) and scaled to an email-friendly
 * width. Best-effort: any failure returns null and the export still ships.
 */
const POSTER_AT_SECONDS = 1.2;
const POSTER_WIDTH = 360;
async function extractPoster(cwd: string, total: number): Promise<Buffer | null> {
  const at = Math.min(POSTER_AT_SECONDS, Math.max(total - 0.3, 0)).toFixed(2);
  try {
    await run(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-y", "-ss", at, "-i", "out.mp4", "-frames:v", "1",
        "-vf", `scale=${POSTER_WIDTH}:-2`, "-q:v", "4", "poster.jpg"],
      cwd,
    );
    return await readFile(join(cwd, "poster.jpg"));
  } catch {
    return null;
  }
}

/** Panda clip + spoken wishes (+ optional category music and on-card text) -> MP4 bytes + a poster frame. */
export async function composeVoiceoverVideo(
  clip: Buffer,
  voice: Buffer,
  music: Buffer | null,
  musicVolume: number,
  cardText?: string | null,
): Promise<{ mp4: Buffer; poster: Buffer | null }> {
  const dir = await mkdtemp(join(tmpdir(), "panda-voiceover-"));
  try {
    await writeFile(join(dir, "clip.mp4"), clip);
    await writeFile(join(dir, "voice.mp3"), voice);
    if (music) await writeFile(join(dir, "music.mp3"), music);
    const cardLines = layoutCardText(cardText);
    if (cardLines.length) {
      await copyFile(FONT_PATH, join(dir, "font.ttf"));
      await Promise.all(cardLines.map((l, i) => writeFile(join(dir, `line${i}.txt`), l.text, "utf8")));
    }
    const voiceSeconds = await probeSeconds("voice.mp3", dir);
    if (!voiceSeconds) throw new Error("voice track has no duration");
    const plan = voiceoverPlan(voiceSeconds, music !== null, musicVolume);
    await run("ffmpeg", voiceoverArgs(plan, cardLines), dir);
    const mp4 = await readFile(join(dir, "out.mp4"));
    const poster = await extractPoster(dir, plan.totalSeconds);
    return { mp4, poster };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
