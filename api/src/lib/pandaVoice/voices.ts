import { createHash } from "node:crypto";
// Panda voiceover: the free edge-tts narrator voices a host can pick from.
// Friendly key -> Microsoft neural voice id (all free, no API key). The keys
// are the public API surface (GET /voices, preview/make-video `voice` field)
// — renaming one breaks saved client state, so only ever add.
export const PANDA_VOICES: Record<string, string> = {
  female_en: "en-IN-NeerjaNeural", // Indian English, female
  male_en: "en-IN-PrabhatNeural", // Indian English, male
  female_hi: "hi-IN-SwaraNeural", // Hindi, female
  male_hi: "hi-IN-MadhurNeural", // Hindi, male
  female_us: "en-US-AriaNeural", // US English, female
  male_us: "en-US-GuyNeural", // US English, male
};

// ~30-45 seconds of speech; invitations are short.
export const PANDA_MAX_CHARS = 300;

export function pandaVoiceId(key: string): string | null {
  return PANDA_VOICES[key] ?? null;
}

// The two speaking paces a host can pick. "slow" is for wishes meant to be
// heard clearly by elderly relatives; edge-tts takes it as a percentage.
// Pure, so tests can import it without the R2 plugin's env requirements.
export const PANDA_RATES = { normal: null, slow: "-20%" } as const;
export type PandaRate = keyof typeof PANDA_RATES;

export function edgeTtsCacheKey(voiceId: string, text: string, rate: PandaRate = "normal"): string {
  // The rate is part of the identity: the same line spoken slower is a
  // different MP3. "normal" hashes exactly as before the rate existed, so the
  // pre-rate cache stays valid.
  const suffix = rate === "normal" ? "" : `|${rate}`;
  const sha = createHash("sha256").update(`${voiceId}|${text.trim()}${suffix}`).digest("hex");
  return `tts/edge/${sha}.mp3`;
}
