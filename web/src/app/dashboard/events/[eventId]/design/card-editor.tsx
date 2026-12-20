"use client";

import { AlertTriangle, Download, ExternalLink, Film, ImageUp, Loader2, RotateCcw, Save, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import {
  makeAnimatedVideoFile,
  presignDownload,
  requestAnimatedCard,
  updateEvent,
  uploadCardImage,
  uploadCoverImage,
  type EventSummary,
  type Template,
  type ThemeOverrides,
} from "@/lib/api/host";
import { ensureCardFonts, loadImage, loadQrCode, rasterizeSvg } from "@/lib/card/assets";
import { artRasterSize, renderCardOverlay, renderCardToBlob, type CardFonts } from "@/lib/card/render";
import { findAnimatedBg, isLightClip } from "@/lib/animatedBg";
import { videoFileName } from "@/lib/animatedCard";
import { downloadBlob } from "../../../animated-share";
import {
  FRAME_LABELS,
  RATIO_LABELS,
  cardDateLines,
  clampFontScale,
  fontScaleOverrides,
  qrInkFor,
  resolveCardDesign,
  type CardContent,
  type CardDesign,
  type CardFrame,
  type CardPalette,
  type CardRatio,
  type TextAlign,
} from "@/lib/card/spec";
import { ART_CHOICES, ART_LABELS, CoverArt } from "@/lib/coverArt";
import { ALL_FONTS } from "@/lib/fontStacks";
import { Button } from "@/components/ui/button";
import { FontSizeControl } from "@/components/FontSizeControl";
import { Input, Label, Textarea } from "@/components/ui/input";
import { cn, formatEventDate, formatEventTime, formatTimeZoneLabel } from "@/lib/utils";
import { ShareButtons, buildInviteMessage } from "../share";
import { CardCanvas } from "./card-canvas";

type EventRow = EventSummary & Record<string, unknown>;

const ACCEPTED = "image/jpeg,image/png,image/webp,image/avif";
// Matches ALLOWED_IMAGE_TYPES in api/src/plugins/r2.ts. Checked here as well so
// a wrong file fails at the file picker instead of after an upload round trip.
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

/**
 * The card designer.
 *
 * Two panes: the card on the left, the controls on the right, everything
 * redrawing as it is typed. What it edits is deliberately narrow — this screen
 * owns *composition*, and the event's own fields (title, date, place) stay on
 * the event form. The card reads them; it never keeps its own copy, so a host
 * who fixes a typo on the event form doesn't have to remember to come back here
 * and fix it again.
 *
 * The description is the one exception, editable here because it is the field
 * hosts most often write *for* the card and bouncing to another screen for one
 * sentence is a worse answer than a textarea. It is still the event's own
 * column, saved through the same endpoint — an edit here changes the invitation
 * page too, which is the point.
 *
 * Saving does two separate things, in this order:
 *   1. PATCH themeOverrides — the design, the thing worth keeping;
 *   2. render and upload the flattened image — derived, re-creatable.
 * If step 2 fails the host has lost nothing but a click.
 */
export type SignedOutCardEditor = {
  /** Save, Download and Send open the sign-up modal through this. */
  onSignUpGate: () => void;
  /** The design + description whenever they change (kept as the local draft). */
  onDraftChange: (draft: { themeOverrides: ThemeOverrides; description: string | null }) => void;
  /** The picked photo (null on remove); there is no event to upload it to. */
  onPhotoFile: (file: File | null) => void;
  /** A local (blob:) URL for a photo restored from the draft. */
  initialPhotoUrl: string | null;
  /** The /new steps: the primary button moves on to the next step instead of
   *  opening the sign-up modal (sign-up waits until Send). */
  onNext?: () => void;
};

export function CardEditor({
  event,
  templates,
  onSaved,
  signedOut,
  autoSave = false,
  primaryLabel,
}: {
  /** The event being designed. Signed out (/try/invite) there is no event
   *  yet: `id` and `slug` are empty and nothing here calls the API. */
  event: EventRow;
  templates: Template[];
  onSaved?: () => void;
  /** Signed-out mode: watermarked preview, no API calls, no exports. */
  signedOut?: SignedOutCardEditor;
  /** Save once on load (right after sign-up replays a /try/invite draft), so
   *  the flattened card image is rendered with the real invitation link. */
  autoSave?: boolean;
  /** The primary button's words; the /new Card step says "Next: add guests"
   *  (it still saves the card, then onSaved moves on). Default "Save card". */
  primaryLabel?: string;
}) {
  const template = templates.find((t) => t.id === event.templateId) ?? templates[0] ?? null;
  const storedOverrides = (event.themeOverrides as ThemeOverrides | null) ?? {};

  // The saved baseline, derived from the loaded event + its template. These are
  // both the initial editor state and the thing the dirty check compares
  // against — because the page re-fetches the event after a save (onSaved),
  // they update with the stored design and "unsaved changes" clears itself.
  const baseDesign = resolveCardDesign(template?.theme.card, storedOverrides.card);
  const baseArt = storedOverrides.art ?? template?.theme.art ?? "plain";
  const baseFonts: CardFonts = {
    heading: storedOverrides.fonts?.heading ?? template?.theme.fonts.heading ?? "playfair",
    body: storedOverrides.fonts?.body ?? template?.theme.fonts.body ?? "inter",
    // Absent = 100%: the design's own sizes.
    ...fontScaleOverrides(storedOverrides.fonts ?? {}),
  };
  const baseAccent = storedOverrides.palette?.accent ?? template?.theme.palette.accent ?? "#b45309";

  const [design, setDesign] = useState<CardDesign>(baseDesign);
  const [art, setArt] = useState<string>(baseArt);
  const [fonts, setFonts] = useState<CardFonts>(baseFonts);
  const [accent, setAccent] = useState<string>(baseAccent);

  // The event's own description, edited in place. Note this is the *event's*
  // field, not a card-local copy — the same string the invitation page renders,
  // saved back to the same column. Editing it from here is a convenience, not a
  // second home for it, which is the distinction the whole card design rests on.
  const [description, setDescription] = useState((event.description as string | null) ?? "");

  const [photoSrc, setPhotoSrc] = useState<string | null>(signedOut?.initialPhotoUrl ?? null);
  const [hasPhoto, setHasPhoto] = useState(Boolean(event.coverImageKey || signedOut?.initialPhotoUrl));
  const [busy, setBusy] = useState<null | "photo" | "save" | "export" | "video">(null);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const palette: CardPalette = useMemo(
    () => ({
      ...(template?.theme.palette ?? {
        bg: "#faf7f2",
        surface: "#ffffff",
        text: "#1f2937",
        muted: "#6b7280",
        accent: "#b45309",
        accentText: "#ffffff",
      }),
      ...(storedOverrides.palette ?? {}),
      accent,
      text: accent,
    }),
    // storedOverrides is re-read from the loaded event and never mutated here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [template, accent],
  );

  const content: CardContent = useMemo(() => {
    const { dateLine, timeLine } = cardDateLines(
      event.startsAt,
      event.endsAt,
      event.timezone ?? "UTC",
    );
    return {
      title: event.title,
      hostName: (event.hostDisplayName as string | null) ?? null,
      dateLine,
      timeLine,
      locationName: event.locationName ?? null,
      message: description.trim() || null,
      url: displayUrl(event.slug),
    };
  }, [event, description]);

  // The QR and the printed line are now the same string — see displayUrl for
  // why the scheme earned its place back on the card.
  const qrUrl = useMemo(() => invitationUrl(event.slug), [event.slug]);
  const hasMessage = Boolean(content.message?.trim());
  const descriptionDirty = description.trim() !== ((event.description as string | null) ?? "").trim();

  // Anything the host has changed but not yet saved. The rendered card image the
  // share buttons hand out is the one uploaded on the last save, so sharing with
  // unsaved edits sends stale artwork — the banner below warns before that.
  const dirty =
    descriptionDirty ||
    art !== baseArt ||
    accent !== baseAccent ||
    fonts.heading !== baseFonts.heading ||
    fonts.body !== baseFonts.body ||
    clampFontScale(fonts.headingScale) !== clampFontScale(baseFonts.headingScale) ||
    clampFontScale(fonts.bodyScale) !== clampFontScale(baseFonts.bodyScale) ||
    JSON.stringify(design) !== JSON.stringify(baseDesign);

  // The stored cover image is the card's photo — one photo per event, used by
  // the invitation page and the card alike. Exchanged for a short-lived read
  // URL because the bucket is private.
  useEffect(() => {
    const key = event.coverImageKey;
    if (!key) return;
    let cancelled = false;
    presignDownload(key)
      .then(({ url }) => {
        if (!cancelled) setPhotoSrc(url);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load the current photo.");
      });
    return () => {
      cancelled = true;
    };
  }, [event.coverImageKey]);

  const patch = useCallback(
    (next: Partial<CardDesign>) => setDesign((d) => ({ ...d, ...next })),
    [],
  );

  // --- photo ----------------------------------------------------------------

  async function onPickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError("Use a JPEG, PNG, WebP or AVIF image.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("That photo is over 12MB. Try a smaller version.");
      return;
    }

    setBusy("photo");
    setError(null);
    // Shown from the local file straight away — waiting on a round trip to R2
    // before the host can see their own photo makes the editor feel broken on a
    // slow connection.
    const localUrl = URL.createObjectURL(file);
    setPhotoSrc(localUrl);
    setHasPhoto(true);
    patch({ photo: { zoom: 1, offsetX: 0, offsetY: 0 } });

    if (signedOut) {
      // No event to upload to yet: the /try page keeps the file locally.
      signedOut.onPhotoFile(file);
      setBusy(null);
      return;
    }

    try {
      await uploadCoverImage(event.id, file);
    } catch (err) {
      setPhotoSrc(null);
      setHasPhoto(false);
      setError(err instanceof ApiError ? uploadMessage(err) : "The photo couldn't be uploaded.");
    } finally {
      setBusy(null);
    }
  }

  async function removePhoto() {
    if (signedOut) {
      signedOut.onPhotoFile(null);
      setPhotoSrc(null);
      setHasPhoto(false);
      return;
    }
    setBusy("photo");
    setError(null);
    try {
      await updateEvent(event.id, { coverImageKey: null });
      setPhotoSrc(null);
      setHasPhoto(false);
    } catch {
      setError("The photo couldn't be removed.");
    } finally {
      setBusy(null);
    }
  }

  // --- save & export --------------------------------------------------------

  /**
   * Renders the card off-screen at export scale. Separate from the preview
   * because the preview's canvas is sized to the pane it lives in; this one is
   * always the full 1080-wide grid at 2×.
   */
  const exportInput = useCallback(async () => {
    await ensureCardFonts([fonts.heading, fonts.body]);

    const { width, height } = artRasterSize(design);
    const artSvg = document.getElementById("card-export-art")?.querySelector("svg");
    const [photo, artImg, qr] = await Promise.all([
      photoSrc ? loadImage(photoSrc).catch(() => null) : Promise.resolve(null),
      artSvg ? rasterizeSvg(artSvg as SVGSVGElement, width, height).catch(() => null) : Promise.resolve(null),
      design.showQr ? loadQrCode(qrUrl, qrInkFor(palette)).catch(() => null) : Promise.resolve(null),
    ]);

    return { design, palette, fonts, content, assets: { photo, art: artImg, qr } };
  }, [design, palette, fonts, content, photoSrc, qrUrl]);

  const renderExport = useCallback(async () => renderCardToBlob(await exportInput()), [exportInput]);

  // Animated background: refresh the shareable MP4 in the background after a
  // save, so it is usually ready before the host taps Share. Same drawing as
  // the preview over its video (CardCanvas: transparentBg + darkInk, no
  // heroArt). Fire-and-forget: a failure only means Share makes it on demand
  // or offers the still picture.
  const refreshAnimatedVideo = useCallback(async () => {
    const choice = storedOverrides.animatedBg;
    if (!choice) return;
    const overlay = await renderCardOverlay(await exportInput(), {
      darkInk: isLightClip(findAnimatedBg(choice)?.accent),
    });
    await requestAnimatedCard({ kind: "event", id: event.id }, overlay);
  }, [storedOverrides.animatedBg, exportInput, event.id]);

  function overridesToSave(): ThemeOverrides {
    // Saving a designed card makes it the event's card again, so the host's
    // own uploaded card (if any) is dropped; the API deletes its original.
    const rest: ThemeOverrides = { ...storedOverrides };
    delete rest.ownCard;
    return {
      ...rest,
      art,
      // Sizes only when off 100%, so an untouched (or reset) card saves no
      // scale fields at all and renders exactly as before they existed.
      fonts: { heading: fonts.heading, body: fonts.body, ...fontScaleOverrides(fonts) },
      palette: { ...(storedOverrides.palette ?? {}), accent, text: accent },
      card: design,
    };
  }

  async function save() {
    if (signedOut) return signedOut.onNext ? signedOut.onNext() : signedOut.onSignUpGate();
    setBusy("save");
    setError(null);
    try {
      // One PATCH, so an edited description and the design it was written for
      // can't half-land. Sent only when it actually changed — this endpoint is
      // shared with the event form, and a no-op write here would still bump
      // updated_at and look like an edit in any history built on it.
      await updateEvent(event.id, {
        themeOverrides: overridesToSave(),
        ...(descriptionDirty ? { description: description.trim() || null } : {}),
      });

      const { blob, contentType } = await renderExport();
      await uploadCardImage(event.id, blob, contentType);
      void refreshAnimatedVideo().catch(() => {});

      setSavedAt(new Date().toLocaleTimeString());
      onSaved?.();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? "Your session expired. Sign in again and retry."
          : "The card couldn't be saved. Your design is still on screen — try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function download() {
    if (signedOut) return signedOut.onSignUpGate();
    setBusy("export");
    setError(null);
    try {
      const { blob, contentType } = await renderExport();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `invitation-${event.slug.slice(0, 8)}.${contentType === "image/png" ? "png" : "jpg"}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("The image couldn't be generated.");
    } finally {
      setBusy(null);
    }
  }

  // Animated background: the card as the MP4 guests' share gets, made from
  // what is on screen now (a one-off: it does not replace the video "Share
  // invitation" sends for the saved card).
  const animatedChoice = storedOverrides.ownCard ? null : (storedOverrides.animatedBg ?? null);
  async function downloadVideo() {
    if (signedOut) return signedOut.onSignUpGate();
    if (!animatedChoice) return;
    setBusy("video");
    setError(null);
    try {
      const overlay = await renderCardOverlay(await exportInput(), {
        darkInk: isLightClip(findAnimatedBg(animatedChoice)?.accent),
      });
      const file = await makeAnimatedVideoFile({ kind: "event", id: event.id }, overlay, videoFileName(event.title), {
        latest: false,
      });
      downloadBlob(file, file.name);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? "You've made a lot of videos today. Try again tomorrow, or download the picture."
          : "The video couldn't be made. Try again, or download the picture.",
      );
    } finally {
      setBusy(null);
    }
  }

  // Signed out: keep the local draft in step with the design. Serialised so
  // the effect runs only when what would be saved actually changes.
  const draftJson = signedOut
    ? JSON.stringify({ themeOverrides: overridesToSave(), description: description.trim() || null })
    : "";
  const onDraftChange = signedOut?.onDraftChange;
  useEffect(() => {
    if (onDraftChange && draftJson) onDraftChange(JSON.parse(draftJson));
  }, [draftJson, onDraftChange]);

  // Right after sign-up (autoSave): save once, which renders and uploads the
  // card image now that the invitation has its real link. Waits for the
  // stored photo's read URL so the image includes it. A timer, not a direct
  // call, so the export artwork below is mounted first.
  const autoSaved = useRef(false);
  const photoReady = !event.coverImageKey || Boolean(photoSrc);
  useEffect(() => {
    if (!autoSave || signedOut || autoSaved.current || !photoReady || !template) return;
    autoSaved.current = true;
    const t = setTimeout(() => void save(), 0);
    return () => clearTimeout(t);
    // save is recreated every render; the ref makes this fire exactly once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, signedOut, photoReady, template]);

  function reset() {
    setDesign(resolveCardDesign(template?.theme.card, undefined));
    setArt(template?.theme.art ?? "plain");
    setFonts({
      heading: template?.theme.fonts.heading ?? "playfair",
      body: template?.theme.fonts.body ?? "inter",
    });
    setAccent(template?.theme.palette.accent ?? "#b45309");
  }

  // --- render ---------------------------------------------------------------

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      {/* Preview — floats with the page as the controls column scrolls past it.
          top-20 clears the sticky dashboard header (sticky top-0, ~60px). */}
      <div className="lg:sticky lg:top-20 lg:self-start">
        <div className="relative mx-auto max-w-[440px]">
          <CardCanvas
            design={design}
            palette={palette}
            fonts={fonts}
            content={content}
            art={art}
            photoSrc={photoSrc}
            qrUrl={qrUrl}
            onPhotoPan={(offset) => patch({ photo: { ...design.photo, ...offset } })}
            eventId={event.id || undefined}
            templateId={template?.id}
            animatedBg={storedOverrides.animatedBg}
            watermark={Boolean(signedOut)}
          />
          <p className="mt-3 text-center text-sm text-slate-500">
            {hasPhoto
              ? "Drag the card to reposition the photo."
              : "Add a photo, or keep the template's artwork."}
          </p>

          {/* The link the card prints, as an actual anchor.
              The card is a flat image: the URL on it is pixels, and no chat app
              can turn pixels into a tap target. So the card is the picture and
              this is the link — sent together, the picture is what gets looked
              at and this is what gets opened. Everything below hands the host a
              *clickable* copy: the anchor itself, the clipboard, and the share
              buttons, whose message body carries the full https:// URL that
              WhatsApp, Messages and mail clients all auto-link. */}
          {signedOut ? (
            <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <p className="font-medium text-slate-900">Invitation link</p>
              <p className="mt-1">
                Your invitation gets its own RSVP link when you sign up free. The card&apos;s link and
                QR code point to it.
              </p>
            </div>
          ) : (
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-900">Invitation link</p>
              {event.status !== "published" ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                  Draft
                </span>
              ) : null}
            </div>

            <a
              href={qrUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 flex items-start gap-1.5 break-all text-sm text-slate-700 underline underline-offset-4 hover:text-slate-900"
            >
              {qrUrl}
              <ExternalLink className="mt-0.5 size-3.5 shrink-0" />
            </a>

            {event.status === "published" ? (
              <>
                {dirty ? (
                  <div
                    role="status"
                    className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800"
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>
                      You have unsaved changes. <strong>Save the card</strong> before sharing, or
                      guests get the previously saved design.
                    </span>
                  </div>
                ) : null}
                <div className="mt-3">
                  <ShareButtons
                    compact
                    showEmail={false}
                    cardImageKey={(event.cardImageKey as string | null | undefined) ?? null}
                    animatedEventId={storedOverrides.animatedBg && !storedOverrides.ownCard ? event.id : null}
                    url={qrUrl}
                    subject={event.title}
                    message={buildInviteMessage({
                      title: event.title,
                      whenLabel: `${formatEventDate(event.startsAt, event.timezone)} at ${formatEventTime(event.startsAt, event.timezone)} ${formatTimeZoneLabel(event.startsAt, event.timezone)}`,
                      url: qrUrl,
                      hostName: (event.hostDisplayName as string | null) ?? null,
                    })}
                  />
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  Send the card image and this link together — the text on the card can&apos;t be
                  tapped, this can.
                </p>
              </>
            ) : (
              <p className="mt-3 text-xs text-amber-700">
                This link won&apos;t work for guests until you publish the event.
              </p>
            )}
          </div>
          )}
        </div>

        {/* A second copy of the artwork at export size, kept out of the preview
            component so the export never depends on the preview being mounted
            and laid out. */}
        <div id="card-export-art" aria-hidden className="pointer-events-none absolute h-0 w-0 overflow-hidden">
          <CoverArt art={art} palette={palette} />
        </div>
      </div>

      {/* Controls */}
      <div className="space-y-6">
        <Section title="Photo">
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPTED}
            className="hidden"
            onChange={onPickPhoto}
          />
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => fileInput.current?.click()}
              disabled={busy === "photo"}
            >
              {busy === "photo" ? <Loader2 className="animate-spin" /> : <ImageUp />}
              {hasPhoto ? "Replace" : "Upload photo"}
            </Button>
            {hasPhoto && (
              <Button type="button" variant="ghost" onClick={removePhoto} disabled={busy === "photo"}>
                <Trash2 />
                Remove
              </Button>
            )}
          </div>

          {hasPhoto && (
            <Slider
              label="Zoom"
              value={design.photo.zoom}
              min={1}
              max={4}
              step={0.05}
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(zoom) => patch({ photo: { ...design.photo, zoom } })}
            />
          )}
        </Section>

        <Section title="Shape">
          <Choices
            label="Size"
            options={Object.entries(RATIO_LABELS) as [CardRatio, string][]}
            value={design.ratio}
            onChange={(ratio) => patch({ ratio })}
          />
          <Choices
            label="Photo frame"
            options={Object.entries(FRAME_LABELS) as [CardFrame, string][]}
            value={design.frame}
            onChange={(frame) => patch({ frame })}
          />
          {design.frame === "full" && (
            <Slider
              label="Darken photo"
              value={design.overlay}
              min={0}
              max={0.85}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(overlay) => patch({ overlay })}
            />
          )}
        </Section>

        <Section title="Text">
          <div className="space-y-1.5">
            <Label htmlFor="card-eyebrow">Label above the title</Label>
            <Input
              id="card-eyebrow"
              value={design.eyebrow}
              maxLength={40}
              placeholder="You're invited"
              onChange={(e) => patch({ eyebrow: e.target.value })}
            />
            <p className="text-xs text-slate-500">
              The title, date, place and message come from the event itself — edit them on the event
              form and this card follows.
            </p>
          </div>

          <Choices
            label="Alignment"
            options={[
              ["left", "Left"],
              ["center", "Centre"],
              ["right", "Right"],
            ] as [TextAlign, string][]}
            value={design.align}
            onChange={(align) => patch({ align })}
          />

          {/* Named after the field it actually reads, and editable in place —
              sending someone to another screen to write one sentence and come
              back is a worse answer than a textarea. */}
          <div className="space-y-2">
            <label
              className={cn(
                "flex items-center gap-2 text-sm",
                hasMessage ? "text-slate-700" : "text-slate-400",
              )}
            >
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300"
                checked={design.showMessage && hasMessage}
                disabled={!hasMessage}
                onChange={(e) => patch({ showMessage: e.target.checked })}
              />
              Include the event description
            </label>

            <Textarea
              value={description}
              maxLength={5000}
              rows={3}
              placeholder="Join us for an evening of…"
              onChange={(e) => setDescription(e.target.value)}
            />
            <p className="text-xs text-slate-500">
              {descriptionDirty ? (
                <span className="text-amber-700">
                  Unsaved — “Save card” updates the invitation page too.
                </span>
              ) : (
                "This is the event's own description, shared with the invitation page."
              )}
            </p>
          </div>

          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-slate-300"
              checked={design.showQr}
              onChange={(e) => patch({ showQr: e.target.checked })}
            />
            <span>
              Show a QR code
              <span className="block text-xs text-slate-500">
                Scanning it opens the invitation and the RSVP form — worth keeping if the card gets
                printed or forwarded as a screenshot.
              </span>
            </span>
          </label>

          <Choices
            label="Heading font"
            options={ALL_FONTS.map((f) => [f, f.replace(/-/g, " ")] as [string, string])}
            value={fonts.heading}
            onChange={(heading) => setFonts((f) => ({ ...f, heading }))}
          />
          <Choices
            label="Body font"
            options={ALL_FONTS.map((f) => [f, f.replace(/-/g, " ")] as [string, string])}
            value={fonts.body}
            onChange={(body) => setFonts((f) => ({ ...f, body }))}
          />
          <FontSizeControl
            label="Heading size"
            value={fonts.headingScale}
            onChange={(headingScale) => setFonts((f) => ({ ...f, headingScale }))}
          />
          <FontSizeControl
            label="Body size"
            value={fonts.bodyScale}
            onChange={(bodyScale) => setFonts((f) => ({ ...f, bodyScale }))}
          />
        </Section>

        <Section title="Background">
          <Choices
            label="Artwork"
            options={ART_CHOICES.map((a) => [a, ART_LABELS[a]] as [string, string])}
            value={art}
            onChange={setArt}
          />
          {design.frame !== "full" ? (
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-slate-300"
                checked={design.artPlacement === "full"}
                onChange={(e) => patch({ artPlacement: e.target.checked ? "full" : "hero" })}
              />
              <span>
                Extend the pattern across the whole card
                <span className="block text-xs text-slate-500">
                  Off: the pattern fills just the photo frame. On: it becomes the card&apos;s
                  background, with the frame as an outline on top.
                </span>
              </span>
            </label>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="card-accent">Accent &amp; text colour</Label>
            <div className="flex items-center gap-2">
              <input
                id="card-accent"
                type="color"
                value={accent}
                onChange={(e) => setAccent(e.target.value)}
                className="h-10 w-14 cursor-pointer rounded-lg border border-slate-300 bg-white p-1"
              />
              <Input
                value={accent}
                onChange={(e) => setAccent(e.target.value)}
                // The API rejects anything that isn't a hex colour — themes are
                // interpolated into CSS custom properties on a page every guest
                // loads. Keep the field in step with that.
                pattern="^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$"
                className="font-mono"
              />
            </div>
          </div>
        </Section>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={save} disabled={busy !== null}>
            {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />}
            {primaryLabel ?? (signedOut ? "Save & send: sign up free" : "Save card")}
          </Button>
          {animatedChoice ? (
            <Button type="button" variant="outline" onClick={downloadVideo} disabled={busy !== null}>
              {busy === "video" ? <Loader2 className="animate-spin" /> : <Film />}
              {busy === "video" ? "Making the video…" : "Download video (MP4)"}
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={download} disabled={busy !== null}>
            {busy === "export" ? <Loader2 className="animate-spin" /> : <Download />}
            {animatedChoice ? "Download picture" : "Download"}
          </Button>
          <Button type="button" variant="ghost" onClick={reset} disabled={busy !== null}>
            <RotateCcw />
            Reset
          </Button>
        </div>
        {savedAt && <p className="text-sm text-emerald-700">Saved at {savedAt}.</p>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small local controls. Deliberately not promoted to components/ui until a
// second screen needs them — an abstraction with one caller is just indirection.
// ---------------------------------------------------------------------------

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
      {children}
    </section>
  );
}

function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: [T, string][];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className={cn(
              "rounded-lg border px-2.5 py-1.5 text-sm capitalize transition-colors",
              value === key
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        <span className="text-sm tabular-nums text-slate-500">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-slate-900"
      />
    </div>
  );
}

function invitationUrl(slug: string): string {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://rsvpvault.3pandalabs.com";
  return `${origin}/e/${slug}`;
}

/**
 * The link as printed on the card — the full `https://…`, scheme included.
 *
 * It used to be trimmed on the grounds that nobody types "https://". But the
 * card gets forwarded as an image into WhatsApp and iMessage, and what those
 * clients do with a screenshot is run OCR over it and offer the text they find
 * as a tappable link — which only works on something they can recognise as a
 * URL. The scheme is the strongest signal there is, and it is one line of the
 * card either way.
 */
function displayUrl(slug: string): string {
  return invitationUrl(slug);
}

function uploadMessage(err: ApiError): string {
  if (err.code === "unsupported_content_type") return "That image format isn't supported.";
  if (err.status === 401) return "Your session expired. Sign in again and retry.";
  return "The photo couldn't be uploaded.";
}
