"use client";

import { AlertTriangle, Download, ExternalLink, Film, Loader2, Palette, RotateCcw, Save, SlidersHorizontal, ImageUp } from "lucide-react";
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
import { cardHasHindi, ensureCardFonts, loadImage, loadQrCode, rasterizeSvg } from "@/lib/card/assets";
import { artRasterSize, renderCardOverlay, renderCardToBlob, type CardFonts } from "@/lib/card/render";
import { findAnimatedBg, isLightClip, type AnimatedBgChoice } from "@/lib/animatedBg";
import { videoFileName } from "@/lib/animatedCard";
import { initialLook, lookChanged, lookToOverrides, resetLook, switchLook, type CardLook } from "@/lib/card/designSwitch";
import { downloadBlob } from "../../../animated-share";
import { cardDateLines, qrInkFor, type CardContent, type CardDesign, type CardPalette } from "@/lib/card/spec";
import { CoverArt } from "@/lib/coverArt";
import { Button } from "@/components/ui/button";
import { cn, formatEventDate, formatEventTime, formatTimeZoneLabel } from "@/lib/utils";
import { HUES } from "../../../palette";
import { TemplatePicker } from "../../template-picker";
import { ShareButtons, buildInviteMessage } from "../share";
import { CardCanvas } from "./card-canvas";
import {
  ColourArtControls,
  FontControls,
  PhotoControls,
  ShapeControls,
  TextControls,
} from "./card-style-controls";
import { OwnCardEditor, type SignedOutOwnCard } from "./own-card-editor";

type EventRow = EventSummary & Record<string, unknown>;

const ACCEPTED = "image/jpeg,image/png,image/webp,image/avif";
// Matches ALLOWED_IMAGE_TYPES in api/src/plugins/r2.ts. Checked here as well so
// a wrong file fails at the file picker instead of after an upload round trip.
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

/** The editor's three tabs. */
export type CardTab = "designs" | "own" | "style";

const TABS: { key: CardTab; label: string; icon: typeof Palette }[] = [
  { key: "designs", label: "Designs", icon: Palette },
  { key: "own", label: "Upload my own", icon: ImageUp },
  { key: "style", label: "Style", icon: SlidersHorizontal },
];

/**
 * The card editor: ONE place for everything about the invitation card, used
 * by the /new Card step and the event's design page alike.
 *
 * A live preview (sticky beside the controls on desktop, first on phones),
 * then three tabs:
 *   - Designs: the template picker; animated backgrounds are marked there and
 *     saved as themeOverrides.animatedBg.
 *   - Upload my own: the own-card editor (OwnCardEditor).
 *   - Style: photo, words, text size and fonts, colours and art, shape.
 *
 * The design (template, animated background, look) is local until the
 * primary button saves it, so switching designs never loses unsaved tweaks:
 * lib/card/designSwitch keeps the host's text, photo and size choices and
 * resets only what the new design defines.
 *
 * The primary button saves what the open tab shows: on "Upload my own" the
 * own card, otherwise the designed card. Saving a designed card:
 *   1. PATCH templateId (if changed), themeOverrides and the description;
 *   2. render and upload the flattened image;
 *   3. start the animated MP4 pre-render when there is a video background.
 * If 2 fails the host has lost nothing but a click.
 *
 * The event's own fields (title, date, place) stay on the details form; the
 * card reads them. The description is editable here because hosts write it
 * for the card; it is still the event's column.
 */
export type SignedOutCardEditor = {
  /** Download and Send open the sign-up modal through this. */
  onSignUpGate: () => void;
  /** The design + description whenever they change (kept as the local draft). */
  onDraftChange: (draft: {
    templateId: string | null;
    themeOverrides: ThemeOverrides;
    description: string | null;
  }) => void;
  /** The picked photo (null on remove); there is no event to upload it to. */
  onPhotoFile: (file: File | null) => void;
  /** A local (blob:) URL for a photo restored from the draft. */
  initialPhotoUrl: string | null;
  /** The /new steps: the primary button moves on instead of opening the
   *  sign-up modal (sign-up waits until Send). `choice` = which card the
   *  visitor went on with. */
  onNext?: (choice: "design" | "own") => void;
  /** "Upload my own" while signed out (the picture stays in this browser). */
  own?: SignedOutOwnCard;
};

export function CardEditor({
  event,
  templates,
  onSaved,
  signedOut,
  autoSave = false,
  primaryLabel,
  initialTab,
}: {
  /** The event being designed. Signed out there is no event yet: `id` and
   *  `slug` are empty and nothing here calls the API. */
  event: EventRow;
  templates: Template[];
  onSaved?: () => void;
  /** Signed-out mode: watermarked preview, no API calls, no exports. */
  signedOut?: SignedOutCardEditor;
  /** Save once on load (right after sign-up replays a draft), so the
   *  flattened card image is rendered with the real invitation link. */
  autoSave?: boolean;
  /** The primary button's words; the /new Card step says "Next: add guests"
   *  (it still saves the card, then onSaved moves on). Default "Save". */
  primaryLabel?: string;
  /** The tab to open on; default: "Upload my own" when the event's card is
   *  the host's own, else Designs. */
  initialTab?: CardTab;
}) {
  const storedOverrides = (event.themeOverrides as ThemeOverrides | null) ?? {};
  const storedOwn = Boolean(storedOverrides.ownCard) || Boolean(signedOut?.own?.initial?.use);
  const storedTemplate = templates.find((t) => t.id === event.templateId) ?? templates[0] ?? null;

  const [tab, setTab] = useState<CardTab>(initialTab ?? (storedOwn ? "own" : "designs"));
  const [templateId, setTemplateId] = useState<string | null>(storedTemplate?.id ?? null);
  const template = templates.find((t) => t.id === templateId) ?? storedTemplate;

  // The saved baseline, from the loaded event + its template: the initial
  // state and what the dirty check compares against. The page re-fetches the
  // event after a save, so "unsaved changes" clears itself.
  const base = initialLook(storedTemplate?.theme, storedOverrides);
  const [look, setLook] = useState<CardLook>(base);
  const { design, art, fonts, accent } = look;

  // The event's own description, edited in place (the same column the
  // invitation page renders).
  const [description, setDescription] = useState((event.description as string | null) ?? "");

  const [photoSrc, setPhotoSrc] = useState<string | null>(signedOut?.initialPhotoUrl ?? null);
  const [hasPhoto, setHasPhoto] = useState(Boolean(event.coverImageKey || signedOut?.initialPhotoUrl));
  const [busy, setBusy] = useState<null | "photo" | "save" | "export" | "video">(null);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const patch = useCallback(
    (next: Partial<CardDesign>) => setLook((l) => ({ ...l, design: { ...l.design, ...next } })),
    [],
  );
  const setFonts = useCallback(
    (update: (f: CardFonts) => CardFonts) => setLook((l) => ({ ...l, fonts: update(l.fonts) })),
    [],
  );
  const setArt = useCallback((next: string) => setLook((l) => ({ ...l, art: next })), []);
  const setAccent = useCallback((next: string) => setLook((l) => ({ ...l, accent: next })), []);

  function pickTemplate(id: string) {
    if (id === templateId) return;
    const next = templates.find((t) => t.id === id);
    if (!next) return;
    setLook((l) => switchLook(l, template?.theme, next.theme));
    setTemplateId(id);
  }

  function pickAnimatedBg(next: AnimatedBgChoice | undefined) {
    setLook((l) => ({ ...l, animatedBg: next }));
  }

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
      ...look.palette,
      accent,
      text: accent,
    }),
    [template, look.palette, accent],
  );

  const content: CardContent = useMemo(() => {
    const { dateLine, timeLine } = cardDateLines(event.startsAt, event.endsAt, event.timezone ?? "UTC");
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

  // The QR and the printed line are the same string (see displayUrl).
  const qrUrl = useMemo(() => invitationUrl(event.slug), [event.slug]);
  const descriptionDirty = description.trim() !== ((event.description as string | null) ?? "").trim();
  const templateChanged = (templateId ?? null) !== ((event.templateId as string | null) ?? storedTemplate?.id ?? null);

  // Anything changed but not saved. The card image the share buttons hand out
  // is the one uploaded on the last save, so the banner below warns.
  const dirty = descriptionDirty || templateChanged || lookChanged(look, base);

  // The stored cover image is the card's photo (one per event), exchanged for
  // a short-lived read URL because the bucket is private.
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
    // Shown from the local file straight away.
    const localUrl = URL.createObjectURL(file);
    setPhotoSrc(localUrl);
    setHasPhoto(true);
    patch({ photo: { zoom: 1, offsetX: 0, offsetY: 0 } });

    if (signedOut) {
      // No event to upload to yet: the draft keeps the file locally.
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

  /** The card off-screen at export scale (the full 1080-wide grid at 2x). */
  const exportInput = useCallback(async () => {
    await ensureCardFonts([fonts.heading, fonts.body], cardHasHindi(content, design.eyebrow));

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
  // the preview over its video (CardCanvas: transparentBg + darkInk).
  // Fire-and-forget: a failure only means Share makes it on demand.
  const refreshAnimatedVideo = useCallback(
    async (choice: AnimatedBgChoice | undefined) => {
      if (!choice) return;
      const overlay = await renderCardOverlay(await exportInput(), {
        darkInk: isLightClip(findAnimatedBg(choice)?.accent),
      });
      await requestAnimatedCard({ kind: "event", id: event.id }, overlay);
    },
    [exportInput, event.id],
  );

  async function save() {
    if (signedOut) return signedOut.onNext ? signedOut.onNext("design") : signedOut.onSignUpGate();
    setBusy("save");
    setError(null);
    try {
      // One PATCH, so the design, the design it is drawn from and an edited
      // description can't half-land. The description and template only when
      // they changed (a no-op write still bumps updated_at).
      await updateEvent(event.id, {
        themeOverrides: lookToOverrides(look),
        ...(templateChanged ? { templateId } : {}),
        ...(descriptionDirty ? { description: description.trim() || null } : {}),
      });

      const { blob, contentType } = await renderExport();
      await uploadCardImage(event.id, blob, contentType);
      void refreshAnimatedVideo(look.animatedBg).catch(() => {});

      setSavedAt(new Date().toLocaleTimeString());
      onSaved?.();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? "Your session expired. Sign in again and retry."
          : "The card couldn't be saved. Your design is still on screen, try again.",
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
  const animatedChoice = look.animatedBg ?? null;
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
    ? JSON.stringify({ templateId, themeOverrides: lookToOverrides(look), description: description.trim() || null })
    : "";
  const onDraftChange = signedOut?.onDraftChange;
  useEffect(() => {
    if (onDraftChange && draftJson) onDraftChange(JSON.parse(draftJson));
  }, [draftJson, onDraftChange]);

  // Right after sign-up (autoSave): save once, which renders and uploads the
  // card image now that the invitation has its real link. Waits for the
  // stored photo's read URL. A timer, so the export artwork is mounted first.
  // An event whose card is the host's own saves through OwnCardEditor instead.
  const autoSaved = useRef(false);
  const photoReady = !event.coverImageKey || Boolean(photoSrc);
  const designAutoSave = autoSave && !storedOverrides.ownCard;
  useEffect(() => {
    if (!designAutoSave || signedOut || autoSaved.current || !photoReady || !template) return;
    autoSaved.current = true;
    const t = setTimeout(() => void save(), 0);
    return () => clearTimeout(t);
    // save is recreated every render; the ref makes this fire exactly once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designAutoSave, signedOut, photoReady, template]);

  function reset() {
    setLook((l) => resetLook(l, template?.theme));
  }

  // --- render ---------------------------------------------------------------

  const tabBar = (
    <div role="tablist" aria-label="Card" className="grid grid-cols-3 gap-1 rounded-2xl border border-zinc-200 bg-white p-1 shadow-sm">
      {TABS.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={tab === key}
          onClick={() => setTab(key)}
          className={cn(
            "flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-semibold transition-colors sm:flex-row sm:gap-1.5 sm:text-sm",
            tab === key ? HUES.violet.solid : "text-zinc-700 hover:bg-zinc-100",
          )}
        >
          <Icon className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">{label}</span>
        </button>
      ))}
    </div>
  );

  const preview = (
    <>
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
          animatedBg={look.animatedBg}
          watermark={Boolean(signedOut)}
        />
        <p className="mt-3 text-center text-sm text-zinc-600">
          {animatedChoice
            ? "Animated: guests get it as a video with your RSVP link."
            : hasPhoto
              ? "Drag the card to reposition the photo."
              : "Add a photo in Style, or keep the design's artwork."}
        </p>
      </div>
      {signedOut ? null : (
        <InvitationLinkBox
          event={event}
          url={qrUrl}
          dirty={dirty}
          animated={Boolean(storedOverrides.animatedBg) && !storedOverrides.ownCard}
        />
      )}
    </>
  );

  const actions = (
    <div className="space-y-2">
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="lg"
          onClick={save}
          disabled={busy !== null}
          className={cn("min-h-11 w-full rounded-full font-bold sm:w-auto", HUES.violet.solid)}
        >
          {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />}
          {primaryLabel ?? (signedOut ? "Save & send: sign up free" : "Save")}
        </Button>
        {animatedChoice ? (
          <Button type="button" variant="outline" className="min-h-11" onClick={downloadVideo} disabled={busy !== null}>
            {busy === "video" ? <Loader2 className="animate-spin" /> : <Film />}
            {busy === "video" ? "Making the video…" : "Download video (MP4)"}
          </Button>
        ) : null}
        <Button type="button" variant="outline" className="min-h-11" onClick={download} disabled={busy !== null}>
          {busy === "export" ? <Loader2 className="animate-spin" /> : <Download />}
          {animatedChoice ? "Download picture" : "Download"}
        </Button>
        <Button type="button" variant="ghost" className="min-h-11" onClick={reset} disabled={busy !== null}>
          <RotateCcw />
          Reset style
        </Button>
      </div>
      {savedAt ? <p className="text-sm text-emerald-700">Saved at {savedAt}.</p> : null}
    </div>
  );

  return (
    <>
      {/* Designs + Style share the designed card's preview. */}
      <div hidden={tab === "own"}>
        <EditorFrame
          preview={preview}
          controls={
            <>
              {tabBar}
              <div role="tabpanel" aria-label={TABS.find((t) => t.key === tab)?.label} className="space-y-4">
                {tab === "designs" ? (
                  <div className="min-w-0 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm sm:p-4">
                    <TemplatePicker
                      narrow
                      templates={templates}
                      value={templateId}
                      onChange={pickTemplate}
                      sampleTitle={event.title}
                      animatedBg={look.animatedBg}
                      onAnimatedBgChange={pickAnimatedBg}
                    />
                    <p className="mt-3 text-xs text-zinc-600">
                      Changing the design keeps your words, photo and sizes. Fine-tune it in Style.
                    </p>
                  </div>
                ) : (
                  <>
                    <input ref={fileInput} type="file" accept={ACCEPTED} className="hidden" onChange={onPickPhoto} />
                    <PhotoControls
                      hasPhoto={hasPhoto}
                      busy={busy === "photo"}
                      zoom={design.photo.zoom}
                      onUpload={() => fileInput.current?.click()}
                      onRemove={removePhoto}
                      onZoom={(zoom) => patch({ photo: { ...design.photo, zoom } })}
                    />
                    <TextControls
                      design={design}
                      patch={patch}
                      description={description}
                      onDescription={setDescription}
                      descriptionDirty={descriptionDirty}
                      occasion={template?.category ?? null}
                    />
                    <FontControls fonts={fonts} onFonts={setFonts} />
                    <ColourArtControls
                      art={art}
                      onArt={setArt}
                      accent={accent}
                      onAccent={setAccent}
                      design={design}
                      patch={patch}
                    />
                    <ShapeControls design={design} patch={patch} />
                  </>
                )}
              </div>
              {actions}
            </>
          }
        />
      </div>

      {/* Kept mounted while hidden so a picked, unsaved upload survives a
          look at the Designs tab. */}
      <div hidden={tab !== "own"}>
        <OwnCardEditor
          event={event}
          active={tab === "own"}
          primaryLabel={primaryLabel}
          onSaved={onSaved}
          autoSave={autoSave && Boolean(storedOverrides.ownCard)}
          signedOut={signedOut?.own}
          layout={({ preview: ownPreview, controls }) => (
            <EditorFrame
              preview={ownPreview}
              controls={
                <>
                  {tabBar}
                  <div role="tabpanel" aria-label="Upload my own" className="space-y-4">
                    {controls}
                  </div>
                </>
              }
            />
          )}
        />
      </div>

      {/* A second copy of the artwork at export size, kept out of the preview
          so the export never depends on the preview being laid out. */}
      <div id="card-export-art" aria-hidden className="pointer-events-none absolute h-0 w-0 overflow-hidden">
        <CoverArt art={art} palette={palette} />
      </div>
    </>
  );
}

/** Preview first (sticky on desktop), controls after: the editor's layout. */
export function EditorFrame({ preview, controls }: { preview: React.ReactNode; controls: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-8">
      {/* top-20 clears a sticky page header. */}
      <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">{preview}</div>
      <div className="min-w-0 space-y-4">{controls}</div>
    </div>
  );
}

/**
 * The link the card prints, as an actual anchor. The card is a flat image:
 * no chat app can tap pixels, so the picture is what gets looked at and this
 * is what gets opened. Share buttons once the event is live.
 */
function InvitationLinkBox({
  event,
  url,
  dirty,
  animated,
}: {
  event: EventRow;
  url: string;
  dirty: boolean;
  animated: boolean;
}) {
  return (
    <div className="mx-auto mt-6 max-w-[440px] rounded-xl border border-zinc-200 bg-white/80 p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-zinc-900">Invitation link</p>
        {event.status !== "published" ? (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Draft</span>
        ) : null}
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 flex items-start gap-1.5 break-all text-sm text-zinc-700 underline underline-offset-4 hover:text-zinc-900"
      >
        {url}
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
                You have unsaved changes. <strong>Save the card</strong> before sharing, or guests get the previously
                saved design.
              </span>
            </div>
          ) : null}
          <div className="mt-3">
            <ShareButtons
              compact
              showEmail={false}
              cardImageKey={(event.cardImageKey as string | null | undefined) ?? null}
              animatedEventId={animated ? event.id : null}
              url={url}
              subject={event.title}
              message={buildInviteMessage({
                title: event.title,
                whenLabel: `${formatEventDate(event.startsAt, event.timezone)} at ${formatEventTime(event.startsAt, event.timezone)} ${formatTimeZoneLabel(event.startsAt, event.timezone)}`,
                url,
                hostName: (event.hostDisplayName as string | null) ?? null,
              })}
            />
          </div>
          <p className="mt-3 text-xs text-zinc-500">
            Send the card and this link together: the text on the card can&apos;t be tapped, this can.
          </p>
        </>
      ) : (
        <p className="mt-3 text-xs text-amber-700">This link works for guests once you send the invite.</p>
      )}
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
