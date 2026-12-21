"use client";

import { applyPalette, GIFEncoder, quantize } from "gifenc";
import { Clock, Download, Film, Loader2, Mail, Share2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import {
  cancelScheduledSend,
  getGreeting,
  listScheduledSends,
  makeAnimatedVideoFile,
  scheduleGreeting,
  sendGreeting,
  type ScheduledSend,
  type SentRecipient,
} from "@/lib/api/host";
import { cardHasHindi, ensureCardFonts, loadImage, rasterizeSvg } from "@/lib/card/assets";
import { artRasterSize, drawCardToCanvas, photoOverflow, renderCardOverlay, renderCardToBlob, type CardFonts } from "@/lib/card/render";
import { videoFileName, type AnimatedTarget } from "@/lib/animatedCard";
import { SITE_URL } from "@/lib/site";
import { downloadBlob } from "../animated-share";
import { cn } from "@/lib/utils";
import { drawMotion, makeParticles, motionForArt, MOTIONS, motionLabel, type MotionKind } from "@/lib/card/motion";
import { CARD_SIZES, type CardContent, type CardDesign, type CardPalette } from "@/lib/card/spec";
import { CoverArt } from "@/lib/coverArt";
import { AnimatedOverlay } from "@/components/animated-overlay";
import { AnimatedBackdrop } from "../animated-backdrop";
import { animatedBgSeed, findAnimatedBg, isLightClip } from "@/lib/animatedBg";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function parseEmails(raw: string): string[] {
  return Array.from(new Set(raw.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      // Strip the "data:<type>;base64," prefix — the gateway wants raw base64.
      resolve(res.slice(res.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * A greeting's card — the live preview and the two ways it leaves the app.
 *
 * A greeting has no public page, so the rendered image IS the thing you send.
 * Both preview and export come from the same `drawCardToCanvas`/`renderCardToBlob`
 * pair the event designer uses, so what downloads is exactly what's on screen.
 * No upload and no QR: nothing server-side owns this image, and there's no link
 * for a code to resolve to (design.showQr is forced off by the caller).
 */
export function GreetingCard({
  design,
  palette,
  fonts,
  content,
  art,
  photoSrc,
  greetingId,
  initialRecipients,
  unsaved,
  templateId,
  animatedBg,
  artChosen,
  onPhotoPan,
  initialMotion,
  onMotionChange,
  onSignUpGate,
}: {
  design: CardDesign;
  palette: CardPalette;
  fonts: CardFonts;
  content: CardContent;
  art: string;
  /** An uploaded cover photo (object URL). Fills the card frame when set,
   *  taking the artwork's place. Client-side only — not persisted. */
  photoSrc?: string | null;
  /** When present, the card can be emailed. Only a saved greeting has an id. */
  greetingId?: string;
  /** Addresses this greeting has already been emailed to, shown and appended to. */
  initialRecipients?: SentRecipient[];
  /**
   * True when the form has edits since the last save. Sending or scheduling
   * while dirty would email the card's title/message as they're saved on the
   * server right now — not what's on screen — since the server fills them in
   * from the greeting row when the request doesn't say otherwise. Blocking
   * with a clear reason beats a card whose image and subject line disagree.
   */
  unsaved?: boolean;
  /** The chosen template's id — part of the backdrop-variant seed
   *  (animatedBgSeed), so switching designs changes which clip shows. */
  templateId?: string | null;
  /** The host's explicit background clip (the clip cards in the design
   *  browser). Absent or null = no video; designs themselves are static. */
  animatedBg?: { category: string; slug: string } | null;
  /** True when the host explicitly picked a cover artwork. Over an animated
   *  backdrop the hero is normally skipped (the video is the artwork), but an
   *  explicit pick must still appear — see heroArt in card/render. */
  artChosen?: boolean;
  /** Lets the host drag a cover-fit photo around inside the card shape.
   *  Same contract as the invitation designer's CardCanvas. */
  onPhotoPan?: (offset: { offsetX: number; offsetY: number }) => void;
  /** The saved motion, when reopening a greeting the host gave an explicit one.
   *  Absent seeds the art's default motion (motionForArt), same as a new card. */
  initialMotion?: MotionKind;
  /** Reports the host's motion pick up to the form so it persists with the
   *  greeting — otherwise the emailed "See it animated" page, which has no
   *  picker, can't replay the animation the host actually chose. */
  onMotionChange?: (kind: MotionKind) => void;
  /** Signed-out preview (/try): the card draws a diagonal "PREVIEW" mark and
   *  Download, GIF, Share and Send never export anything; each calls this,
   *  which opens the sign-up modal. Absent = the normal signed-in card. */
  onSignUpGate?: () => void;
}) {
  const gated = Boolean(onSignUpGate);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const artHostRef = useRef<HTMLDivElement>(null);
  const [artImg, setArtImg] = useState<{ key: string; img: HTMLImageElement } | null>(null);
  const [loadedPhoto, setLoadedPhoto] = useState<{ src: string; img: HTMLImageElement } | null>(null);
  const [fontsReadyKey, setFontsReadyKey] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "download" | "share" | "send" | "gif" | "video">(null);
  const [error, setError] = useState<string | null>(null);
  // The card's motion layer. Defaults to a fitting animation for the artwork;
  // the host can change it or turn it off. The GIF export bakes it in.
  const [motion, setMotion] = useState<MotionKind>(() => initialMotion ?? motionForArt(art));
  // Until the host picks a motion it tracks the artwork's own default, so the
  // preview shows exactly what the public "See it animated" page will — that
  // page recomputes the same motionForArt(art) when nothing was saved. A pick
  // here, or one restored from a saved greeting, freezes it.
  const motionTouched = useRef(initialMotion !== undefined);
  useEffect(() => {
    if (!motionTouched.current) setMotion(motionForArt(art));
  }, [art]);

  const [showSend, setShowSend] = useState(false);
  const [recipients, setRecipients] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendDone, setSendDone] = useState<string | null>(null);
  // Who the card has already been emailed to — seeded from the saved greeting
  // and appended with each send's response.
  const [sentRecipients, setSentRecipients] = useState<SentRecipient[]>(initialRecipients ?? []);
  // "Send later": a future time to queue the email for, plus the pending queue.
  const [sendLater, setSendLater] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduled, setScheduled] = useState<ScheduledSend[]>([]);

  // Load the pending queue once the panel belongs to a saved greeting.
  useEffect(() => {
    if (!greetingId) return;
    let cancelled = false;
    listScheduledSends(greetingId)
      .then((d) => {
        if (!cancelled) setScheduled(d.scheduled);
      })
      .catch(() => {
        /* a missing queue just shows nothing — not worth an error */
      });
    return () => {
      cancelled = true;
    };
  }, [greetingId]);

  // While something is still pending, poll for it firing — the dispatch job
  // runs server-side every minute, so a host watching the page would
  // otherwise see the item sit in "Scheduled" forever even after it has
  // actually gone out and moved into "Already sent to".
  useEffect(() => {
    if (!greetingId || scheduled.length === 0) return;
    let cancelled = false;
    const poll = () => {
      Promise.all([listScheduledSends(greetingId), getGreeting(greetingId)])
        .then(([sched, greeting]) => {
          if (cancelled) return;
          setScheduled(sched.scheduled);
          setSentRecipients(greeting.sentRecipients ?? []);
        })
        .catch(() => {
          /* a missed poll just tries again next tick */
        });
    };
    const id = setInterval(poll, 20_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [greetingId, scheduled.length]);

  // The shape's own fill (themeOverrides.card.shapeFill) is applied by colouring
  // the artwork's backdrop: the art cover-fits the frame, so its backdrop fills
  // the shape — no renderer change, and the exported/emailed image and the
  // public page all pick it up because they share this one rasterised bitmap.
  const artBg = design.shapeFill ?? palette.bg;
  const artPalette = design.shapeFill ? { ...palette, bg: artBg } : palette;
  const artKey = `${art}|${design.ratio}|${design.frame}|${design.artPlacement}|${artBg}|${palette.accent}|${palette.muted}|${palette.text}`;
  const hindi = cardHasHindi(content);
  const fontKey = `${fonts.heading}|${fonts.body}|${hindi}`;
  const readyArt = artImg?.key === artKey ? artImg.img : null;
  const photoImg = loadedPhoto && loadedPhoto.src === photoSrc ? loadedPhoto.img : null;

  // The uploaded cover photo, decoded for the canvas. Takes the artwork's place
  // in the card frame when present.
  useEffect(() => {
    if (!photoSrc) {
      setLoadedPhoto(null);
      return;
    }
    let cancelled = false;
    loadImage(photoSrc)
      .then((img) => {
        if (!cancelled) setLoadedPhoto({ src: photoSrc, img });
      })
      .catch(() => {
        /* a bad image just leaves the artwork in place */
      });
    return () => {
      cancelled = true;
    };
  }, [photoSrc]);

  // The template's artwork is SVG; the renderer draws bitmaps. Rasterise it once
  // at full card width and reuse that for both the preview and the export.
  useEffect(() => {
    let cancelled = false;
    const svg = artHostRef.current?.querySelector("svg");
    if (!svg) return;
    const { width, height } = artRasterSize(design);
    rasterizeSvg(svg as SVGSVGElement, width, height)
      .then((img) => {
        if (!cancelled) setArtImg({ key: artKey, img });
      })
      .catch(() => {
        /* Falls back to a flat accent wash — not worth an error. */
      });
    return () => {
      cancelled = true;
    };
  }, [artKey, design.ratio]);

  useEffect(() => {
    let cancelled = false;
    ensureCardFonts([fonts.heading, fonts.body], hindi).finally(() => {
      if (!cancelled) setFontsReadyKey(fontKey);
    });
    return () => {
      cancelled = true;
    };
  }, [fonts.heading, fonts.body, hindi, fontKey]);

  const assets = useMemo(
    () => ({ photo: photoImg as CanvasImageSource | null, art: readyArt, qr: null }),
    [photoImg, readyArt],
  );

  // A backdrop plays ONLY when the host explicitly picked a clip. Designs are
  // static — the old "curated animated" template flag no longer auto-starts a
  // video (that era's panda surprise is exactly what the explicit picker
  // replaced).
  const backdrop = animatedBg ?? null;
  const hasBackdrop = Boolean(backdrop);
  const darkInk = isLightClip(findAnimatedBg(backdrop)?.accent);

  // --- animated background: share as an MP4 (lib/animatedCard.ts) ----------
  // A saved greeting renders under its own prefix; Quick greeting and a new,
  // unsaved greeting under the host's (quick-cards/). The video is made from
  // what is on screen; `videoSig` ties a made video to the exact card it shows.
  const videoTarget: AnimatedTarget = greetingId ? { kind: "greeting", id: greetingId } : { kind: "quick" };
  const videoSig = backdrop
    ? JSON.stringify([design, palette, fonts, content, art, photoSrc ?? null, backdrop, Boolean(artChosen), greetingId ?? null])
    : null;
  const [video, setVideo] = useState<{ sig: string; file: File } | null>(null);
  const readyVideo = video && video.sig === videoSig ? video.file : null;
  const [note, setNote] = useState<string | null>(null);
  // The greeting's view page, which plays the animation, as the share text.
  const viewUrl = greetingId && backdrop && !unsaved ? `${SITE_URL}/g/${greetingId}` : null;

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cssWidth = canvas.parentElement?.clientWidth ?? 0;
    if (!cssWidth) return;
    const { width: W } = CARD_SIZES[design.ratio];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    drawCardToCanvas(
      canvas,
      { design, palette, fonts, content, assets },
      (cssWidth * dpr) / W,
      { transparentBg: hasBackdrop, heroArt: artChosen, darkInk, watermark: gated },
    );
    canvas.style.width = "100%";
    canvas.style.height = "auto";
  }, [design, palette, fonts, content, assets, hasBackdrop, artChosen, darkInk, gated]);

  useEffect(() => {
    redraw();
  }, [redraw, fontsReadyKey]);

  useEffect(() => {
    const parent = canvasRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => redraw());
    ro.observe(parent);
    return () => ro.disconnect();
  }, [redraw]);

  // --- dragging the photo (same mechanics as the invitation's CardCanvas) ---

  const drag = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const canPan = Boolean(photoImg && onPhotoPan);

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!canPan) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      offsetX: design.photo.offsetX,
      offsetY: design.photo.offsetY,
    };
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    if (!start || !photoImg || !onPhotoPan) return;

    // CSS pixels → card units → a fraction of the overflow, which is the unit
    // the offsets are stored in. Halved because ±1 spans the whole overflow.
    const rect = e.currentTarget.getBoundingClientRect();
    const perCardUnit = rect.width / CARD_SIZES[design.ratio].width;
    const over = photoOverflow(design, {
      width: photoImg.naturalWidth,
      height: photoImg.naturalHeight,
    });

    const dx = over.x ? ((e.clientX - start.x) / perCardUnit / over.x) * 2 : 0;
    const dy = over.y ? ((e.clientY - start.y) / perCardUnit / over.y) * 2 : 0;

    onPhotoPan({
      offsetX: Math.min(1, Math.max(-1, start.offsetX + dx)),
      offsetY: Math.min(1, Math.max(-1, start.offsetY + dy)),
    });
  }

  function endDrag() {
    drag.current = null;
  }

  async function buildBlob() {
    // Fonts must be in before the export draws, or the flattened image falls
    // back to a system face while the preview is correct.
    await ensureCardFonts([fonts.heading, fonts.body], hindi);
    let exportArt: CanvasImageSource | null = readyArt;
    if (!exportArt) {
      const svg = artHostRef.current?.querySelector("svg");
      if (svg) {
        const { width, height } = artRasterSize(design);
        exportArt = await rasterizeSvg(svg as SVGSVGElement, width, height).catch(() => null);
      }
    }
    return renderCardToBlob({
      design,
      palette,
      fonts,
      content,
      assets: { photo: await resolvePhoto(), art: exportArt, qr: null },
    });
  }

  function filenameFor(contentType: string) {
    const base =
      content.title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "greeting";
    const ext = contentType === "image/gif" ? "gif" : contentType === "image/png" ? "png" : "jpg";
    return `${base}.${ext}`;
  }

  // Resolves the rasterised cover artwork used by both the still and animated
  // exports (the live preview rasterises its own copy).
  async function resolveExportArt(): Promise<CanvasImageSource | null> {
    if (readyArt) return readyArt;
    const svg = artHostRef.current?.querySelector("svg");
    if (!svg) return null;
    const { width, height } = artRasterSize(design);
    return rasterizeSvg(svg as SVGSVGElement, width, height).catch(() => null);
  }

  async function resolvePhoto(): Promise<CanvasImageSource | null> {
    if (photoImg) return photoImg;
    if (!photoSrc) return null;
    return loadImage(photoSrc).catch(() => null);
  }

  // An animated GIF loop of the card — the card has no public page, so a GIF is
  // how motion actually reaches a recipient (it plays inline in email). Rendered
  // entirely client-side: draw the still card once, then composite the motion
  // layer frame by frame and encode with gifenc.
  // Bakes the current motion into an animated GIF of the card. Shared by the
  // GIF download and the email send, so a greeting animates the same way
  // whichever way it leaves the app. Caller guarantees motion !== "none".
  async function buildGifBlob(): Promise<Blob> {
    await ensureCardFonts([fonts.heading, fonts.body], hindi);
    const exportArt = await resolveExportArt();
    const exportPhoto = await resolvePhoto();
    const { width: cardW } = CARD_SIZES[design.ratio];
    // ~540px wide keeps the GIF a sensible size for email.
    const scale = 540 / cardW;
    const base = document.createElement("canvas");
    drawCardToCanvas(base, { design, palette, fonts, content, assets: { photo: exportPhoto, art: exportArt, qr: null } }, scale);

    const W = base.width;
    const H = base.height;
    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = W;
    frameCanvas.height = H;
    const fctx = frameCanvas.getContext("2d");
    if (!fctx) throw new Error("no 2d context");

    const parts = makeParticles(motion);
    const FPS = 12;
    const FRAMES = 24; // a 2-second loop
    const enc = GIFEncoder();
    for (let i = 0; i < FRAMES; i++) {
      fctx.clearRect(0, 0, W, H);
      fctx.drawImage(base, 0, 0);
      drawMotion(fctx, { kind: motion, color: palette.accent, t: i / FPS, W, H, dpr: 1, parts });
      const { data } = fctx.getImageData(0, 0, W, H);
      const pal = quantize(data, 256);
      const index = applyPalette(data, pal);
      enc.writeFrame(index, W, H, { palette: pal, delay: Math.round(1000 / FPS) });
    }
    enc.finish();
    return new Blob([enc.bytes() as BlobPart], { type: "image/gif" });
  }

  async function onGif() {
    if (onSignUpGate) return onSignUpGate();
    if (motion === "none") {
      await onDownload();
      return;
    }
    setBusy("gif");
    setError(null);
    try {
      triggerDownload(await buildGifBlob(), filenameFor("image/gif"));
    } catch {
      setError("Couldn't make the animated GIF. Try again.");
    } finally {
      setBusy(null);
    }
  }

  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onDownload() {
    if (onSignUpGate) return onSignUpGate();
    setBusy("download");
    setError(null);
    try {
      const { blob, contentType } = await buildBlob();
      triggerDownload(blob, filenameFor(contentType));
    } catch {
      setError("Couldn't make the image. Try again.");
    } finally {
      setBusy(null);
    }
  }

  // The card exactly as the preview draws it over its video (transparentBg +
  // heroArt + darkInk), the overlay the API lays over the clip.
  async function buildOverlay(): Promise<Blob> {
    await ensureCardFonts([fonts.heading, fonts.body], hindi);
    return renderCardOverlay(
      { design, palette, fonts, content, assets: { photo: await resolvePhoto(), art: await resolveExportArt(), qr: null } },
      { darkInk, heroArt: artChosen },
    );
  }

  async function makeVideo(isCancelled?: () => boolean): Promise<File> {
    if (!backdrop || !videoSig) throw new Error("not_animated");
    if (readyVideo) return readyVideo;
    const sig = videoSig;
    const file = await makeAnimatedVideoFile(videoTarget, await buildOverlay(), videoFileName(content.title || "greeting"), {
      clip: backdrop,
      isCancelled,
    });
    setVideo({ sig, file });
    return file;
  }

  // A saved greeting with an animated background: make (or fetch the cached)
  // video in the background once the card has settled, so Share is instant.
  const fontsReady = fontsReadyKey === fontKey;
  useEffect(() => {
    if (!greetingId || unsaved || !backdrop || !videoSig || !fontsReady || readyVideo) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void makeVideo(() => cancelled).catch(() => {});
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // makeVideo reads the same inputs videoSig is built from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [greetingId, unsaved, videoSig, fontsReady, Boolean(readyVideo)]);

  function videoError(e: unknown) {
    setError(
      e instanceof ApiError && e.status === 429
        ? "You've made a lot of videos today. Try again tomorrow, or share the picture."
        : "Couldn't make the video. Try again, or download the picture.",
    );
  }

  async function onDownloadVideo() {
    setBusy("video");
    setError(null);
    try {
      const file = await makeVideo();
      downloadBlob(file, file.name);
    } catch (e) {
      videoError(e);
    } finally {
      setBusy(null);
    }
  }

  // Animated card: share the MP4 (+ the view link as text when there is one).
  // When the video still had to be made, the tap has usually expired by the
  // time it's ready, so the browser refuses; then we ask for one more tap.
  async function onShareVideo() {
    setNote(null);
    setError(null);
    let file = readyVideo;
    if (!file) {
      setBusy("video");
      try {
        file = await makeVideo();
      } catch (e) {
        videoError(e);
        setBusy(null);
        return;
      }
      setBusy(null);
    }
    const nav = navigator as Navigator & { canShare?: (data?: ShareData) => boolean };
    const data: ShareData = { files: [file], title: content.title, ...(viewUrl ? { text: viewUrl } : {}) };
    if (viewUrl) navigator.clipboard?.writeText(viewUrl).catch(() => {});
    if (!nav.share || !nav.canShare?.(data)) {
      // No file-level Web Share (most desktops): the video as a download.
      downloadBlob(file, file.name);
      return;
    }
    try {
      await nav.share(data);
    } catch (e) {
      const name = (e as { name?: string } | null)?.name;
      if (name === "NotAllowedError") setNote("Video ready. Tap Share again.");
      else if (name !== "AbortError") setError("Couldn't share the video. Try again.");
    }
  }

  async function onShare() {
    if (onSignUpGate) return onSignUpGate();
    if (backdrop) {
      await onShareVideo();
      return;
    }
    setBusy("share");
    setError(null);
    try {
      const { blob, contentType } = await buildBlob();
      const filename = filenameFor(contentType);
      const file = new File([blob], filename, { type: contentType });
      const nav = navigator as Navigator & { canShare?: (data?: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: content.title });
      } else {
        // No file-level Web Share (most desktop browsers): a download is the
        // honest fallback — still gets them the image to attach themselves.
        triggerDownload(blob, filename);
      }
    } catch (e) {
      // AbortError means they dismissed the share sheet; not a failure.
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setError("Couldn't share the image. Try again.");
      }
    } finally {
      setBusy(null);
    }
  }

  // The card image to email: an animated card becomes a GIF so the motion
  // survives in the inbox; a still card stays a PNG/JPG. Shared by send now and
  // schedule-for-later so both deliver exactly what's on screen.
  async function buildSendImage(): Promise<{ content: string; type: "image/png" | "image/jpeg" | "image/gif" }> {
    const { blob, contentType } =
      motion !== "none"
        ? { blob: await buildGifBlob(), contentType: "image/gif" as const }
        : await buildBlob();
    return { content: await blobToBase64(blob), type: contentType };
  }

  // Validates the recipient box and returns the parsed emails, or null after
  // setting an error. Shared by send-now and schedule.
  function validatedEmails(): string[] | null {
    setSendDone(null);
    // The server fills in the title/message from the saved greeting row
    // whenever the request doesn't say otherwise, and neither send call here
    // does — so sending while dirty would mail out today's edits as a
    // picture with yesterday's subject line. Block rather than let that out
    // the door silently.
    if (unsaved) {
      setSendError("You have unsaved changes — save the greeting first, then send or schedule it.");
      return null;
    }
    const emails = parseEmails(recipients);
    const bad = emails.find((e) => !EMAIL_RE.test(e));
    if (emails.length === 0) {
      setSendError("Enter at least one email address.");
      return null;
    }
    if (bad) {
      setSendError(`That doesn't look like an email: ${bad}`);
      return null;
    }
    return emails;
  }

  async function onSchedule() {
    if (!greetingId) return;
    const emails = validatedEmails();
    if (!emails) return;
    if (!scheduleAt) {
      setSendError("Pick a date and time to send.");
      return;
    }
    const when = new Date(scheduleAt);
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now() + 60_000) {
      setSendError("Pick a time at least a minute from now.");
      return;
    }

    setBusy("send");
    setSendError(null);
    try {
      const image = await buildSendImage();
      const row = await scheduleGreeting(greetingId, {
        recipients: emails.map((email) => ({ email })),
        image,
        scheduledAt: when.toISOString(),
      });
      setScheduled((prev) => [...prev, row].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)));
      setRecipients("");
      setSendLater(false);
      setScheduleAt("");
      setSendDone(`Scheduled for ${formatSchedule(row.scheduledAt)}.`);
    } catch (e) {
      setSendError(
        e instanceof ApiError && e.status === 401
          ? "Your session expired. Sign in again."
          : "Couldn't schedule it. Try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function onCancelScheduled(id: string) {
    if (!greetingId) return;
    try {
      await cancelScheduledSend(greetingId, id);
      setScheduled((prev) => prev.filter((s) => s.id !== id));
    } catch {
      setSendError("Couldn't cancel that. Try again.");
    }
  }

  async function onSend() {
    if (!greetingId) return;
    const emails = validatedEmails();
    if (!emails) return;

    setBusy("send");
    setSendError(null);
    try {
      const image = await buildSendImage();
      const res = await sendGreeting(greetingId, {
        recipients: emails.map((email) => ({ email })),
        image,
      });
      // The response carries the full appended list; mirror it so the host sees
      // the new names without a reload.
      if (res.sentRecipients) setSentRecipients(res.sentRecipients);
      if (!res.emailConfigured) {
        setSendError("Email isn't set up yet, so nothing was sent.");
      } else if (res.delivered === 0 && res.testSuppressed > 0) {
        // This account is in test mode (lib/testMode): guest mail only
        // reaches the signed-in admin's own address, so every other
        // recipient is suppressed before it ever reaches the mailer — not a
        // delivery failure, and "check the addresses" would send the host
        // chasing a typo that isn't there.
        setSendError(
          "This account is in test mode, so email only reaches your own admin address — the rest were held back, not sent. Turn off test mode to email real recipients.",
        );
      } else if (res.delivered === 0) {
        setSendError(
          "Couldn't deliver to anyone. This usually means the mail service is temporarily down or its daily sending limit has been reached — try again shortly.",
        );
      } else {
        setSendDone(
          `Sent to ${res.delivered} of ${res.recipientCount}${
            res.delivered < res.recipientCount ? " — the rest couldn't be delivered" : ""
          }.`,
        );
        setRecipients("");
      }
    } catch (e) {
      setSendError(
        e instanceof ApiError && e.status === 401
          ? "Your session expired. Sign in again."
          : "Couldn't send. Try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      {/* Source for the export rasteriser — hidden from view and assistive tech. */}
      <div
        aria-hidden
        ref={artHostRef}
        className="pointer-events-none absolute h-0 w-0 overflow-hidden"
      >
        <CoverArt art={art} palette={artPalette} />
      </div>

      <div className="relative isolate mx-auto max-w-[340px] overflow-hidden rounded-xl">
        {/* Clipped to this wrapper, not the whole component — the toolbar
            (Download/GIF/Share/Send) below used to sit inside the same glow
            when this lived in the caller's outer wrapper instead. `isolate`
            is load-bearing: the backdrop's -z-10 must resolve against THIS
            wrapper, not the dashboard layout's own `isolate` root — there it
            lands under the page wash and the video never shows at all. */}
        {backdrop ? (
          <AnimatedBackdrop
            category={backdrop.category}
            slug={backdrop.slug}
            seed={animatedBgSeed(greetingId, templateId) || backdrop.category}
          />
        ) : null}
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={content.title || "Greeting card preview"}
          // No "Save image as…" on the signed-out preview (it's watermarked
          // anyway); the sign-up modal is the way to a clean file.
          onContextMenu={gated ? (e) => e.preventDefault() : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className={cn(
            "relative block w-full rounded-xl shadow-lg ring-1 ring-black/5",
            canPan && "cursor-grab touch-none active:cursor-grabbing",
          )}
        />
        <AnimatedOverlay kind={motion} color={palette.accent} />
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <select
          value={motion}
          onChange={(e) => {
            const next = e.target.value as MotionKind;
            motionTouched.current = true;
            setMotion(next);
            onMotionChange?.(next);
          }}
          disabled={busy !== null}
          aria-label="Animation"
          className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-sm"
        >
          {MOTIONS.map((m) => (
            <option key={m} value={m}>
              {motionLabel(m)}
            </option>
          ))}
        </select>
        {backdrop ? (
          <Button type="button" variant="outline" size="sm" onClick={onDownloadVideo} disabled={busy !== null}>
            {busy === "video" ? <Loader2 className="size-4 animate-spin" /> : <Film className="size-4" />}
            Download video (MP4)
          </Button>
        ) : null}
        <Button type="button" variant="outline" size="sm" onClick={onDownload} disabled={busy !== null}>
          {busy === "download" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          {backdrop ? "Download picture" : "Download"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onGif}
          disabled={busy !== null || motion === "none"}
          title="Download an animated GIF"
        >
          {busy === "gif" ? <Loader2 className="size-4 animate-spin" /> : <Film className="size-4" />}
          {backdrop ? "Download GIF" : "GIF"}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onShare} disabled={busy !== null}>
          {busy === "share" ? <Loader2 className="size-4 animate-spin" /> : <Share2 className="size-4" />}
          Share
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => (onSignUpGate ? onSignUpGate() : setShowSend((v) => !v))}
          disabled={busy !== null}
          aria-expanded={showSend}
        >
          <Mail className="size-4" />
          Send by email
        </Button>
      </div>

      {backdrop && busy === "video" ? (
        <p role="status" className="flex items-center justify-center gap-1.5 text-center text-xs text-zinc-600">
          <Loader2 className="size-3.5 animate-spin" />
          Preparing your animated video…
        </p>
      ) : null}
      {backdrop && busy === null && !error ? (
        <p className="text-center text-xs text-zinc-500">
          {note ?? (readyVideo ? "Share sends your animated card as a video." : "Share makes your animated card into a video.")}
        </p>
      ) : null}
      {error ? <p role="alert" className="text-center text-xs text-red-600">{error}</p> : null}

      {showSend && !greetingId ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left text-xs text-slate-600">
          <p className="font-medium text-slate-700">Send by email</p>
          <p className="mt-1">
            Save the greeting first — then you can email this card to a list of addresses, right
            here. No RSVP, no reply needed.
          </p>
        </div>
      ) : null}

      {greetingId && showSend ? (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-left">
          <label htmlFor="greeting-recipients" className="text-xs font-medium text-slate-700">
            Email addresses
          </label>
          <Textarea
            id="greeting-recipients"
            rows={3}
            value={recipients}
            onChange={(e) => setRecipients(e.target.value)}
            placeholder="maria@example.com, liam@example.com"
            className="bg-white text-sm"
          />
          <p className="text-xs text-slate-500">
            Separate with commas, spaces or new lines. They each get the card above — no RSVP, no
            reply needed.
          </p>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={sendLater}
              onChange={(e) => setSendLater(e.target.checked)}
              className="size-3.5 rounded border-slate-300"
            />
            Send later
          </label>
          {sendLater ? (
            <input
              type="datetime-local"
              value={scheduleAt}
              onChange={(e) => setScheduleAt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            />
          ) : null}

          {unsaved ? (
            <p className="text-xs font-medium text-amber-700">
              You have unsaved changes — save the greeting before sending, so the email matches
              what&apos;s on screen.
            </p>
          ) : null}
          {sendError ? <p role="alert" className="text-xs text-red-600">{sendError}</p> : null}
          {sendDone ? <p className="text-xs font-medium text-emerald-700">{sendDone}</p> : null}
          <Button
            type="button"
            size="sm"
            onClick={sendLater ? onSchedule : onSend}
            disabled={busy !== null || unsaved}
          >
            {busy === "send" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : sendLater ? (
              <Clock className="size-4" />
            ) : (
              <Mail className="size-4" />
            )}
            {sendLater ? "Schedule send" : "Send greeting"}
          </Button>

          {scheduled.length > 0 ? (
            <div className="mt-1 border-t border-slate-200 pt-2">
              <p className="text-xs font-medium text-slate-700">Scheduled ({scheduled.length})</p>
              <ul className="mt-1 space-y-1.5">
                {scheduled.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-3 text-xs">
                    <span className="min-w-0 text-slate-600">
                      <span className="font-medium text-slate-700">{formatSchedule(s.scheduledAt)}</span>
                      <br />
                      <span className="truncate">
                        {s.recipients.map((r) => r.name ? `${r.name} <${r.email}>` : r.email).join(", ")}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onCancelScheduled(s.id)}
                      className="shrink-0 font-medium text-red-600 hover:underline"
                    >
                      Cancel
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {sentRecipients.length > 0 ? (
            <div className="mt-1 border-t border-slate-200 pt-2">
              <p className="text-xs font-medium text-slate-700">
                Already sent to ({sentRecipients.length})
              </p>
              <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
                {sentRecipients.map((r) => (
                  <li key={r.email} className="flex justify-between gap-3 text-xs text-slate-600">
                    <span className="truncate">{r.name ? `${r.name} · ${r.email}` : r.email}</span>
                    <span className="shrink-0 text-slate-400">{formatSentAt(r.sentAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// A short, local date for when a recipient was last sent the card. Falls back
// to the raw value if the stored string isn't a parseable date.
function formatSentAt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// A scheduled time shows the date and the time, in the host's own zone.
function formatSchedule(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}
