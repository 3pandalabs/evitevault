"use client";

import { Download, ExternalLink, ImageUp, Loader2, Save } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { presignDownload, putEventImage, updateEvent, type EventSummary, type ThemeOverrides } from "@/lib/api/host";
import { ensureCardFonts, loadImage, loadQrCode } from "@/lib/card/assets";
import { hasDevanagari } from "@/lib/hindi/script";
import {
  DEFAULT_OWN_CARD_SETTINGS,
  OWN_CARD_CORNERS,
  OWN_CARD_CORNER_LABELS,
  OWN_CARD_LAYOUTS,
  OWN_CARD_LAYOUT_LABELS,
  drawOwnCard,
  prepareOwnCardFile,
  renderOwnCardToBlob,
  type OwnCardInput,
  type OwnCardSettings,
  type StoredOwnCard,
} from "@/lib/card/ownCard";
import { cardDateLines } from "@/lib/card/spec";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { cn, formatEventDate, formatEventTime, formatTimeZoneLabel } from "@/lib/utils";
import { HUES } from "../../../palette";
import { ShareButtons, buildInviteMessage } from "../share";
import { CheckRow, Choices, Section } from "./card-style-controls";

type EventRow = EventSummary & Record<string, unknown>;

// What the picker offers. HEIC is listed so iPhone files can be chosen at all;
// whether they open depends on the browser (Safari can, most others can't),
// and prepareOwnCardFile says so plainly when it can't.
const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

type Original = {
  src: string;
  width: number;
  height: number;
  /** Stored key; null until this upload has been saved (always null signed out). */
  key: string | null;
  /** The bytes to upload on save (new picks only). */
  pending: { blob: Blob; contentType: string } | null;
};

/**
 * "Upload my own" while signed out: the picture stays in this browser
 * (lib/tryDraft, IndexedDB) and is uploaded through the normal own-card path
 * after sign-up (dashboard/finish-draft).
 */
export type SignedOutOwnCard = {
  onSignUpGate: () => void;
  /** Restored from the draft: a blob: URL, its size and its settings. */
  initial: (OwnCardSettings & { src: string; width: number; height: number; use: boolean }) | null;
  /** A new picture was picked (prepared, ready to upload later). */
  onImage: (blob: Blob, size: { width: number; height: number }) => void;
  onSettings: (settings: OwnCardSettings) => void;
  /** The /new steps: go on with the own card. */
  onNext?: () => void;
};

/**
 * "Upload my own": the host's finished artwork becomes the invitation card,
 * and we add a QR code + RSVP line (and optionally the date, time and place)
 * below it or in a corner. The artwork is never cropped or redrawn.
 *
 * Saving uploads the original (once per pick) and the composite, then stores
 * both in ONE PATCH: `cardImageKey` = the composite (so link previews, share
 * and download work as for a designed card) and `themeOverrides.ownCard` = the
 * original + the layout, so the host can change the layout later without
 * uploading again. Rendered inside the card editor's "Upload my own" tab,
 * which supplies the layout (preview + tabs + controls).
 */
export function OwnCardEditor({
  event,
  onSaved,
  primaryLabel,
  autoSave = false,
  signedOut,
  active = true,
  layout,
}: {
  event: EventRow;
  onSaved?: () => void;
  /** The primary button's words (the /new Card step: "Next: add guests"). */
  primaryLabel?: string;
  /** Save once when ready (right after sign-up replayed an own card), so the
   *  composite carries the real link and QR code. */
  autoSave?: boolean;
  signedOut?: SignedOutOwnCard;
  /** False while its tab is hidden; the preview redraws when shown. */
  active?: boolean;
  layout?: (parts: { preview: React.ReactNode; controls: React.ReactNode }) => React.ReactNode;
}) {
  const storedOverrides = (event.themeOverrides as ThemeOverrides | null) ?? {};
  const stored = signedOut ? null : (storedOverrides.ownCard ?? null);
  const restored = signedOut?.initial ?? null;

  const [original, setOriginal] = useState<Original | null>(() =>
    restored ? { src: restored.src, width: restored.width, height: restored.height, key: null, pending: null } : null,
  );
  const [art, setArt] = useState<HTMLImageElement | null>(null);
  const [qr, setQr] = useState<HTMLImageElement | null>(null);
  const [settings, setSettings] = useState<OwnCardSettings>(() => {
    const from = stored ?? restored;
    return from
      ? {
          layout: from.layout,
          corner: from.corner,
          showDate: from.showDate,
          showTime: from.showTime,
          showPlace: from.showPlace,
        }
      : DEFAULT_OWN_CARD_SETTINGS;
  });
  const [busy, setBusy] = useState<null | "pick" | "save" | "export">(null);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);

  const url = useMemo(() => invitationUrl(event.slug), [event.slug]);
  const details = useMemo(() => {
    const { dateLine, timeLine } = cardDateLines(event.startsAt, event.endsAt, event.timezone ?? "UTC");
    return { dateLine, timeLine, place: event.locationName ?? null };
  }, [event.startsAt, event.endsAt, event.timezone, event.locationName]);

  // The stored original, exchanged for a short-lived read URL (private bucket).
  useEffect(() => {
    if (!stored?.key) return;
    let cancelled = false;
    presignDownload(stored.key)
      .then(({ url: src }) => {
        if (!cancelled) {
          setOriginal({ src, width: stored.width, height: stored.height, key: stored.key, pending: null });
        }
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load your uploaded card. Upload it again.");
      });
    return () => {
      cancelled = true;
    };
  }, [stored?.key, stored?.width, stored?.height]);

  // Decode whatever the current original is.
  useEffect(() => {
    if (!original) return;
    let cancelled = false;
    loadImage(original.src)
      .then((img) => {
        if (!cancelled) setArt(img);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't open your card image.");
      });
    return () => {
      cancelled = true;
    };
  }, [original]);

  // The strip prints the place name, which may be Hindi.
  const hindi = hasDevanagari(details.place);
  const [hindiReady, setHindiReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void ensureCardFonts(["inter"], hindi).then(() => {
      if (!cancelled) setHindiReady(hindi);
    });
    return () => {
      cancelled = true;
    };
  }, [hindi]);

  // QR: plain black on the white strip / badge backing.
  useEffect(() => {
    let cancelled = false;
    loadQrCode(url, "#111827")
      .then((img) => {
        if (!cancelled) setQr(img);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url]);

  // Signed out: the draft follows the settings.
  const onSettings = signedOut?.onSettings;
  const settingsJson = JSON.stringify(settings);
  useEffect(() => {
    onSettings?.(JSON.parse(settingsJson) as OwnCardSettings);
  }, [settingsJson, onSettings]);

  const input: OwnCardInput | null = useMemo(
    () =>
      art && original
        ? { art, artWidth: original.width, artHeight: original.height, settings, qr, details, url }
        : null,
    [art, original, settings, qr, details, url],
  );

  // Live preview: the same draw call as the export, at the pane's width.
  // Redrawn when its tab is shown (a hidden pane has no width).
  useEffect(() => {
    const canvas = preview.current;
    if (!canvas || !input || !active) return;
    const cssWidth = canvas.parentElement?.clientWidth || 440;
    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const compositeWidth = Math.min(2160, Math.max(1080, Math.round(input.artWidth)));
    drawOwnCard(canvas, input, (cssWidth * dpr) / compositeWidth);
  }, [input, active, hindiReady]);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy("pick");
    setError(null);
    try {
      const prepared = await prepareOwnCardFile(file, loadImage);
      setOriginal({
        src: prepared.previewUrl,
        width: prepared.width,
        height: prepared.height,
        key: null,
        pending: { blob: prepared.blob, contentType: prepared.contentType },
      });
      signedOut?.onImage(prepared.blob, { width: prepared.width, height: prepared.height });
    } catch (err) {
      setError(err instanceof Error ? err.message : "That image couldn't be used.");
    } finally {
      setBusy(null);
    }
  }

  const dirty =
    Boolean(original?.pending) ||
    !stored ||
    stored.layout !== settings.layout ||
    stored.corner !== settings.corner ||
    stored.showDate !== settings.showDate ||
    stored.showTime !== settings.showTime ||
    stored.showPlace !== settings.showPlace;

  async function save(force = false) {
    if (!original) {
      setError("Upload your card first, or pick a design on the Designs tab.");
      return;
    }
    if (signedOut) return signedOut.onNext ? signedOut.onNext() : signedOut.onSignUpGate();
    if (!input) return;
    // Nothing changed and the saved card is already this one: just go on.
    if (!force && !dirty && event.cardImageKey) {
      onSaved?.();
      return;
    }
    setBusy("save");
    setError(null);
    try {
      await ensureCardFonts(["inter"], hindi);
      const key =
        original.key ??
        (await putEventImage(event.id, "own-card", original.pending!.blob, original.pending!.contentType));
      const { blob, contentType } = await renderOwnCardToBlob(input);
      const cardImageKey = await putEventImage(event.id, "card", blob, contentType);
      const ownCard: StoredOwnCard = { key, width: original.width, height: original.height, ...settings };
      await updateEvent(event.id, {
        themeOverrides: { ...storedOverrides, ownCard },
        cardImageKey,
      });
      setOriginal({ ...original, key, pending: null });
      setSavedAt(new Date().toLocaleTimeString());
      onSaved?.();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? "Your session expired. Sign in again and retry."
          : err instanceof ApiError && err.code === "unsupported_content_type"
            ? "That image format isn't supported. Use JPG, PNG or WebP."
            : "The card couldn't be saved. Try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  // Right after sign-up: render the composite with the real link once the
  // stored picture and the QR code are loaded.
  const autoSaved = useRef(false);
  useEffect(() => {
    if (!autoSave || signedOut || autoSaved.current || !input || !qr) return;
    autoSaved.current = true;
    const t = setTimeout(() => void save(true), 0);
    return () => clearTimeout(t);
    // save is recreated every render; the ref makes this fire exactly once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, signedOut, input, qr]);

  async function download() {
    if (signedOut) return signedOut.onSignUpGate();
    if (!input) return;
    setBusy("export");
    setError(null);
    try {
      await ensureCardFonts(["inter"], hindi);
      const { blob } = await renderOwnCardToBlob(input);
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `invitation-${event.slug.slice(0, 8)}.jpg`;
      a.click();
      URL.revokeObjectURL(href);
    } catch {
      setError("The image couldn't be generated.");
    } finally {
      setBusy(null);
    }
  }

  const previewPane = (
    <div className="relative mx-auto max-w-[440px]">
      {original ? (
        <div className="relative overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-md">
          <canvas ref={preview} className="block h-auto w-full" aria-label="Your invitation card" />
          {signedOut ? (
            // The signed-out preview mark, like the designed card's.
            <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="-rotate-[30deg] select-none text-5xl font-black tracking-widest text-white/60 [text-shadow:0_1px_3px_rgba(0,0,0,0.45)]">
                PREVIEW
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={busy !== null}
          className="flex aspect-[5/7] w-full flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-violet-300 bg-violet-50 p-6 text-center text-violet-900 hover:bg-violet-100"
        >
          {busy === "pick" ? <Loader2 className="size-8 animate-spin" /> : <ImageUp className="size-8" />}
          <span className="text-base font-semibold">Upload your own card</span>
          <span className="text-sm text-violet-800">
            JPG, PNG or WebP, up to 15 MB. Portrait, square or landscape: we keep your design exactly as it is.
          </span>
        </button>
      )}

      {signedOut ? (
        <p className="mt-4 rounded-xl border border-zinc-200 bg-white/80 p-4 text-sm text-zinc-700 shadow-sm">
          Your invitation gets its own RSVP link when you sign up free. The QR code on your card points to it.
        </p>
      ) : (
        <div className="mt-6 rounded-xl border border-zinc-200 bg-white/80 p-4 shadow-sm">
          <p className="text-sm font-medium text-zinc-900">Invitation link</p>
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
            <div className="mt-3">
              <ShareButtons
                compact
                showEmail={false}
                cardImageKey={(event.cardImageKey as string | null | undefined) ?? null}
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
          ) : (
            <p className="mt-3 text-xs text-amber-700">This link works for guests once you send the invite.</p>
          )}
        </div>
      )}
    </div>
  );

  const controls = (
    <>
      <Section title="Your card">
        <input ref={fileInput} type="file" accept={ACCEPT} className="hidden" onChange={onPick} />
        <p className="text-sm text-zinc-600">
          Made it in Canva, got it from a designer, or took a photo of a printed card? Upload it and we turn it into a
          digital invitation with a QR code and an RSVP link.
        </p>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => fileInput.current?.click()}
          disabled={busy !== null}
        >
          {busy === "pick" ? <Loader2 className="animate-spin" /> : <ImageUp />}
          {original ? "Replace image" : "Upload image"}
        </Button>
        <p className="text-xs text-zinc-500">Only upload artwork you made or have the right to use.</p>
      </Section>

      <Section title="What we add">
        <Choices
          label="Layout"
          options={OWN_CARD_LAYOUTS.map((l) => [l, OWN_CARD_LAYOUT_LABELS[l]] as [typeof l, string])}
          value={settings.layout}
          onChange={(layout) => setSettings((s) => ({ ...s, layout }))}
        />
        <p className="text-xs text-zinc-500">
          {settings.layout === "strip"
            ? "A clean strip below your design with the QR code and details. Nothing covers your artwork."
            : settings.layout === "badge"
              ? "A small QR code on a white badge, in the corner you pick."
              : "Your card as it is. Guests still get the RSVP buttons on the invitation page."}
        </p>

        {settings.layout === "badge" ? (
          <Choices
            label="Corner"
            options={OWN_CARD_CORNERS.map((c) => [c, OWN_CARD_CORNER_LABELS[c]] as [typeof c, string])}
            value={settings.corner}
            onChange={(corner) => setSettings((s) => ({ ...s, corner }))}
          />
        ) : null}

        {settings.layout === "strip" ? (
          <div className="space-y-1">
            <Label>Details in the strip</Label>
            <CheckRow
              label={`Date (${details.dateLine})`}
              checked={settings.showDate}
              onChange={(showDate) => setSettings((s) => ({ ...s, showDate }))}
            />
            <CheckRow
              label={`Time (${details.timeLine})`}
              checked={settings.showTime}
              onChange={(showTime) => setSettings((s) => ({ ...s, showTime }))}
            />
            <CheckRow
              label={details.place ? `Place (${details.place})` : "Place (none set on the event)"}
              checked={settings.showPlace && Boolean(details.place)}
              disabled={!details.place}
              onChange={(showPlace) => setSettings((s) => ({ ...s, showPlace }))}
            />
            <p className="text-xs text-zinc-500">These come from the event&apos;s details.</p>
          </div>
        ) : null}
      </Section>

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
            onClick={() => void save()}
            disabled={busy !== null}
            className={cn("min-h-11 w-full rounded-full font-bold sm:w-auto", HUES.violet.solid)}
          >
            {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />}
            {primaryLabel ?? (signedOut ? "Save & send: sign up free" : "Save")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={download}
            disabled={busy !== null || !input}
          >
            {busy === "export" ? <Loader2 className="animate-spin" /> : <Download />}
            Download
          </Button>
        </div>
        {savedAt ? <p className="text-sm text-emerald-700">Saved at {savedAt}.</p> : null}
        {!signedOut && stored && dirty && !savedAt ? (
          <p className="text-xs text-amber-700">Unsaved changes. Save the card before sharing.</p>
        ) : null}
        {original ? (
          <p className="text-xs text-zinc-500">
            {primaryLabel ? "Going on from this tab uses your own card." : "Saving here makes your own card the invitation card."}{" "}
            Your own card is never animated.
          </p>
        ) : null}
      </div>
    </>
  );

  if (layout) return <>{layout({ preview: previewPane, controls })}</>;
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">{previewPane}</div>
      <div className="min-w-0 space-y-4">{controls}</div>
    </div>
  );
}

function invitationUrl(slug: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://rsvpvault.3pandalabs.com";
  return `${origin}/e/${slug}`;
}
