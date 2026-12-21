"use client";

import { Check, Download, Link2, Loader2, Play, Share2, Trash2, Volume2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { deletePandaVideo, getEvent, hostFetchBlob, hostFetch, presignDownload, type PandaVideoSummary } from "@/lib/api/host";
import { animatedBgKey, PANDA_BG_SLUGS } from "@/lib/animatedBg";
import { CATEGORY_LABELS, sortCategoriesFor } from "@/lib/templateCategories";
import { useMarket } from "@/lib/visitorMarket";
import { ideaSpeech, pickIdea, wishIdeas } from "@/lib/videoWishes";
import { Button } from "@/components/ui/button";
import { romaniseText } from "@/lib/hindi/romanise";
import { hasDevanagari } from "@/lib/hindi/script";
import { cn } from "@/lib/utils";
import { HUES, INK, PRESS, STICKER } from "../palette";
import { PageHeader } from "../ui";
import { FestivalPackCard } from "../upgrade-card";
import { PandaEmailPanel } from "./email-panel";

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

type SavedPandaVideo = PandaVideoSummary;

// useSearchParams needs a Suspense boundary in the app router; the page
// itself is the tiny wrapper, the maker below is the real component.
export default function PandaVideoPage() {
  return (
    <Suspense>
      <PandaVideoMaker />
    </Suspense>
  );
}

function PandaVideoMaker() {
  const router = useRouter();
  // India accounts see the Indian occasions first, US-only holidays last.
  const market = useMarket();
  const search = useSearchParams();
  const [category, setCategory] = useState("wedding");
  const [clip, setClip] = useState(PANDA_BG_SLUGS[0]);
  const [clipUrls, setClipUrls] = useState<{ cat: string; urls: Record<string, string> }>({ cat: "", urls: {} });
  // Starts filled with the occasion's first ready-made wish, so a host can make
  // the video without typing; `custom` turns true once they edit the words (or
  // they come from a saved video / an event), and from then on switching
  // occasion or language never overwrites them.
  const [ideaId, setIdeaId] = useState<string | null>(() => pickIdea("wedding")?.id ?? null);
  const [custom, setCustom] = useState(false);
  const [cardText, setCardText] = useState(() => pickIdea("wedding")?.card ?? "");
  const [fromName, setFromName] = useState("");
  const [speakText, setSpeakText] = useState(() => {
    const i = pickIdea("wedding");
    return i ? ideaSpeech(i, "en") : "";
  });
  const [readCardText, setReadCardText] = useState(false);
  const [gender, setGender] = useState<(typeof GENDERS)[number]["id"]>("female");
  const [lang, setLang] = useState<(typeof LANGS)[number]["id"]>("en");
  const [slow, setSlow] = useState(false);
  const [maxChars, setMaxChars] = useState(300);
  const [cardMax, setCardMax] = useState(80);
  const [available, setAvailable] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dailyCapHit, setDailyCapHit] = useState(false);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultId, setResultId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<SavedPandaVideo[] | null>(null);
  const [emailTargetId, setEmailTargetId] = useState<string | null>(null);
  // When set, the next "Make my video" replaces this draft in place (Edit)
  // rather than saving a brand-new one.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const resultBlob = useRef<Blob | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const voice = `${gender}_${lang}`;
  const rate = slow ? "slow" : "normal";
  const text = readCardText ? cardText : speakText;

  function applyIdea(cat: string, id: string | null, l: string) {
    const idea = pickIdea(cat, id);
    setIdeaId(idea?.id ?? null);
    setCardText(idea?.card ?? "");
    setSpeakText(idea ? ideaSpeech(idea, l) : "");
    setReadCardText(false);
    setCustom(false);
  }

  function chooseCategory(c: string) {
    setCategory(c);
    if (!custom) applyIdea(c, null, lang);
  }

  function chooseLang(l: (typeof LANGS)[number]["id"]) {
    setLang(l);
    const idea = custom ? null : pickIdea(category, ideaId);
    if (idea) setSpeakText(ideaSpeech(idea, l));
  }

  useEffect(() => {
    hostFetch<{ voices: string[]; max_chars: number; card_text_max?: number; available: boolean }>("/voices")
      .then((v) => {
        setMaxChars(v.max_chars);
        if (v.card_text_max) setCardMax(v.card_text_max);
        setAvailable(v.available);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
  }, [router]);

  // Deep link from a video card: ?video=<id>&mode=edit|resend. Applied once,
  // inside the list load below, when the target has arrived. Resend just opens
  // the email panel — the already-sent MP4 and its watch link are untouched.
  const videoParam = search.get("video");
  const videoMode = search.get("mode");
  const deepLinkApplied = useRef(false);

  // Reopen a saved video in the form. Edit (a draft) refills every field and
  // arms replace-on-make below; the fields come from the list API (an older
  // API without them just leaves the maker on its defaults).
  function openForEdit(v: SavedPandaVideo) {
    setCategory(v.category);
    if (v.clip) setClip(v.clip);
    if (v.voice) {
      const [g, l] = v.voice.split("_");
      if (GENDERS.some((x) => x.id === g)) setGender(g as (typeof GENDERS)[number]["id"]);
      if (LANGS.some((x) => x.id === l)) setLang(l as (typeof LANGS)[number]["id"]);
    }
    setCardText(v.cardText ?? "");
    setFromName(v.fromName ?? "");
    setSpeakText(v.speakText ?? "");
    setReadCardText(false);
    setCustom(true);
    setIdeaId(null);
    setEditingId(v.id);
    setError(null);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // The host's saved exports — every made video is kept, so nothing is lost
  // by closing the tab without downloading. Reloaded after each new export.
  useEffect(() => {
    hostFetch<{ videos: SavedPandaVideo[] }>("/panda-videos")
      .then((v) => {
        setSaved(v.videos);
        if (deepLinkApplied.current || !videoParam) return;
        const target = v.videos.find((x) => x.id === videoParam);
        if (!target) return;
        deepLinkApplied.current = true;
        if (videoMode === "resend") setEmailTargetId(target.id);
        else openForEdit(target);
      })
      .catch(() => setSaved([]));
  }, [resultId, videoParam, videoMode]);

  // Arriving from an event page ("Panda video" in its Extras): prefill the
  // wishes from the event, so the host starts from something sendable.
  const eventId = search.get("eventId");
  useEffect(() => {
    if (!eventId) return;
    getEvent(eventId)
      .then((e) => {
        const when = new Intl.DateTimeFormat("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
          timeZone: e.timezone || undefined,
        }).format(new Date(e.startsAt));
        // English letters: the video's font and the English voice have no Hindi.
        const title = romaniseText(e.title);
        const parts = [`Dear friends, you're warmly invited to ${title} on ${when}`];
        if (e.locationName) parts.push(`at ${romaniseText(e.locationName)}`);
        setCardText(title);
        setSpeakText(`${parts.join(" ")}. We'd love to celebrate with you!`.slice(0, 300));
        setCustom(true);
        setIdeaId(null);
      })
      .catch(() => undefined);
  }, [eventId]);

  // Presign the category's five clip previews (the muted animated-bg copies —
  // the export itself uses the full-size originals server-side). The result
  // remembers which category it belongs to, so a switch shows spinners until
  // the new URLs land instead of resetting state synchronously in the effect.
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      PANDA_BG_SLUGS.map((slug) =>
        presignDownload(animatedBgKey(category, slug))
          .then((d) => [slug, d.url] as const)
          .catch(() => null),
      ),
    ).then((entries) => {
      if (!cancelled) setClipUrls({ cat: category, urls: Object.fromEntries(entries.filter((e) => e !== null)) });
    });
    return () => {
      cancelled = true;
    };
  }, [category]);
  const categoryClipUrls = clipUrls.cat === category ? clipUrls.urls : {};

  const problem = useMemo(() => {
    if (!text.trim()) return "Type the message to read aloud first.";
    if (text.length > maxChars) return `Please keep it under ${maxChars} characters — it's ${text.length} now.`;
    if (cardText.length > cardMax) return `The card text goes on the video — keep it under ${cardMax} characters.`;
    return null;
  }, [text, maxChars, cardText, cardMax]);

  async function previewVoice() {
    if (problem) return setError(problem);
    setError(null);
    setPreviewing(true);
    try {
      const { blob } = await hostFetchBlob("/preview-voice", {
        method: "POST",
        body: JSON.stringify({ text, voice, rate }),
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
      const { blob, headers } = await hostFetchBlob("/make-video", {
        method: "POST",
        body: JSON.stringify({
          text,
          voice,
          rate,
          category,
          video: clip,
          // Festivals with their own panda clips (Holi, Hanukkah...); the API
          // falls back to the occasion's shared set when there are none yet.
          occasion: custom ? undefined : (ideaId ?? undefined),
          card_text: cardText || undefined,
          from_name: fromName.trim() || undefined,
        }),
      });
      if (resultUrl) URL.revokeObjectURL(resultUrl);
      resultBlob.current = blob;
      setResultUrl(URL.createObjectURL(blob));
      const newId = headers.get("x-panda-video-id");
      setResultId(newId);
      setEmailTargetId(newId);
      setCopied(false);
      // Editing a draft: the remake is the new video, so drop the original
      // (one card, not a duplicate). Only drafts are editable, so nothing that
      // was sent to anyone is ever deleted here.
      if (editingId && newId && editingId !== newId) {
        const oldId = editingId;
        setEditingId(null);
        try {
          await deletePandaVideo(oldId);
        } catch {
          // The remake is already saved; a failed cleanup just leaves the old
          // draft in the list, which the host can delete by hand.
        }
        setSaved((cur) => (cur ?? []).filter((v) => v.id !== oldId));
      }
    } catch (err) {
      // The free daily cap also offers the Festival pack (renders nothing
      // unless paid upgrades are on for this account).
      if (err instanceof ApiError && err.code === "free_daily_limit") setDailyCapHit(true);
      setError(
        err instanceof ApiError && err.status === 503
          ? "The voiceover service isn't available right now."
          : err instanceof ApiError && err.code === "daily_limit"
            ? "You've made today's videos — more tomorrow!"
            : err instanceof ApiError && err.status === 429
              ? "You've made today's 10 free videos — more tomorrow!"
              : "Couldn't make the video. Please try again.",
      );
    } finally {
      setMaking(false);
    }
  }

  async function deleteVideo(id: string) {
    setDeleting(true);
    try {
      await deletePandaVideo(id);
      setSaved((cur) => (cur ?? []).filter((v) => v.id !== id));
      setConfirmDeleteId(null);
      // The deleted video can't be emailed or linked any more.
      if (emailTargetId === id) setEmailTargetId(null);
      if (resultId === id) setResultId(null);
    } catch {
      setError("Couldn't delete that video. Please try again.");
      setConfirmDeleteId(null);
    } finally {
      setDeleting(false);
    }
  }

  const shareUrl = resultId ? `${typeof window === "undefined" ? "" : window.location.origin}/p/${resultId}` : null;

  async function shareVideo() {
    // The file itself where the OS supports it (WhatsApp et al.), the watch
    // link otherwise, the clipboard as the last resort.
    const file = resultBlob.current
      ? new File([resultBlob.current], "video-greeting.mp4", { type: "video/mp4" })
      : null;
    try {
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      if (shareUrl && navigator.share) {
        await navigator.share({ url: shareUrl });
        return;
      }
    } catch {
      return; // the user closed the share sheet
    }
    await copyLink();
  }

  async function copyLink() {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Cards & greetings"
        title="Video greeting"
        description="Pick an occasion and your wishes are already written — tap Make my video and share it on WhatsApp. Change any words you like."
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
            <h2 className="text-sm font-bold text-zinc-900">1. Pick a clip</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {sortCategoriesFor(CATEGORIES, market).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => chooseCategory(c)}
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
                    {categoryClipUrls[slug] ? (
                      <video
                        src={categoryClipUrls[slug]}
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
            {wishIdeas(category).length > 0 ? (
              <>
                <p className="mt-1 text-xs text-zinc-600">
                  Already written for you — pick one, change any words, or just make the video.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {wishIdeas(category).map((i) => (
                    <button
                      key={i.id}
                      type="button"
                      onClick={() => applyIdea(category, i.id, lang)}
                      aria-pressed={!custom && ideaId === i.id}
                      className={cn(
                        "min-h-9 rounded-full border px-3 text-sm font-semibold",
                        PRESS,
                        !custom && ideaId === i.id
                          ? cn(HUES.rose.solid, INK.border)
                          : "border-zinc-200 bg-white text-zinc-800",
                      )}
                    >
                      {i.label}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            <label className="mt-3 block text-sm font-medium text-zinc-800">
              Text on the card <span className="font-normal text-zinc-500">(written onto the video — optional)</span>
              <textarea
                value={cardText}
                onChange={(e) => {
                  setCardText(e.target.value);
                  setCustom(true);
                }}
                rows={2}
                maxLength={cardMax * 2}
                placeholder="You're invited to our wedding…"
                className={cn(TEXTAREA, "mt-1")}
              />
            </label>
            {hasDevanagari(cardText) ? (
              <p role="status" className="mt-1 text-xs font-semibold text-amber-800">
                Videos can only show English letters for now, so Hindi letters here would be left out. Write it like
                “Shubh Vivah”. The text to read aloud can be in Hindi.
              </p>
            ) : null}
            <p className={cn("mt-1 text-xs", cardText.length > cardMax ? "font-semibold text-red-600" : "text-zinc-600")}>
              {cardText.length}/{cardMax} characters
            </p>
            <label className="mt-3 flex items-center gap-2 text-sm text-zinc-800">
              <input
                type="checkbox"
                checked={readCardText}
                onChange={(e) => {
                  setReadCardText(e.target.checked);
                  setCustom(true);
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
                  setCustom(true);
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
            <label className="mt-3 block text-sm font-medium text-zinc-800">
              Your name <span className="font-normal text-zinc-500">(optional — signs the email and its subject)</span>
              <input
                type="text"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                maxLength={120}
                placeholder="e.g. The Rao family"
                className={cn(TEXTAREA, "mt-1")}
              />
            </label>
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
                onChange={(e) => chooseLang(e.target.value as (typeof LANGS)[number]["id"])}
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
            <label className="mt-3 flex items-center gap-2 text-sm text-zinc-800">
              <input
                type="checkbox"
                checked={slow}
                onChange={(e) => setSlow(e.target.checked)}
                className="size-4 accent-violet-600"
              />
              Slower narration — easier to follow for elderly relatives
            </label>
          </section>

          {editingId ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900">
              <span>Editing a draft — making it again replaces the original.</span>
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="rounded-full px-2 py-0.5 text-xs font-bold text-violet-700 hover:bg-white"
              >
                Start fresh instead
              </button>
            </div>
          ) : null}

          {error ? <p className="text-sm font-medium text-red-600">{error}</p> : null}
          {dailyCapHit ? <FestivalPackCard returnPath="/dashboard/panda-video" /> : null}

          <Button
            type="button"
            onClick={makeVideo}
            disabled={making || !available}
            className={cn("min-h-11 rounded-full font-bold", INK.border, INK.shadowSm, PRESS, HUES.violet.solid)}
          >
            {making ? <Loader2 className="size-4 animate-spin" /> : <Volume2 className="size-4" />}
            {making
              ? "Making your video… (takes a few seconds)"
              : editingId
                ? "Update my video"
                : "Make my video"}
          </Button>
        </div>

        {/* Result */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <section className={cn(STICKER, "p-4")}>
            <h2 className="text-sm font-bold text-zinc-900">Your video greeting</h2>
            {resultUrl ? (
              <div className="mt-3">
                <div className="relative overflow-hidden rounded-2xl">
                  <video src={resultUrl} controls playsInline className="aspect-[9/16] w-full bg-black object-contain" />
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-xs font-semibold text-white">
                    <Volume2 className="size-3" /> Sound on
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    onClick={shareVideo}
                    className={cn("min-h-11 rounded-full font-bold", INK.border, PRESS, HUES.emerald.solid)}
                  >
                    <Share2 className="size-4" />
                    Share
                  </Button>
                  <a href={resultUrl} download="video-greeting.mp4" className="block">
                    <Button variant="outline" className={cn("w-full min-h-11 rounded-full font-bold", PRESS)}>
                      <Download className="size-4" />
                      Download
                    </Button>
                  </a>
                </div>
                {shareUrl ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={copyLink}
                    className={cn("mt-2 w-full min-h-9 rounded-full text-sm font-semibold", PRESS)}
                  >
                    {copied ? <Check className="size-4 text-emerald-600" /> : <Link2 className="size-4" />}
                    {copied ? "Link copied!" : "Copy watch link"}
                  </Button>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-sm text-zinc-600">
                It appears here once it&apos;s made — with your wishes read aloud over the clip.
              </p>
            )}
          </section>

          {saved && saved.length ? (
            <section className={cn(STICKER, "mt-4 p-4")}>
              <h2 className="text-sm font-bold text-zinc-900">Your video greetings</h2>
              <p className="mt-1 text-xs text-zinc-500">Every video you make is saved here with its watch link.</p>
              <ul className="mt-3 space-y-2">
                {saved.map((v) =>
                  confirmDeleteId === v.id ? (
                    // Same two-step delete as greeting cards: the row swaps to
                    // an inline confirmation, never a window.confirm.
                    <li key={v.id} className="rounded-xl border border-red-200 bg-red-50 px-3 py-2">
                      <p className="text-sm font-medium text-red-900">
                        Delete &ldquo;{v.cardText || CATEGORY_LABELS[v.category] || v.category}&rdquo;?
                      </p>
                      <p className="mt-0.5 text-xs text-red-700">
                        Its watch link stops working and any scheduled emails for it are cancelled. This can&apos;t be
                        undone.
                      </p>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => deleteVideo(v.id)}
                          className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          {deleting ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
                          Yes, delete it
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-full px-3 py-1 text-xs font-bold text-zinc-700 hover:bg-white"
                        >
                          Keep it
                        </button>
                      </div>
                    </li>
                  ) : (
                    <li key={v.id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-zinc-900">
                          {v.cardText || CATEGORY_LABELS[v.category] || v.category}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {CATEGORY_LABELS[v.category] ?? v.category} ·{" "}
                          {new Date(v.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                          {v.sentRecipients?.length
                            ? ` · sent to ${v.sentRecipients.length} ${v.sentRecipients.length === 1 ? "person" : "people"}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <a
                          href={`/p/${v.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-full border border-zinc-200 px-3 py-1 text-xs font-bold text-violet-700 hover:bg-violet-50"
                        >
                          Watch
                        </a>
                        {/* Not yet sent = a draft: edit it in place. Already
                            sent: resend-only (the sent MP4 is left untouched). */}
                        {v.sentRecipients?.length ? null : (
                          <button
                            type="button"
                            onClick={() => openForEdit(v)}
                            className={cn(
                              "rounded-full border px-3 py-1 text-xs font-bold hover:bg-violet-50",
                              editingId === v.id ? "border-violet-500 text-violet-700" : "border-zinc-200 text-zinc-700",
                            )}
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEmailTargetId(v.id)}
                          className={cn(
                            "rounded-full border px-3 py-1 text-xs font-bold hover:bg-violet-50",
                            emailTargetId === v.id ? "border-violet-500 text-violet-700" : "border-zinc-200 text-zinc-700",
                          )}
                        >
                          {v.sentRecipients?.length ? "Resend" : "Email"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(v.id)}
                          aria-label={`Delete ${v.cardText || CATEGORY_LABELS[v.category] || v.category}`}
                          className="rounded-full border border-zinc-200 p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </li>
                  ),
                )}
              </ul>
            </section>
          ) : null}

          {emailTargetId ? (
            <PandaEmailPanel
              key={emailTargetId}
              videoId={emailTargetId}
              initialSentRecipients={saved?.find((v) => v.id === emailTargetId)?.sentRecipients ?? []}
            />
          ) : null}
        </aside>
      </div>
    </div>
  );
}
