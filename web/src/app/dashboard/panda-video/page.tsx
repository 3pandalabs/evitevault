"use client";

import { Download, Loader2, Play, Volume2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { hostFetchBlob, hostFetch, presignDownload } from "@/lib/api/host";
import { animatedBgKey, PANDA_BG_SLUGS } from "@/lib/animatedBg";
import { CATEGORY_LABELS } from "@/lib/templateCategories";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HUES, INK, PRESS, STICKER } from "../palette";
import { PageHeader } from "../ui";

// Panda video greeting: pick one of the occasion's panda clips, type the
// wishes, pick a free voice, and export an MP4 where the wishes are read
// aloud over the clip (narration — the pandas' mouths don't move) with soft
// music ducked underneath. API: GET /voices, POST /preview-voice,
// POST /make-video (routes/pandaVoice.ts).

const GENDERS = [
  { id: "female", label: "Female" },
  { id: "male", label: "Male" },
] as const;

const LANGS = [
  { id: "en", label: "English (India)" },
  { id: "hi", label: "Hindi" },
  { id: "us", label: "English (US)" },
] as const;

// The ten categories with panda clips — "general" has none.
const CATEGORIES = Object.keys(CATEGORY_LABELS).filter((c) => c !== "general");

const TEXTAREA =
  "w-full rounded-2xl border border-zinc-200 bg-white p-3 text-sm text-zinc-900 shadow-sm focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:outline-none";

export default function PandaVideoPage() {
  const router = useRouter();
  const [category, setCategory] = useState("wedding");
  const [clip, setClip] = useState(PANDA_BG_SLUGS[0]);
  const [clipUrls, setClipUrls] = useState<Record<string, string>>({});
  const [cardText, setCardText] = useState("");
  const [speakText, setSpeakText] = useState("");
  const [readCardText, setReadCardText] = useState(false);
  const [gender, setGender] = useState<(typeof GENDERS)[number]["id"]>("female");
  const [lang, setLang] = useState<(typeof LANGS)[number]["id"]>("en");
  const [maxChars, setMaxChars] = useState(300);
  const [available, setAvailable] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const voice = `${gender}_${lang}`;
  const text = readCardText ? cardText : speakText;

  useEffect(() => {
    hostFetch<{ voices: string[]; max_chars: number; available: boolean }>("/voices")
      .then((v) => {
        setMaxChars(v.max_chars);
        setAvailable(v.available);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
  }, [router]);

  // Presign the category's five clip previews (the muted animated-bg copies —
  // the export itself uses the full-size originals server-side).
  useEffect(() => {
    let cancelled = false;
    setClipUrls({});
    Promise.all(
      PANDA_BG_SLUGS.map((slug) =>
        presignDownload(animatedBgKey(category, slug))
          .then((d) => [slug, d.url] as const)
          .catch(() => null),
      ),
    ).then((entries) => {
      if (!cancelled) setClipUrls(Object.fromEntries(entries.filter((e) => e !== null)));
    });
    return () => {
      cancelled = true;
    };
  }, [category]);

  const problem = useMemo(() => {
    if (!text.trim()) return "Type the message to read aloud first.";
    if (text.length > maxChars) return `Please keep it under ${maxChars} characters — it's ${text.length} now.`;
    return null;
  }, [text, maxChars]);

  async function previewVoice() {
    if (problem) return setError(problem);
    setError(null);
    setPreviewing(true);
    try {
      const blob = await hostFetchBlob("/preview-voice", {
        method: "POST",
        body: JSON.stringify({ text, voice }),
      });
      audioRef.current?.pause();
      const audio = new Audio(URL.createObjectURL(blob));
      audioRef.current = audio;
      await audio.play();
    } catch {
      setError("Couldn't preview the voice. Please try again.");
    } finally {
      setPreviewing(false);
    }
  }

  async function makeVideo() {
    if (problem) return setError(problem);
    setError(null);
    setMaking(true);
    try {
      const blob = await hostFetchBlob("/make-video", {
        method: "POST",
        body: JSON.stringify({ text, voice, category, video: clip }),
      });
      if (resultUrl) URL.revokeObjectURL(resultUrl);
      setResultUrl(URL.createObjectURL(blob));
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 503
          ? "The voiceover service isn't available right now."
          : "Couldn't make the video. Please try again.",
      );
    } finally {
      setMaking(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Panda video"
        title="Panda video greeting"
        description="Pick a panda clip, type your wishes, choose a voice — and get a video that reads them aloud, ready for WhatsApp."
      />

      {!available ? (
        <p className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          The voiceover service isn&apos;t available right now — previews and exports won&apos;t work.
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          {/* Occasion + clip */}
          <section className={cn(STICKER, "p-4")}>
            <h2 className="text-sm font-bold text-zinc-900">1. Pick a panda clip</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-sm font-semibold",
                    PRESS,
                    c === category
                      ? cn(HUES.violet.solid, INK.border)
                      : "border-zinc-200 bg-white text-zinc-800",
                  )}
                >
                  {CATEGORY_LABELS[c]}
                </button>
              ))}
            </div>
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
              {PANDA_BG_SLUGS.map((slug) => (
                <li key={slug} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setClip(slug)}
                    aria-pressed={clip === slug}
                    className={cn(
                      "block w-full overflow-hidden rounded-2xl border-2",
                      PRESS,
                      clip === slug ? "border-violet-600 shadow-md" : "border-zinc-200",
                    )}
                  >
                    {clipUrls[slug] ? (
                      <video
                        src={clipUrls[slug]}
                        muted
                        loop
                        autoPlay
                        playsInline
                        className="aspect-[9/16] w-full object-cover"
                      />
                    ) : (
                      <div className="flex aspect-[9/16] w-full items-center justify-center bg-zinc-100">
                        <Loader2 className="size-5 animate-spin text-zinc-400" />
                      </div>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {/* Text */}
          <section className={cn(STICKER, "p-4")}>
            <h2 className="text-sm font-bold text-zinc-900">2. Your wishes</h2>
            <label className="mt-3 block text-sm font-medium text-zinc-800">
              Text on the card
              <textarea
                value={cardText}
                onChange={(e) => setCardText(e.target.value)}
                rows={3}
                maxLength={maxChars * 2}
                placeholder="You're invited to our wedding…"
                className={cn(TEXTAREA, "mt-1")}
              />
            </label>
            <label className="mt-3 flex items-center gap-2 text-sm text-zinc-800">
              <input
                type="checkbox"
                checked={readCardText}
                onChange={(e) => {
                  setReadCardText(e.target.checked);
                  if (e.target.checked) setSpeakText(cardText);
                }}
                className="size-4 accent-violet-600"
              />
              Read the card text
            </label>
            <label className="mt-3 block text-sm font-medium text-zinc-800">
              Text to read aloud
              <textarea
                value={text}
                onChange={(e) => {
                  setSpeakText(e.target.value);
                  if (readCardText) setReadCardText(false);
                }}
                rows={3}
                maxLength={maxChars * 2}
                placeholder="Dear friends, we warmly invite you…"
                className={cn(TEXTAREA, "mt-1")}
              />
            </label>
            <p className={cn("mt-1 text-xs", text.length > maxChars ? "font-semibold text-red-600" : "text-zinc-600")}>
              {text.length}/{maxChars} characters
            </p>
          </section>

          {/* Voice */}
          <section className={cn(STICKER, "p-4")}>
            <h2 className="text-sm font-bold text-zinc-900">3. Pick the voice</h2>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {GENDERS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGender(g.id)}
                  className={cn(
                    "min-h-9 rounded-full border px-4 text-sm font-semibold",
                    PRESS,
                    gender === g.id ? cn(HUES.rose.solid, INK.border) : "border-zinc-200 bg-white text-zinc-800",
                  )}
                >
                  {g.label}
                </button>
              ))}
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value as (typeof LANGS)[number]["id"])}
                aria-label="Voice language"
                className="min-h-9 rounded-full border border-zinc-200 bg-white px-3 text-sm font-semibold text-zinc-800"
              >
                {LANGS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                onClick={previewVoice}
                disabled={previewing || !available}
                className={cn("min-h-9 rounded-full font-bold", PRESS)}
              >
                {previewing ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
                Preview voice
              </Button>
            </div>
          </section>

          {error ? <p className="text-sm font-medium text-red-600">{error}</p> : null}

          <Button
            type="button"
            onClick={makeVideo}
            disabled={making || !available}
            className={cn("min-h-11 rounded-full font-bold", INK.border, INK.shadowSm, PRESS, HUES.violet.solid)}
          >
            {making ? <Loader2 className="size-4 animate-spin" /> : <Volume2 className="size-4" />}
            {making ? "Making your video… (takes a few seconds)" : "Make my video"}
          </Button>
        </div>

        {/* Result */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <section className={cn(STICKER, "p-4")}>
            <h2 className="text-sm font-bold text-zinc-900">Your video</h2>
            {resultUrl ? (
              <div className="mt-3">
                <div className="relative overflow-hidden rounded-2xl">
                  <video src={resultUrl} controls playsInline className="aspect-[9/16] w-full bg-black object-contain" />
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-xs font-semibold text-white">
                    <Volume2 className="size-3" /> Sound on
                  </span>
                </div>
                <a href={resultUrl} download="panda-invitation.mp4" className="mt-3 block">
                  <Button variant="outline" className={cn("w-full min-h-11 rounded-full font-bold", PRESS)}>
                    <Download className="size-4" />
                    Download MP4
                  </Button>
                </a>
              </div>
            ) : (
              <p className="mt-2 text-sm text-zinc-600">
                It appears here once it&apos;s made — with your wishes read aloud over the clip.
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
