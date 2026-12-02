import { readFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { ffmpegAvailable } from "../lib/videoInvites/compose.js";
import { composeVoiceoverVideo, musicPath } from "../lib/pandaVoice/compose.js";
import { edgeTtsAvailable, pandaSpeak } from "../lib/pandaVoice/tts.js";
import { PANDA_MAX_CHARS, PANDA_VOICES, pandaVoiceId } from "../lib/pandaVoice/voices.js";
import { ANIMATED_BG_VARIANTS, getObjectBytes, PANDA_BG_SLUGS, pandaVideoKey } from "../plugins/r2.js";

// Panda voiceover maker: a host picks one of the category's panda clips,
// types the wishes to be read aloud, picks a free edge-tts voice, previews
// it, and exports an MP4 where the voice narrates over the looping clip with
// the category's music ducked underneath (lib/pandaVoice/*). Endpoint names
// and fields match the reference implementation (app.py) by agreement:
// GET /voices, POST /preview-voice, POST /make-video.

const voiceBody = z.object({
  text: z.string().min(1).max(PANDA_MAX_CHARS),
  voice: z.string().max(40).default("female_en"),
});

const videoBody = voiceBody.extend({
  category: z.string().max(40),
  // One of the category's panda clips, with or without the .mp4 suffix.
  video: z.string().max(40),
  music_volume: z.number().min(0).max(1).default(0.15),
});

export async function pandaVoiceRoutes(app: FastifyInstance) {
  app.register(async (host) => {
    host.addHook("onRequest", requireAuth);

    host.get("/voices", async () => ({
      voices: Object.keys(PANDA_VOICES),
      max_chars: PANDA_MAX_CHARS,
      available: edgeTtsAvailable(),
    }));

    host.post("/preview-voice", { schema: { body: voiceBody } }, async (req, reply) => {
      const { text, voice } = req.body as z.infer<typeof voiceBody>;
      const voiceId = pandaVoiceId(voice);
      if (!voiceId) return reply.code(400).send({ error: "unknown_voice" });
      if (!text.trim()) return reply.code(400).send({ error: "empty_text" });
      if (!edgeTtsAvailable()) return reply.code(503).send({ error: "voiceover_unavailable" });

      const mp3 = await pandaSpeak(voiceId, text);
      return reply.type("audio/mpeg").send(mp3);
    });

    host.post("/make-video", { schema: { body: videoBody } }, async (req, reply) => {
      const { text, voice, category, video, music_volume } = req.body as z.infer<typeof videoBody>;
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
      const clip = await getObjectBytes(pandaVideoKey(cat, slug)).catch(() => null);
      if (!clip) return reply.code(404).send({ error: "video_not_found" });

      const voiceBytes = await pandaSpeak(voiceId, text);
      // No music file for the category -> voice only, by design.
      const music = await readFile(musicPath(cat)).catch(() => null);

      const mp4 = await composeVoiceoverVideo(clip, voiceBytes, music, music_volume);
      return reply.type("video/mp4").send(mp4);
    });
  });
}
