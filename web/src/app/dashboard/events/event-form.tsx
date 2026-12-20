"use client";

import { ChevronDown, ImageUp, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { listTemplates, type EventInput, type Template } from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { browserTimeZone, timeZones, utcToZonedWallTime, zonedWallTimeToUtc } from "@/lib/datetime";
import { ART_CHOICES, ART_LABELS, CoverArt, type ArtPalette } from "@/lib/coverArt";
import { categoryLabel, sortCategories } from "@/lib/templateCategories";
import { timeZoneAbbr } from "@/lib/tzAbbr";
import { cn } from "@/lib/utils";
import { HUES } from "../palette";
import { TemplatePicker } from "./template-picker";
import type { AnimatedBgChoice } from "@/lib/animatedBg";

// Wall-clock strings, not instants: every date field here is what a
// `datetime-local` input holds, read in `timezone`. The conversion to absolute
// time happens once, on submit. See lib/datetime.ts for why this isn't
// new Date().
export type EventFormValues = {
  title: string;
  description: string;
  hostDisplayName: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  locationName: string;
  locationAddress: string;
  locationMapUrl: string;
  templateId: string | null;
  allowPlusOnes: boolean;
  maxPlusOnes: number;
  collectDietary: boolean;
  allowPublicRsvp: boolean;
  guestbookEnabled: boolean;
  showGuestList: boolean;
  capacity: string;
  /** Cover artwork override; null keeps whatever the design ships with. */
  art: string | null;
  /** Explicit background clip (themeOverrides.animatedBg): undefined =
   *  design's own, null = no animation, object = that clip. */
  animatedBg?: AnimatedBgChoice;
  photoAlbumUrl: string;
};

// The API stores absolute instants; the form edits wall-clock time in the
// event's own zone. Converting here rather than in the form keeps the form
// unaware of which representation it was handed. Used by the edit screen
// (a loaded event) and the signed-out /try/invite editor (its draft body).
export function eventFormValues(ev: Record<string, unknown>): Partial<EventFormValues> {
  const timezone = (ev.timezone as string) ?? undefined;
  const startsAt = ev.startsAt as string | null;
  const endsAt = ev.endsAt as string | null;

  return {
    title: (ev.title as string) ?? "",
    description: (ev.description as string | null) ?? "",
    hostDisplayName: (ev.hostDisplayName as string | null) ?? "",
    startsAt: startsAt && timezone ? utcToZonedWallTime(startsAt, timezone) : undefined,
    endsAt: endsAt && timezone ? utcToZonedWallTime(endsAt, timezone) : "",
    timezone,
    locationName: (ev.locationName as string | null) ?? "",
    locationAddress: (ev.locationAddress as string | null) ?? "",
    locationMapUrl: (ev.locationMapUrl as string | null) ?? "",
    templateId: (ev.templateId as string | null) ?? null,
    allowPlusOnes: (ev.allowPlusOnes as boolean | undefined) ?? true,
    maxPlusOnes: (ev.maxPlusOnes as number | undefined) ?? 2,
    collectDietary: (ev.collectDietary as boolean | undefined) ?? false,
    allowPublicRsvp: (ev.allowPublicRsvp as boolean | undefined) ?? true,
    guestbookEnabled: (ev.guestbookEnabled as boolean | undefined) ?? true,
    showGuestList: (ev.showGuestList as boolean | undefined) ?? false,
    capacity: ev.capacity == null ? "" : String(ev.capacity),
    photoAlbumUrl: (ev.photoAlbumUrl as string | null) ?? "",
    art: (ev.themeOverrides as { art?: string } | null)?.art ?? null,
    // Keep undefined (design's own) and null (no animation) apart.
    animatedBg: (
      ev.themeOverrides as { animatedBg?: { category: string; slug: string } | null } | null
    )?.animatedBg,
  };
}

// Sensible default: 7pm a week out, rounded, so the form opens on a plausible
// evening rather than "now", which is never when a party starts.
export function defaultStart(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  d.setHours(19, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * The create and edit screens are the same form over the same fields — kept as
 * one component so a field added to one can't silently go missing from the
 * other. The parent owns what happens on submit (create vs. PATCH, and where
 * to go afterwards); this owns the fields, the local validation and the
 * pending state.
 *
 * `onSubmit` may throw: the parent handles auth redirects, and anything else
 * surfaces here as `failureMessage`.
 */
export function EventForm({
  initial,
  submitLabel,
  cancelHref,
  failureMessage,
  onSubmit,
  offerOwnCard = false,
  loadTemplates = listTemplates,
  variant = "full",
}: {
  initial?: Partial<EventFormValues>;
  submitLabel: string;
  cancelHref: string;
  failureMessage: string;
  onSubmit: (input: EventInput, extra: { ownCard: boolean }) => Promise<void>;
  /** Show the "Upload your own card" option (event creation only). */
  offerOwnCard?: boolean;
  /** Where the design list comes from. The signed-out /try/invite editor
   *  passes listPublicTemplates (system designs, no token). */
  loadTemplates?: () => Promise<{ templates: Template[] }>;
  /** "steps" = the Details step of the /new flow: occasion chips, name, when
   *  and where up front, everything else under a collapsed "More options",
   *  and no design section (the Card step owns the design, so themeOverrides
   *  is left out of the submitted input). "full" = the edit screen. */
  variant?: "full" | "steps";
}) {
  const zones = useMemo(() => timeZones(), []);
  const steps = variant === "steps";
  // "Asia/Kolkata (IST)", "America/New York (EST)": the abbreviation guests
  // see on the invitation (lib/tzAbbr), computed once.
  const zoneLabels = useMemo(() => {
    const now = new Date();
    return new Map(zones.map((z) => [z, `${z.replace(/_/g, " ")} (${timeZoneAbbr(now, z)})`]));
  }, [zones]);

  const [templates, setTemplates] = useState<Template[]>([]);

  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [hostDisplayName, setHostDisplayName] = useState(initial?.hostDisplayName ?? "");
  const [startsAt, setStartsAt] = useState(initial?.startsAt ?? defaultStart);
  const [endsAt, setEndsAt] = useState(initial?.endsAt ?? "");
  const [timezone, setTimezone] = useState(initial?.timezone ?? browserTimeZone);
  const [locationName, setLocationName] = useState(initial?.locationName ?? "");
  const [locationAddress, setLocationAddress] = useState(initial?.locationAddress ?? "");
  const [locationMapUrl, setLocationMapUrl] = useState(initial?.locationMapUrl ?? "");
  const [templateId, setTemplateId] = useState<string | null>(initial?.templateId ?? null);

  const [allowPlusOnes, setAllowPlusOnes] = useState(initial?.allowPlusOnes ?? true);
  const [maxPlusOnes, setMaxPlusOnes] = useState(initial?.maxPlusOnes ?? 2);
  const [collectDietary, setCollectDietary] = useState(initial?.collectDietary ?? false);
  const [allowPublicRsvp, setAllowPublicRsvp] = useState(initial?.allowPublicRsvp ?? true);
  const [guestbookEnabled, setGuestbookEnabled] = useState(initial?.guestbookEnabled ?? true);
  const [showGuestList, setShowGuestList] = useState(initial?.showGuestList ?? false);
  const [capacity, setCapacity] = useState(initial?.capacity ?? "");
  const [photoAlbumUrl, setPhotoAlbumUrl] = useState(initial?.photoAlbumUrl ?? "");
  const [art, setArt] = useState<string | null>(initial?.art ?? null);
  // The explicit background clip, picked from the clip cards in the design
  // browser. undefined = design's own, null = none, object = that clip.
  const [animatedBg, setAnimatedBg] = useState<AnimatedBgChoice | undefined>(initial?.animatedBg);

  const selectedTemplate = templates.find((t) => t.id === templateId) ?? null;

  // "Upload your own card" picked at creation: the parent sends the host
  // straight to the upload step after saving. The template still styles the
  // invitation page around the card.
  const [ownCard, setOwnCard] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadTemplates()
      .then((d) => {
        setTemplates(d.templates);
        // Only defaults when nothing is chosen yet, so editing an event keeps
        // the design it was created with.
        setTemplateId((current) => current ?? d.templates[0]?.id ?? null);
      })
      .catch(() => setError("Couldn't load invitation templates."));
  }, [loadTemplates]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const start = zonedWallTimeToUtc(startsAt, timezone);
      const end = endsAt ? zonedWallTimeToUtc(endsAt, timezone) : null;

      if (end && end < start) {
        setError("The end time is before the start time.");
        return;
      }

      await onSubmit({
        title: title.trim(),
        description: description.trim() || null,
        hostDisplayName: hostDisplayName.trim() || null,
        startsAt: start.toISOString(),
        endsAt: end ? end.toISOString() : null,
        timezone,
        locationName: locationName.trim() || null,
        locationAddress: locationAddress.trim() || null,
        locationMapUrl: locationMapUrl.trim() || null,
        templateId,
        allowPlusOnes,
        maxPlusOnes,
        capacity: capacity ? Number(capacity) : null,
        collectDietary,
        allowPublicRsvp,
        guestbookEnabled,
        guestPhotosEnabled: guestbookEnabled,
        showGuestList,
        photoAlbumUrl: photoAlbumUrl.trim() || null,
        // An empty object rather than null: null would also be the way to clear
        // every other per-event override, and this form only owns the artwork.
        // The steps variant shows no design controls, so it sends none.
        ...(steps
          ? {}
          : {
              themeOverrides: {
                ...(art ? { art } : {}),
                ...(animatedBg !== undefined ? { animatedBg } : {}),
              },
            }),
      }, { ownCard: offerOwnCard && ownCard });
    } catch {
      setError(failureMessage);
    } finally {
      setSubmitting(false);
    }
  }

  // Field blocks, shared by both layouts so a field can't drift between them.
  const titleField = (
    <>
          <div className="space-y-1.5">
            <Label htmlFor="title">Event title</Label>
            <Input
              id="title"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Thanksgiving at ours"
            />
          </div>
    </>
  );
  const hostField = (
    <>
          <div className="space-y-1.5">
            <Label htmlFor="host">Hosted by</Label>
            <Input
              id="host"
              maxLength={120}
              value={hostDisplayName}
              onChange={(e) => setHostDisplayName(e.target.value)}
              placeholder="Marie and Liam"
            />
            <p className="text-xs text-slate-500">
              Shown on the invitation. Leave blank to use your account name.
            </p>
          </div>
    </>
  );
  const descriptionField = (
    <>
          <div className="space-y-1.5">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              rows={5}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Come for the turkey, stay for the pie…"
            />
          </div>
    </>
  );
  const startsField = (
    <>
            <div className="space-y-1.5">
              <Label htmlFor="starts">Starts</Label>
              <Input
                id="starts"
                type="datetime-local"
                required
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </div>
    </>
  );
  const endsField = (
    <>
            <div className="space-y-1.5">
              <Label htmlFor="ends">Ends (optional)</Label>
              <Input
                id="ends"
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </div>
    </>
  );
  const tzField = (
    <>
          <div className="space-y-1.5">
            <Label htmlFor="tz">Timezone</Label>
            <select
              id="tz"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="flex min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {zones.map((z) => (
                <option key={z} value={z}>
                  {zoneLabels.get(z) ?? z}
                </option>
              ))}
            </select>
            {/* The times above are read in this zone, not the guest's — an
                invitation that says 7pm must say 7pm to everyone. */}
            <p className="text-xs text-slate-500">
              The invitation shows these times in this zone for every guest, wherever they are.
            </p>
          </div>
    </>
  );
  const placeField = (
    <>
          <div className="space-y-1.5">
            <Label htmlFor="loc-name">Place name</Label>
            <Input
              id="loc-name"
              maxLength={200}
              value={locationName}
              onChange={(e) => setLocationName(e.target.value)}
              placeholder="The house"
            />
          </div>
    </>
  );
  const addressField = (
    <>
          <div className="space-y-1.5">
            <Label htmlFor="loc-addr">Address</Label>
            <Input
              id="loc-addr"
              maxLength={500}
              value={locationAddress}
              onChange={(e) => setLocationAddress(e.target.value)}
              placeholder="42 Maple Street, Portland, OR 97201"
            />
          </div>
    </>
  );
  const mapField = (
    <>
          <div className="space-y-1.5">
            <Label htmlFor="loc-map">Map link</Label>
            <Input
              id="loc-map"
              type="url"
              maxLength={2000}
              value={locationMapUrl}
              onChange={(e) => setLocationMapUrl(e.target.value)}
              placeholder="https://maps.google.com/?q=…"
            />
          </div>
    </>
  );
  const rsvpFields = (
    <>
          <Toggle
            id="public-rsvp"
            checked={allowPublicRsvp}
            onChange={setAllowPublicRsvp}
            label="Anyone with the link can RSVP"
            hint="Off means only guests you invite personally can respond."
          />
          <Toggle
            id="plus-ones"
            checked={allowPlusOnes}
            onChange={setAllowPlusOnes}
            label="Allow plus-ones"
          />
          {allowPlusOnes ? (
            <div className="space-y-1.5 pl-6">
              <Label htmlFor="max-plus">Maximum per guest</Label>
              <Input
                id="max-plus"
                type="number"
                min={0}
                max={20}
                value={maxPlusOnes}
                onChange={(e) => setMaxPlusOnes(Number(e.target.value) || 0)}
                className="max-w-24"
              />
            </div>
          ) : null}
          <Toggle
            id="dietary"
            checked={collectDietary}
            onChange={setCollectDietary}
            label="Ask for dietary requirements"
          />
          <Toggle
            id="guestbook"
            checked={guestbookEnabled}
            onChange={setGuestbookEnabled}
            label="Enable the guestbook"
            hint="Guests can leave messages and photos on the invitation."
          />
          <Toggle
            id="guest-list"
            checked={showGuestList}
            onChange={setShowGuestList}
            label="Show who's coming"
            hint="First names only, on the public invitation."
          />
          <div className="space-y-1.5">
            <Label htmlFor="capacity">Capacity (optional)</Label>
            <Input
              id="capacity"
              type="number"
              min={1}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="No limit"
              className="max-w-32"
            />
          </div>
    </>
  );
  const albumField = (
    <>
          <div className="space-y-1.5">
            <Label htmlFor="album-url">Shared photo album link</Label>
            <Input
              id="album-url"
              type="url"
              maxLength={2000}
              value={photoAlbumUrl}
              onChange={(e) => setPhotoAlbumUrl(e.target.value)}
              placeholder="https://photos.app.goo.gl/…"
            />
            <p className="text-xs text-slate-500">
              In Google Photos, create an album, turn on{" "}
              <span className="font-medium">Share &rarr; Collaborate</span> so guests can add their
              own pictures, copy the link and paste it here. Any album link works — iCloud, Drive,
              anything else. It appears on the invitation, and you can email it to your guests from
              the event page.
            </p>
            <a
              href="https://photos.google.com/albums"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-xs font-medium text-amber-700 underline underline-offset-4"
            >
              Open Google Photos albums &rarr;
            </a>
          </div>
    </>
  );
  const footer = (
    <>
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}

      <div className="flex gap-3">
        <Button type="submit" size="lg" disabled={submitting || !title.trim()}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
          {offerOwnCard && ownCard ? "Save & upload card" : submitLabel}
        </Button>
        <Link href={cancelHref}>
          <Button type="button" variant="ghost" size="lg">
            Cancel
          </Button>
        </Link>
      </div>
    </>
  );

  // The Details step: what a first-time host needs, nothing more. The
  // occasion picks a starting design (the first of that category); the Card
  // step is where the design itself is chosen.
  function renderSteps() {
    const categories = sortCategories(templates.map((t) => t.category));
    const occasion = selectedTemplate?.category ?? null;
    const [date, time] = [startsAt.slice(0, 10), startsAt.slice(11, 16)];
    return (
      <form onSubmit={handleSubmit} className="space-y-5">
        <Card>
          <CardContent className="space-y-5 pt-6">
            {categories.length > 0 ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold text-zinc-900">What are you hosting?</legend>
                <div className="flex flex-wrap gap-2">
                  {categories.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={occasion === c}
                      onClick={() => {
                        if (occasion === c) return;
                        setTemplateId(templates.find((t) => t.category === c)?.id ?? null);
                        setAnimatedBg(undefined);
                      }}
                      className={cn(
                        "min-h-11 rounded-full border px-4 text-sm font-medium transition-colors",
                        occasion === c
                          ? cn("border-transparent", HUES.violet.solid)
                          : "border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50",
                      )}
                    >
                      {categoryLabel(c)}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}

            {titleField}

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="start-date">Date</Label>
                <Input
                  id="start-date"
                  type="date"
                  required
                  className="min-h-11"
                  value={date}
                  onChange={(e) => e.target.value && setStartsAt(`${e.target.value}T${time || "19:00"}`)}
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="start-time">Time</Label>
                <Input
                  id="start-time"
                  type="time"
                  required
                  className="min-h-11"
                  value={time}
                  onChange={(e) => e.target.value && setStartsAt(`${date}T${e.target.value}`)}
                />
              </div>
              <div className="min-w-0 sm:col-span-3">{tzField}</div>
            </div>

            {placeField}
            {addressField}
          </CardContent>
        </Card>

        {/* Everything optional, closed until asked for. All of it is also
            editable later on the event page. */}
        <details className="group rounded-xl border border-zinc-200 bg-white shadow-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-zinc-900">
            <span className="min-w-0">
              More options
              <span className="block text-xs font-normal text-zinc-500">
                Host name, description, end time, map link, plus-ones, capacity, guestbook, photo album
              </span>
            </span>
            <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-4 border-t border-zinc-100 px-4 py-4">
            {hostField}
            {descriptionField}
            {endsField}
            {mapField}
            {rsvpFields}
            {albumField}
          </div>
        </details>

        {error ? (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Link href={cancelHref} className="sm:w-auto">
            <Button type="button" variant="ghost" size="lg" className="min-h-11 w-full rounded-full sm:w-auto">
              Cancel
            </Button>
          </Link>
          <Button
            type="submit"
            size="lg"
            className={cn("min-h-11 w-full rounded-full font-bold sm:w-auto", HUES.violet.solid)}
            disabled={submitting || !title.trim()}
          >
            {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
            {submitLabel}
          </Button>
        </div>
      </form>
    );
  }

  if (steps) return renderSteps();

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>The basics</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {titleField}
          {hostField}
          {descriptionField}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>When</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {startsField}
            {endsField}
          </div>

          {tzField}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Where</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {placeField}
          {addressField}
          {mapField}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Design</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {offerOwnCard ? (
            <button
              type="button"
              aria-pressed={ownCard}
              onClick={() => setOwnCard((v) => !v)}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors",
                ownCard
                  ? "border-violet-500 bg-violet-50 ring-2 ring-violet-200"
                  : "border-zinc-200 bg-white hover:bg-zinc-50",
              )}
            >
              <span className="mt-0.5 rounded-lg bg-violet-100 p-2 text-violet-700">
                <ImageUp className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-zinc-900">
                  Upload your own card {ownCard ? "(selected)" : ""}
                </span>
                <span className="mt-0.5 block text-sm text-zinc-600">
                  Already have a card from Canva, a designer or a printed one? After you save, upload
                  it and we add the QR code and RSVP link. The design below still styles the
                  invitation page.
                </span>
                {ownCard ? (
                  <span className="mt-2 block text-sm font-medium text-violet-800">
                    Next: fill in the details above, then press &ldquo;Save &amp; upload card&rdquo;
                    at the bottom &mdash; you&apos;ll upload your card on the next screen.
                  </span>
                ) : null}
              </span>
            </button>
          ) : null}
          <TemplatePicker
            templates={templates}
            value={templateId}
            onChange={(id) => {
              setTemplateId(id);
              // One background slot: picking a design replaces a chosen clip.
              setAnimatedBg(undefined);
            }}
            sampleTitle={title}
            animatedBg={animatedBg}
            onAnimatedBgChange={setAnimatedBg}
          />

          {/* Artwork is separate from the design so a host can keep the
              typography and colours they like and still swap the picture — the
              two used to be one decision, which meant changing the artwork
              meant changing the whole invitation. */}
          {selectedTemplate ? (
            <div className="space-y-2 border-t border-slate-100 pt-5">
              <div>
                <Label>Cover artwork</Label>
                <p className="text-xs text-slate-500">
                  Drawn in this design&apos;s own colours. Upload a photo on the event page
                  afterwards and it takes the artwork&apos;s place.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                <ArtTile
                  label="Design's own"
                  art={selectedTemplate.theme.art ?? "plain"}
                  palette={selectedTemplate.theme.palette}
                  selected={art === null}
                  onClick={() => setArt(null)}
                />
                {ART_CHOICES.map((a) => (
                  <ArtTile
                    key={a}
                    label={ART_LABELS[a]}
                    art={a}
                    palette={selectedTemplate.theme.palette}
                    selected={art === a}
                    onClick={() => setArt(a)}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>RSVPs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {rsvpFields}
        </CardContent>
      </Card>

      {/* Deliberately a link the host pastes rather than a Google account
          connection. Google Photos' API only lets an app see media it uploaded
          itself, so an album created from here would sit empty next to the one
          the host is actually filling from their phone. Making the album is
          three taps in the Photos app; sending it to everyone who came is the
          part that's tedious, and that's what the event page does. */}
      <Card>
        <CardHeader>
          <CardTitle>Photos afterwards</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {albumField}
        </CardContent>
      </Card>

      {footer}
    </form>
  );
}

function ArtTile({
  label,
  art,
  palette,
  selected,
  onClick,
}: {
  label: string;
  art: string;
  palette: ArtPalette;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={label}
      className={cn(
        "overflow-hidden rounded-lg border-2 text-left transition",
        selected ? "border-slate-900" : "border-slate-200 hover:border-slate-300",
      )}
    >
      <div className="h-12">
        <CoverArt art={art} palette={palette} />
      </div>
      <p className="truncate px-1.5 py-1 text-[11px] text-slate-600">{label}</p>
    </button>
  );
}

function Toggle({
  id,
  checked,
  onChange,
  label,
  hint,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <div className="flex gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 size-4 shrink-0 rounded border-slate-300"
      />
      <div>
        <Label htmlFor={id}>{label}</Label>
        {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
      </div>
    </div>
  );
}
