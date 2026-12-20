"use client";

import { ChevronDown, ImageUp, Palette } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/browser";
import { listPublicTemplates, listTemplates, updateEvent, type Template, type ThemeOverrides } from "@/lib/api/host";
import type { AnimatedBgChoice } from "@/lib/animatedBg";
import { NEXT_LABELS, stepHref } from "@/lib/newFlow";
import { deleteDraftPhoto, loadDraftPhoto, saveDraftPhoto, type InviteDraft } from "@/lib/tryDraft";
import { CardEditor } from "../dashboard/events/[eventId]/design/card-editor";
import { TemplatePicker } from "../dashboard/events/template-picker";
import { useSignUpGate } from "../try/try-shell";
import {
  BackButton,
  LoadFailed,
  NEXT_BUTTON,
  readInviteDraft,
  saveInviteDraft,
  Spinner,
  useHostEvent,
  withAnimatedBg,
  type FlowEvent,
} from "./flow";

// Step 2, R1 version: today's pieces in one place. The template picker
// (designs + animated backgrounds) behind "Change design", then the card
// designer (live preview, photo, shape, text, colours) whose primary button
// is "Next: add guests". R2 replaces this with the Card step proper (preview
// on top, Designs / Upload my own / Style tabs).

export function CardStep({ eventId }: { eventId: string | null }) {
  return eventId ? <SignedInCard eventId={eventId} /> : <SignedOutCard />;
}

/** Hidden until asked for, so the card preview is the first thing on screen. */
function DesignChooser({
  templates,
  templateId,
  animatedBg,
  title,
  onTemplate,
  onAnimatedBg,
}: {
  templates: Template[];
  templateId: string | null;
  animatedBg: AnimatedBgChoice | undefined;
  title: string;
  onTemplate: (id: string) => void;
  onAnimatedBg: (next: AnimatedBgChoice | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = templates.find((t) => t.id === templateId);
  return (
    <div className="mb-6 rounded-xl border border-zinc-200 bg-white shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-zinc-900"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Palette className="size-4 shrink-0 text-violet-600" aria-hidden />
          <span className="min-w-0 truncate">
            Change design{current ? <span className="font-normal text-zinc-600"> · {current.name}</span> : null}
          </span>
        </span>
        <ChevronDown className={`size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        <div className="min-w-0 border-t border-zinc-100 p-4">
          <TemplatePicker
            templates={templates}
            value={templateId}
            onChange={onTemplate}
            sampleTitle={title}
            animatedBg={animatedBg}
            onAnimatedBgChange={onAnimatedBg}
          />
        </div>
      ) : null}
    </div>
  );
}

function SignedInCard({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { event, failed, reload } = useHostEvent(eventId);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listTemplates()
      .then((d) => setTemplates(d.templates))
      .catch(() => setError("Couldn't load the card designs. Refresh to try again."));
  }, []);

  async function patch(p: { templateId?: string; themeOverrides: ThemeOverrides }) {
    setError(null);
    try {
      await updateEvent(eventId, p);
      await reload();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return router.replace("/login");
      setError("Couldn't change the design. Try again.");
    }
  }

  if (failed) return <LoadFailed />;
  if (!event || !templates) return error ? <p className="text-sm text-red-700">{error}</p> : <Spinner />;

  const overrides = (event.themeOverrides as ThemeOverrides | null) ?? {};
  const guestsHref = stepHref("guests", eventId);
  const back = <BackButton href={stepHref("details", eventId)} />;

  // The host's own uploaded card (made on the designer's "Upload your own
  // card" tab): nothing to design here, just carry on.
  if (overrides.ownCard) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-800 shadow-sm">
          You&apos;re using your own card. We add the QR code and RSVP link to it.{" "}
          <Link href={`/dashboard/events/${eventId}/design?own=1`} className="font-semibold text-violet-700 underline">
            Change it
          </Link>
        </div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          {back}
          <Link href={guestsHref}>
            <Button type="button" size="lg" className={NEXT_BUTTON}>
              {NEXT_LABELS.card}
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <DesignChooser
        templates={templates}
        templateId={(event.templateId as string | null) ?? null}
        animatedBg={overrides.animatedBg}
        title={event.title}
        // A new design starts the card over from that design's look.
        onTemplate={(id) => void patch({ templateId: id, themeOverrides: {} })}
        onAnimatedBg={(next) => void patch({ themeOverrides: withAnimatedBg(overrides, next) })}
      />
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      <CardEditor
        // Remount on a design or background change: the editor starts from
        // the stored design.
        key={`${String(event.templateId)}:${JSON.stringify(overrides.animatedBg ?? null)}`}
        event={event}
        templates={templates}
        primaryLabel={NEXT_LABELS.card}
        // Next saves the card (the picture guests get, with the real link and
        // QR code), then moves on.
        onSaved={() => router.push(guestsHref)}
      />
      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        {back}
        <Link
          href={`/dashboard/events/${eventId}/design?own=1`}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-800 shadow-sm hover:bg-zinc-50"
        >
          <ImageUp className="size-4" aria-hidden />
          Upload my own card instead
        </Link>
      </div>
    </div>
  );
}

type Design = NonNullable<InviteDraft["design"]>;

function SignedOutCard() {
  const router = useRouter();
  const gate = useSignUpGate("invite");
  // The flow page only renders this step when a draft exists.
  const [draft, setDraft] = useState(() => readInviteDraft());
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  // undefined = still reading the photo from IndexedDB.
  const [photoUrl, setPhotoUrl] = useState<string | null | undefined>(draft?.hasPhoto ? undefined : null);

  useEffect(() => {
    listPublicTemplates()
      .then((d) => setTemplates(d.templates))
      .catch(() => setLoadError(true));
  }, []);

  useEffect(() => {
    if (photoUrl !== undefined) return;
    let alive = true;
    void loadDraftPhoto("invite").then((blob) => {
      if (!alive) return;
      if (!blob) saveInviteDraft({ hasPhoto: false });
      setPhotoUrl(blob ? URL.createObjectURL(blob) : null);
    });
    return () => {
      alive = false;
    };
  }, [photoUrl]);

  const onDraftChange = useCallback((d: Design) => {
    saveInviteDraft({ design: d });
  }, []);

  const onPhotoFile = useCallback((file: File | null) => {
    if (!file) {
      saveInviteDraft({ hasPhoto: false });
      setPhotoUrl(null);
      void deleteDraftPhoto("invite");
      return;
    }
    setPhotoUrl(URL.createObjectURL(file));
    void saveDraftPhoto("invite", file).then((ok) => saveInviteDraft({ hasPhoto: ok }));
  }, []);

  // The designer reads an event row; there is no event yet, so build one from
  // the draft. Empty id = the designer makes no API calls (signed-out mode).
  const event = draft?.event;
  const design = draft?.design ?? null;
  const row = useMemo(() => {
    if (!event) return null;
    return {
      id: "",
      slug: "your-invitation",
      status: "draft",
      title: event.title,
      startsAt: event.startsAt,
      endsAt: event.endsAt ?? null,
      timezone: event.timezone,
      locationName: event.locationName ?? null,
      hostDisplayName: event.hostDisplayName ?? null,
      description: design ? design.description : (event.description ?? null),
      templateId: event.templateId ?? null,
      themeOverrides: design?.themeOverrides ?? event.themeOverrides ?? {},
      coverImageKey: null,
      capacity: event.capacity ?? null,
      invited: 0,
      attending: 0,
      declined: 0,
      maybe: 0,
      pending: 0,
      headcount: 0,
      newResponses: 0,
    } as FlowEvent;
    // `draft` state changes only when the design is replaced (template or
    // background); the designer's own edits go straight to storage.
  }, [event, design]);

  if (!draft || !event || !row) return <Spinner />;
  if (loadError) return <p className="text-sm text-red-700">Couldn&apos;t load the card designs. Refresh to try again.</p>;
  if (!templates || photoUrl === undefined) return <Spinner />;

  const overrides = (row.themeOverrides as ThemeOverrides | null) ?? {};

  return (
    <div className="min-w-0">
      <DesignChooser
        templates={templates}
        templateId={event.templateId ?? null}
        animatedBg={overrides.animatedBg}
        title={event.title}
        onTemplate={(id) =>
          setDraft(saveInviteDraft({ event: { ...event, templateId: id, themeOverrides: {} }, design: null }))
        }
        onAnimatedBg={(next) =>
          setDraft(
            saveInviteDraft({
              event: { ...event, themeOverrides: withAnimatedBg(event.themeOverrides, next) },
              design: design ? { ...design, themeOverrides: withAnimatedBg(design.themeOverrides, next) } : null,
            }),
          )
        }
      />
      <CardEditor
        key={`${String(row.templateId)}:${JSON.stringify(overrides.animatedBg ?? null)}`}
        event={row}
        templates={templates}
        primaryLabel={NEXT_LABELS.card}
        signedOut={{
          onSignUpGate: () => {
            // Signing up from here lands back on this step.
            saveInviteDraft({ step: "design" });
            gate.show();
          },
          onNext: () => {
            saveInviteDraft({ step: "guests" });
            router.push(stepHref("guests"));
          },
          onDraftChange,
          onPhotoFile,
          initialPhotoUrl: photoUrl,
        }}
      />
      <div className="mt-6">
        <BackButton href={stepHref("details")} />
      </div>
      {gate.modal}
    </div>
  );
}
