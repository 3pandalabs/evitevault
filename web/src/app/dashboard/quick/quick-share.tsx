"use client";

import { Check, Copy, ExternalLink, Gift, Loader2, RefreshCw, Share2, Sparkles, Video } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { hostFetchBlob, listPublicTemplates, listTemplates, type Template } from "@/lib/api/host";
import { ANIMATED_BACKGROUNDS, clipAccentInk, clipAccentSoft, PANDA_BG_SLUGS } from "@/lib/animatedBg";
import { resolveCardDesign, type CardContent } from "@/lib/card/spec";
import { CATEGORY_LABELS, sortCategoriesFor } from "@/lib/templateCategories";
import { MONEY_AMOUNTS, MONEY_APPS, normaliseHandle, parseAmount, parseContact, payLink, type MoneyApp } from "@/lib/sendMoney";
import { ideaSpeech, pickIdea, wishIdeas } from "@/lib/videoWishes";
import { clearDraft, parseQuickDraft, readDraftRaw, writeDraft } from "@/lib/tryDraft";
import { Button } from "@/components/ui/button";
import { HindiField } from "@/components/hindi/HindiField";
import { HindiSwitch } from "@/components/hindi/HindiSwitch";
import { useHindiTyping } from "@/lib/hindi/load";
import { romaniseText } from "@/lib/hindi/romanise";
import { hasDevanagari } from "@/lib/hindi/script";
import { cn } from "@/lib/utils";
import { GreetingCard } from "../greetings/greeting-card";
import { useMarket } from "@/lib/visitorMarket";
import { useMe } from "../me-context";
import { freeOnlyAccount } from "@/lib/appPayments";
import { HUES, INK, PRESS, STICKER } from "../palette";
import { PageHeader } from "../ui";
import { FestivalPackCard } from "../upgrade-card";

// Quick greeting (was "Quick share"; route and identifiers unchanged): the minimum-effort path. Tap an occasion and a wish — a card
// and a video greeting are ready with the words already written; Share opens
// the phone's share sheet (WhatsApp). Nothing to fill in; the name and words
// are optional to change. Nothing is saved as a greeting: the card is drawn
// and shared from the browser, and the video goes through the same
// POST /make-video as the Video greeting page (so it lands in that page's list
// and counts toward its daily cap). The full editors stay where they are.

const CATEGORIES = Object.keys(CATEGORY_LABELS).filter((c) => c !== "general");

// The moving background a wish starts on, when the occasion has a clip that
// matches it better than the first one (Holi gets colour, not diyas).
const IDEA_CLIP: Record<string, string> = {
  diwali: "diyas",
  holi: "holi-colors",
  ganesh: "temple-bells",
  navratri: "rangoli-bloom",
  rakhi: "marigold-garlan",
  eid: "marigold-garlan",
  "eid-invite": "marigold-garlan",
  "rakhi-invite": "marigold-garlan",
  garba: "rangoli-bloom",
  lohri: "diyas",
  pongal: "rangoli-bloom",
  onam: "rangoli-bloom",
  hanukkah: "lantern-snow",
  kwanzaa: "fireplace-stocking",
  winter: "snow-globe",
};

/** The occasion's animated clips, the idea's best match first. */
function clipsFor(category: string, ideaId: string | null): { category: string; slug: string; accent: string }[] {
  const own = ANIMATED_BACKGROUNDS[category] ?? [];
  const first = ideaId ? IDEA_CLIP[ideaId] : undefined;
  const ordered = first ? [...own.filter((c) => c.slug === first), ...own.filter((c) => c.slug !== first)] : own;
  return ordered.map((c) => ({ category, slug: c.slug, accent: c.accent }));
}

const TEXTAREA =
  "w-full rounded-2xl border border-zinc-200 bg-white p-3 text-sm text-zinc-900 shadow-sm focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:outline-none";

/**
 * The Quick greeting screen. Signed in at /dashboard/quick; signed out at
 * /try/quick with `onSignUpGate`, where the card preview is watermarked, the
 * video and every export open the sign-up modal, and the choices are kept as
 * a local draft (lib/tryDraft) that the signed-in screen picks up once after
 * sign-up. Rendered only on the client (both parents wait for the token
 * check), so reading the draft in a state initialiser is safe.
 */
export function QuickShare({ onSignUpGate }: { onSignUpGate?: () => void } = {}) {
  const router = useRouter();
  const me = useMe();
  const market = useMarket();
  const signedOut = Boolean(onSignUpGate);
  const [restored] = useState(() => parseQuickDraft(readDraftRaw("quick")));
  const [category, setCategory] = useState(() => restored?.category ?? "festival");
  const [ideaId, setIdeaId] = useState<string | null>(() =>
    restored ? restored.ideaId : (pickIdea("festival")?.id ?? null),
  );
  const [hindi, setHindi] = useState(() => restored?.hindi ?? false);
  const [custom, setCustom] = useState(() => restored?.custom ?? false);
  // The host's own words, once `custom`; until then the occasion's (below).
  const [ownTitle, setTitle] = useState(() => (restored ? restored.title : (pickIdea("festival")?.card ?? "")));
  const [ownMessage, setMessage] = useState(() => (restored ? restored.message : (pickIdea("festival")?.speak ?? "")));
  const [fromName, setFromName] = useState(() => restored?.fromName ?? "");
  const nameTouched = useRef(Boolean(restored?.fromName));

  // With Hindi typing on, the ready-made wishes are in Hindi too. Fetched
  // then, not before; the English words show until they arrive.
  const hindiWords = useHindiTyping();
  const [hindiIdea, setHindiIdea] = useState<((id: string) => { title: string; message: string } | null) | null>(null);
  useEffect(() => {
    if (!hindiWords) return;
    let live = true;
    import("@/lib/hindi/wording").then((m) => live && setHindiIdea(() => m.hindiIdea), () => {});
    return () => {
      live = false;
    };
  }, [hindiWords]);
  const inHindi = !custom && hindiWords && ideaId ? (hindiIdea?.(ideaId) ?? null) : null;
  // Not from ownTitle when the occasion has words: a restored draft may hold
  // Hindi ones from before the switch was turned off.
  const ready = !custom && ideaId ? pickIdea(category, ideaId) : null;
  const title = inHindi?.title ?? ready?.card ?? ownTitle;
  const message = inHindi?.message ?? ready?.speak ?? ownMessage;
  /** First change to the words: both boxes become the host's own. */
  function ownWords(next: { title?: string; message?: string }) {
    setTitle(next.title ?? title);
    setMessage(next.message ?? message);
    setCustom(true);
  }

  // Signed out: keep the choices as the /try draft. Signed in: a draft left
  // by sign-up was just restored above, so it has done its job.
  useEffect(() => {
    if (!signedOut && restored) clearDraft("quick");
  }, [signedOut, restored]);
  // Only once the visitor has done something (or a draft was restored), so
  // an untouched visit leaves nothing to "continue" next time.
  const touched = useRef(Boolean(restored));
  const touch = () => {
    touched.current = true;
  };
  useEffect(() => {
    if (!signedOut || !touched.current) return;
    writeDraft("quick", { v: 1, category, ideaId, title, message, fromName, custom, hindi, savedAt: Date.now() });
  }, [signedOut, category, ideaId, title, message, fromName, custom, hindi]);

  const [templates, setTemplates] = useState<Template[]>([]);
  const [designIndex, setDesignIndex] = useState(0);
  // Cards start animated (a moving background behind the design); "Still card"
  // turns it off. bgIndex walks the occasion's clips.
  const [animated, setAnimated] = useState(true);
  const [bgIndex, setBgIndex] = useState(0);

  const [clipIndex, setClipIndex] = useState(0);
  const [making, setMaking] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoId, setVideoId] = useState<string | null>(null);
  const videoBlob = useRef<Blob | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [dailyCapHit, setDailyCapHit] = useState(false);

  useEffect(() => {
    (signedOut ? listPublicTemplates : listTemplates)()
      .then((d) => setTemplates(d.templates))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
  }, [router, signedOut]);

  // Sign the card with the host's name until they change it.
  useEffect(() => {
    if (!nameTouched.current && me?.displayName) setFromName(me.displayName);
  }, [me]);

  function apply(cat: string, id: string | null) {
    const idea = pickIdea(cat, id);
    setIdeaId(idea?.id ?? null);
    setTitle(idea?.card ?? CATEGORY_LABELS[cat] ?? "");
    setMessage(idea?.speak ?? "");
    setCustom(false);
    clearVideo();
  }

  function chooseCategory(c: string) {
    setCategory(c);
    setDesignIndex(0);
    setBgIndex(0);
    setClipIndex(0);
    apply(c, null);
  }

  function clearVideo() {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    setVideoId(null);
    videoBlob.current = null;
    setVideoError(null);
  }

  // Designs for the occasion (any design when it has none).
  const designs = useMemo(() => {
    const own = templates.filter((t) => t.category === category);
    return own.length ? own : templates;
  }, [templates, category]);
  const template = designs.length ? designs[designIndex % designs.length] : null;

  const clips = clipsFor(category, ideaId);
  const clip = animated && clips.length ? clips[bgIndex % clips.length] : null;
  // Over a clip, the artwork and text recolour to the clip's own colour so the
  // card sits naturally on the video — the same rule as the Greetings editor.
  const palette = template
    ? clip
      ? {
          ...template.theme.palette,
          accent: clipAccentInk(clip.accent),
          text: clipAccentInk(clip.accent),
          muted: clipAccentSoft(clip.accent),
        }
      : template.theme.palette
    : null;

  const design = template
    ? resolveCardDesign(template.theme.card, { showQr: false, eyebrow: "" })
    : null;
  const content: CardContent = {
    title: title.trim() || "Best wishes",
    hostName: fromName.trim() || null,
    hostPrefix: "From",
    dateLine: "",
    timeLine: null,
    locationName: null,
    message: message.trim() || null,
    url: "",
  };

  // What the video reads aloud: the idea's Hindi words for the Hindi voice
  // (until the host writes their own), otherwise the message on the card.
  const idea = pickIdea(category, ideaId);
  const spoken = !custom && idea ? ideaSpeech(idea, hindi ? "hi" : "en") : message.trim() || title.trim();
  // The video's font has English letters only (the API drops the rest), so it
  // gets the English heading, or the Hindi one spelt in English letters.
  const hindiTitle = hasDevanagari(title);
  const videoTitle = !hindiTitle ? title.trim() : !custom && idea ? idea.card : romaniseText(title.trim());

  async function makeVideo() {
    // Video greetings stay signed-in only (they cost a render and count
    // toward a per-account daily cap).
    if (onSignUpGate) return onSignUpGate();
    if (!spoken) return setVideoError("Write a few words first.");
    clearVideo();
    setMaking(true);
    try {
      const { blob, headers } = await hostFetchBlob("/make-video", {
        method: "POST",
        body: JSON.stringify({
          text: spoken.slice(0, 300),
          voice: hindi || hasDevanagari(spoken) ? "female_hi" : "female_en",
          rate: "normal",
          category,
          video: PANDA_BG_SLUGS[clipIndex % PANDA_BG_SLUGS.length],
          // Festivals with their own panda clips (Holi, Eid...); the API
          // falls back to the occasion's shared set when there are none yet.
          occasion: ideaId ?? undefined,
          card_text: videoTitle.slice(0, 80) || undefined,
          from_name: fromName.trim() || undefined,
        }),
      });
      videoBlob.current = blob;
      setVideoUrl(URL.createObjectURL(blob));
      setVideoId(headers.get("x-panda-video-id"));
    } catch (err) {
      // The free daily cap also offers the Festival pack (renders nothing
      // unless paid upgrades are on for this account).
      if (err instanceof ApiError && err.code === "free_daily_limit") setDailyCapHit(true);
      setVideoError(
        err instanceof ApiError && err.status === 503
          ? "The voiceover service isn't available right now."
          : err instanceof ApiError && err.code === "daily_limit"
            ? "You've made today's videos — more tomorrow!"
            : err instanceof ApiError && err.status === 429
              ? "You've made today's free videos — more tomorrow!"
              : "Couldn't make the video. Please try again.",
      );
    } finally {
      setMaking(false);
    }
  }

  async function shareVideo() {
    const file = videoBlob.current
      ? new File([videoBlob.current], "video-greeting.mp4", { type: "video/mp4" })
      : null;
    const link = videoId ? `${window.location.origin}/p/${videoId}` : null;
    try {
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      if (link && navigator.share) {
        await navigator.share({ url: link, text: title });
        return;
      }
    } catch {
      return; // share sheet closed
    }
    if (link) window.open(`https://wa.me/?text=${encodeURIComponent(`${title}\n${link}`)}`, "_blank", "noopener");
  }

  const ideas = wishIdeas(category);

  return (
    <div onClickCapture={touch} onChangeCapture={touch} onKeyDownCapture={touch}>
      <PageHeader
        eyebrow="Cards & greetings"
        title="Quick greeting"
        description="Tap an occasion — your card and video are ready. Hit Share and send it on WhatsApp."
      />

      {/* 1. Occasion + wish */}
      <section className={cn(STICKER, "p-4")}>
        <div className="flex flex-wrap gap-2">
          {sortCategoriesFor(CATEGORIES, market).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => chooseCategory(c)}
              aria-pressed={c === category}
              className={cn(
                "min-h-11 rounded-full border px-3 text-sm font-semibold",
                PRESS,
                c === category ? cn(HUES.violet.solid, INK.border) : "border-zinc-200 bg-white text-zinc-800",
              )}
            >
              {CATEGORY_LABELS[c]}
            </button>
          ))}
        </div>
        {ideas.length > 1 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {ideas.map((i) => (
              <button
                key={i.id}
                type="button"
                onClick={() => {
                  apply(category, i.id);
                  setBgIndex(0);
                }}
                aria-pressed={!custom && ideaId === i.id}
                className={cn(
                  "min-h-11 rounded-full border px-3 text-sm font-semibold",
                  PRESS,
                  !custom && ideaId === i.id ? cn(HUES.rose.solid, INK.border) : "border-zinc-200 bg-white text-zinc-800",
                )}
              >
                {i.label}
              </button>
            ))}
          </div>
        ) : null}

        <HindiSwitch className="mt-3" />

        <details className="mt-3 rounded-2xl border border-zinc-200 bg-white/70 p-3">
          <summary className="cursor-pointer text-sm font-semibold text-zinc-800">
            Change the words or your name (optional)
          </summary>
          {/* Labels stand apart from their boxes: a box may have spelling
              buttons under it, which a wrapping label would swallow. */}
          <label htmlFor="quick-title" className="mt-3 block text-sm font-medium text-zinc-800">
            Heading
          </label>
          <HindiField
            bare
            id="quick-title"
            value={title}
            onValue={(v) => ownWords({ title: v })}
            maxLength={80}
            className={cn(TEXTAREA, "mt-1")}
          />
          <label htmlFor="quick-message" className="mt-3 block text-sm font-medium text-zinc-800">
            Message
          </label>
          <HindiField
            bare
            id="quick-message"
            value={message}
            onValue={(v) => ownWords({ message: v })}
            rows={3}
            maxLength={300}
            className={cn(TEXTAREA, "mt-1")}
          />
          <label htmlFor="quick-from" className="mt-3 block text-sm font-medium text-zinc-800">
            From
          </label>
          <HindiField
            bare
            id="quick-from"
            value={fromName}
            onValue={(v) => {
              nameTouched.current = true;
              setFromName(v);
            }}
            maxLength={120}
            placeholder="e.g. The Rao family"
            className={cn(TEXTAREA, "mt-1")}
          />
        </details>
      </section>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {/* 2. Card */}
        <section className={cn(STICKER, "min-w-0 p-4")}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-zinc-900">Greeting card</h2>
            {designs.length > 1 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDesignIndex((i) => i + 1)}
                className={cn("rounded-full", PRESS)}
              >
                <RefreshCw className="size-4" />
                Another design
              </Button>
            ) : null}
          </div>
          {clips.length ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {animated && clips.length > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setBgIndex((i) => i + 1)}
                  className={cn("rounded-full", PRESS)}
                >
                  <Sparkles className="size-4" />
                  Another animation
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={!animated}
                onClick={() => setAnimated((a) => !a)}
                className={cn("rounded-full", PRESS)}
              >
                {animated ? "Still card" : "Make it move"}
              </Button>
            </div>
          ) : null}
          <div className="mt-3">
            {template && design && palette ? (
              <GreetingCard
                key={template.id}
                design={design}
                palette={palette}
                fonts={{ heading: template.theme.fonts.heading, body: template.theme.fonts.body }}
                content={content}
                art={template.theme.art ?? "plain"}
                // The design's own cover artwork is treated as chosen: Quick
                // share has no template picker, so this one card is the only
                // place the design shows. Without this, over an animated clip
                // the card goes heroless (the clip becomes "the artwork") and
                // every design collapses to the same clip-recoloured text — so
                // "Another design" looked like it did nothing. Marking it
                // chosen draws each design's artwork (and its own colours)
                // inside the frame over the clip, so cycling reads as a
                // visibly different card. Still cards (no clip) already show
                // the design and ignore this flag.
                artChosen
                templateId={template.id}
                animatedBg={clip ? { category: clip.category, slug: clip.slug } : null}
                onSignUpGate={onSignUpGate}
              />
            ) : (
              <div className="flex aspect-[4/5] items-center justify-center rounded-2xl bg-zinc-100">
                <Loader2 className="size-5 animate-spin text-zinc-400" />
              </div>
            )}
          </div>
        </section>

        {/* 3. Video */}
        <section className={cn(STICKER, "min-w-0 p-4")}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-zinc-900">Video greeting</h2>
            <label className="flex items-center gap-2 text-sm text-zinc-800">
              <input
                type="checkbox"
                checked={hindi}
                onChange={(e) => {
                  setHindi(e.target.checked);
                  clearVideo();
                }}
                className="size-4 accent-violet-600"
              />
              Hindi voice
            </label>
          </div>
          {videoUrl ? (
            <div className="mt-3 space-y-3">
              <video src={videoUrl} controls playsInline className="mx-auto max-h-[60vh] rounded-2xl" />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={shareVideo}
                  className={cn("min-h-11 rounded-full font-bold", INK.border, PRESS, HUES.emerald.solid)}
                >
                  <Share2 className="size-4" />
                  Share video
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setClipIndex((i) => i + 1);
                    clearVideo();
                  }}
                  className={cn("min-h-11 rounded-full", PRESS)}
                >
                  <RefreshCw className="size-4" />
                  Another clip
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <p className="text-sm text-zinc-600">
                Pandas celebrate while a warm voice reads your wishes. Ready in a few seconds.
              </p>
              <Button
                type="button"
                onClick={makeVideo}
                disabled={making}
                className={cn("min-h-11 rounded-full font-bold", INK.border, PRESS, HUES.violet.solid)}
              >
                {making ? <Loader2 className="size-4 animate-spin" /> : <Video className="size-4" />}
                {making ? "Making your video…" : "Make the video"}
              </Button>
            </div>
          )}
          {hindiTitle ? (
            <p className="mt-2 text-xs text-zinc-600">
              Videos can only show English letters for now, so this one will say “{videoTitle}”. The voice can read Hindi.
            </p>
          ) : null}
          {videoError ? <p className="mt-2 text-sm font-medium text-red-600">{videoError}</p> : null}
          {dailyCapHit ? (
            <div className="mt-3">
              <FestivalPackCard returnPath="/dashboard/quick" />
            </div>
          ) : null}
        </section>
      </div>

      {/* Signed out: no money links at all; the try flow is card-only. */}
      {/* Venmo / Cash App / PayPal are US money apps: none signed out or in a free-only market (India). */}
      {signedOut || freeOnlyAccount(me) ? null : <SendMoney note={title.trim()} />}

      {/* Quick greeting is the fast lane; the full tools live on Cards & greetings. */}
      <section className={cn(STICKER, "mt-5 p-4")}>
        <h2 className="text-sm font-bold text-zinc-900">Want more?</h2>
        <p className="mt-1 text-sm text-zinc-700">
          A greeting card has every design, your own photo, your own colours, and can email the card to a whole list
          or send it on a date you choose. A video greeting lets you pick the clip, voice and music.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href={signedOut ? "/try/greeting" : "/dashboard/greetings/new"}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-bold",
              HUES.rose.solid,
              INK.border,
              PRESS,
            )}
          >
            <Gift className="size-4" aria-hidden />
            Make a greeting card
          </Link>
          {signedOut ? null : (
            <Link
              href="/dashboard/panda-video"
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-bold",
                HUES.violet.solid,
                INK.border,
                PRESS,
              )}
            >
              <Video className="size-4" aria-hidden />
              Make a video greeting
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}

// Optional: pay the recipient directly in their money app. We only open a
// prefilled link; the money never passes through RsvpVault.
function SendMoney({ note }: { note: string }) {
  const [app, setApp] = useState<MoneyApp>("venmo");
  const [handle, setHandle] = useState("");
  // "username" = prefilled pay link; "contact" = they may not have the app:
  // the sender pays their phone or email inside the app, which invites them.
  const [mode, setMode] = useState<"username" | "contact">("username");
  const [contact, setContact] = useState("");
  const [copied, setCopied] = useState(false);
  const [amount, setAmount] = useState("21");
  const link = payLink(app, handle, amount, note);
  const handleBad = handle.trim() !== "" && !normaliseHandle(app, handle);
  const amountBad = amount.trim() !== "" && parseAmount(amount) === null;
  const appLabel = MONEY_APPS.find((a) => a.id === app)?.label ?? "";
  const appHome = MONEY_APPS.find((a) => a.id === app)?.home ?? "";
  const contactOk = parseContact(contact);
  const contactBad = contact.trim() !== "" && !contactOk;
  const amt = parseAmount(amount);

  async function copyContact() {
    if (!contactOk) return;
    await navigator.clipboard.writeText(contactOk).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <details className={cn(STICKER, "mt-5 p-4")}>
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-bold text-zinc-900">
        <Gift className="size-4 text-emerald-600" aria-hidden />
        Send money too (optional)
      </summary>
      <p className="mt-2 text-xs text-zinc-600">
        You pay them directly in {appLabel || "your app"} — RsvpVault never touches the money. Then share your card or
        video as usual.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {MONEY_APPS.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => setApp(a.id)}
            aria-pressed={app === a.id}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm font-semibold",
              PRESS,
              app === a.id ? cn(HUES.emerald.solid, INK.border) : "border-zinc-200 bg-white text-zinc-800",
            )}
          >
            {a.label}
          </button>
        ))}
      </div>
      {mode === "username" ? (
        <>
          <label className="mt-3 block text-sm font-medium text-zinc-800">
            Their {appLabel}
            <input
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder={MONEY_APPS.find((a) => a.id === app)?.placeholder}
              autoCapitalize="none"
              autoCorrect="off"
              maxLength={60}
              className={cn(TEXTAREA, "mt-1")}
            />
          </label>
          {handleBad ? (
            <p className="mt-1 text-xs font-semibold text-red-600">That doesn&apos;t look like a {appLabel} name.</p>
          ) : null}
          <button
            type="button"
            onClick={() => setMode("contact")}
            className="mt-2 min-h-11 text-left text-sm font-semibold text-emerald-700 underline"
          >
            Don&apos;t know their {appLabel}, or they don&apos;t have it? Use their phone or email
          </button>
        </>
      ) : (
        <>
          <label className="mt-3 block text-sm font-medium text-zinc-800">
            Their phone or email
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="(201) 555-0123 or name@example.com"
              autoCapitalize="none"
              autoCorrect="off"
              maxLength={120}
              className={cn(TEXTAREA, "mt-1")}
            />
          </label>
          {contactBad ? (
            <p className="mt-1 text-xs font-semibold text-red-600">Enter a phone number or an email address.</p>
          ) : null}
          <button
            type="button"
            onClick={() => setMode("username")}
            className="mt-2 min-h-11 text-left text-sm font-semibold text-emerald-700 underline"
          >
            I know their {appLabel} username
          </button>
        </>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {MONEY_AMOUNTS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setAmount(String(n))}
            aria-pressed={amount === String(n)}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm font-semibold",
              PRESS,
              amount === String(n) ? cn(HUES.amber.solid, INK.border) : "border-zinc-200 bg-white text-zinc-800",
            )}
          >
            ${n}
          </button>
        ))}
        <label className="flex items-center gap-1 text-sm text-zinc-800">
          $
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="numeric"
            aria-label="Amount in dollars"
            className="min-h-11 w-24 rounded-full border border-zinc-200 bg-white px-3 text-sm"
          />
        </label>
      </div>
      {amountBad ? <p className="mt-1 text-xs font-semibold text-red-600">Use a whole dollar amount up to $2,000.</p> : null}
      {mode === "username" ? (
        <a
          href={link ?? undefined}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={!link}
          onClick={(e) => {
            if (!link) e.preventDefault();
          }}
          className={cn(
            "mt-4 inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-bold",
            link ? cn(HUES.emerald.solid, INK.border, PRESS) : "cursor-not-allowed bg-zinc-100 text-zinc-500",
          )}
        >
          <ExternalLink className="size-4" aria-hidden />
          {link ? `Pay $${amt} in ${appLabel}` : `Enter their ${appLabel} to pay`}
        </a>
      ) : (
        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Copy their {contactOk ?? "phone or email"}.</li>
            <li>Open {appLabel}, tap Pay or Send, paste it and send {amt ? `$${amt}` : "the amount"}.</li>
            <li>
              Not on {appLabel} yet? {appLabel} texts or emails them a link to claim it, so you don&apos;t need their
              username.
            </li>
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={copyContact}
              disabled={!contactOk}
              className={cn("min-h-11 rounded-full", PRESS)}
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "Copied" : "Copy"}
            </Button>
            <a
              href={appHome}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-bold",
                HUES.emerald.solid,
                INK.border,
                PRESS,
              )}
            >
              <ExternalLink className="size-4" aria-hidden />
              Open {appLabel}
            </a>
          </div>
        </div>
      )}
    </details>
  );
}

