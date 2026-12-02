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
