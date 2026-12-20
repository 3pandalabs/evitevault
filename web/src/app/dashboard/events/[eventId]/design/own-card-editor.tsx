"use client";

import { Download, ExternalLink, ImageUp, Loader2, Save } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { presignDownload, putEventImage, updateEvent, type EventSummary, type ThemeOverrides } from "@/lib/api/host";
import { ensureCardFonts, loadImage, loadQrCode } from "@/lib/card/assets";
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
import { ShareButtons, buildInviteMessage } from "../share";

type EventRow = EventSummary & Record<string, unknown>;

// What the picker offers. HEIC is listed so iPhone files can be chosen at all;
// whether they open depends on the browser (Safari can, most others can't),
// and prepareOwnCardFile says so plainly when it can't.
const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

type Original = {
  src: string;
  width: number;
  height: number;
  /** Stored key; null until this upload has been saved. */
  key: string | null;
  /** The bytes to upload on save (new picks only). */
  pending: { blob: Blob; contentType: string } | null;
};

/**
 * "Upload your own card": the host's finished artwork becomes the invitation
 * card, and we add a QR code + RSVP line (and optionally the date, time and
 * place) below it or in a corner. The artwork is never cropped or redrawn.
 *
 * Saving uploads the original (once per pick) and the composite, then stores
 * both in ONE PATCH: `cardImageKey` = the composite (so link previews, share
 * and download work as for a designed card) and `themeOverrides.ownCard` = the
 * original + the layout, so the host can change the layout later without
 * uploading again.
 */
export function OwnCardEditor({ event, onSaved }: { event: EventRow; onSaved?: () => void }) {
  const storedOverrides = (event.themeOverrides as ThemeOverrides | null) ?? {};
  const stored = storedOverrides.ownCard ?? null;

  const [original, setOriginal] = useState<Original | null>(null);
  const [art, setArt] = useState<HTMLImageElement | null>(null);
  const [qr, setQr] = useState<HTMLImageElement | null>(null);
  const [settings, setSettings] = useState<OwnCardSettings>(() =>
    stored
      ? {
          layout: stored.layout,
          corner: stored.corner,
          showDate: stored.showDate,
          showTime: stored.showTime,
          showPlace: stored.showPlace,
        }
      : DEFAULT_OWN_CARD_SETTINGS,
  );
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

  // QR: plain black on the white strip / badge backing.
  useEffect(() => {
    let cancelled = false;
    loadQrCode(url, "#111827")
      .then((img) => {
        if (!cancelled) setQr(img);
      })
      .catch(() => {});
    void ensureCardFonts(["inter"]);
    return () => {
      cancelled = true;
    };
  }, [url]);

  const input: OwnCardInput | null = useMemo(
    () =>
      art && original
        ? { art, artWidth: original.width, artHeight: original.height, settings, qr, details, url }
        : null,
    [art, original, settings, qr, details, url],
  );

  // Live preview: the same draw call as the export, at the pane's width.
  useEffect(() => {
    const canvas = preview.current;
    if (!canvas || !input) return;
    const cssWidth = canvas.parentElement?.clientWidth || 440;
    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const compositeWidth = Math.min(2160, Math.max(1080, Math.round(input.artWidth)));
    drawOwnCard(canvas, input, (cssWidth * dpr) / compositeWidth);
  }, [input]);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : "That image couldn't be used.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!input || !original) return;
    setBusy("save");
    setError(null);
    try {
      await ensureCardFonts(["inter"]);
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

  async function download() {
    if (!input) return;
    setBusy("export");
    setError(null);
    try {
      await ensureCardFonts(["inter"]);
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

  const dirty =
    Boolean(original?.pending) ||
    !stored ||
    stored.layout !== settings.layout ||
    stored.corner !== settings.corner ||
    stored.showDate !== settings.showDate ||
    stored.showTime !== settings.showTime ||
    stored.showPlace !== settings.showPlace;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">
        <div className="relative mx-auto max-w-[440px]">
          {original ? (
            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-md">
              <canvas ref={preview} className="block h-auto w-full" aria-label="Your invitation card" />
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
                JPG, PNG or WebP, up to 15 MB. Portrait, square or landscape: we keep your design
                exactly as it is.
              </span>
            </button>
          )}

          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm font-medium text-slate-900">Invitation link</p>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 flex items-start gap-1.5 break-all text-sm text-slate-700 underline underline-offset-4 hover:text-slate-900"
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
              <p className="mt-3 text-xs text-amber-700">
                This link won&apos;t work for guests until you publish the event.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-6">
        <Section title="Your card">
          <input ref={fileInput} type="file" accept={ACCEPT} className="hidden" onChange={onPick} />
          <p className="text-sm text-slate-600">
            Made it in Canva, got it from a designer, or took a photo of a printed card? Upload it
            and we turn it into a digital invitation with a QR code and an RSVP link.
          </p>
          <Button type="button" variant="outline" onClick={() => fileInput.current?.click()} disabled={busy !== null}>
            {busy === "pick" ? <Loader2 className="animate-spin" /> : <ImageUp />}
            {original ? "Replace image" : "Upload image"}
          </Button>
          <p className="text-xs text-slate-500">
            Only upload artwork you made or have the right to use.
          </p>
        </Section>

        <Section title="What we add">
          <Choices
            label="Layout"
            options={OWN_CARD_LAYOUTS.map((l) => [l, OWN_CARD_LAYOUT_LABELS[l]] as [typeof l, string])}
            value={settings.layout}
            onChange={(layout) => setSettings((s) => ({ ...s, layout }))}
          />
          <p className="text-xs text-slate-500">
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
            <div className="space-y-2">
              <Label>Details in the strip</Label>
              <Toggle
                label={`Date (${details.dateLine})`}
                checked={settings.showDate}
                onChange={(showDate) => setSettings((s) => ({ ...s, showDate }))}
              />
              <Toggle
                label={`Time (${details.timeLine})`}
                checked={settings.showTime}
                onChange={(showTime) => setSettings((s) => ({ ...s, showTime }))}
              />
              <Toggle
                label={details.place ? `Place (${details.place})` : "Place (none set on the event)"}
                checked={settings.showPlace && Boolean(details.place)}
                disabled={!details.place}
                onChange={(showPlace) => setSettings((s) => ({ ...s, showPlace }))}
              />
              <p className="text-xs text-slate-500">
                These come from the event. Edit them on the event form and save the card again.
              </p>
            </div>
          ) : null}
        </Section>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={save} disabled={busy !== null || !input || !dirty}>
            {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />}
            Save card
          </Button>
          <Button type="button" variant="outline" onClick={download} disabled={busy !== null || !input}>
            {busy === "export" ? <Loader2 className="animate-spin" /> : <Download />}
            Download
          </Button>
        </div>
        {savedAt && <p className="text-sm text-emerald-700">Saved at {savedAt}.</p>}
        {stored && dirty && !savedAt ? (
          <p className="text-xs text-amber-700">Unsaved changes. Save the card before sharing.</p>
        ) : null}
      </div>
    </div>
  );
}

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
              "min-h-11 rounded-lg border px-3 py-1.5 text-sm transition-colors",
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

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className={cn("flex items-center gap-2 text-sm", disabled ? "text-slate-400" : "text-slate-700")}>
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-slate-300"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

function invitationUrl(slug: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://rsvpvault.3pandalabs.com";
  return `${origin}/e/${slug}`;
}
