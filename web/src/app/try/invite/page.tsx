"use client";

import { ArrowLeft, Loader2, Send } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listPublicTemplates, type EventInput, type EventSummary, type Template, type ThemeOverrides } from "@/lib/api/host";
import {
  deleteDraftPhoto,
  loadDraftPhoto,
  parseInviteDraft,
  readDraftRaw,
  saveDraftPhoto,
  writeDraft,
  type InviteDraft,
} from "@/lib/tryDraft";
import { Button } from "@/components/ui/button";
import { EventForm, eventFormValues } from "../../dashboard/events/event-form";
import { CardEditor } from "../../dashboard/events/[eventId]/design/card-editor";
import { PageHeader } from "../../dashboard/ui";
import { SignedOutOnly, TryHeader, useSignUpGate } from "../try-shell";

// An invitation with RSVPs, signed out: the event form, then the card
// designer, both working from a local draft (lib/tryDraft "invite"). Save and
// Send open the sign-up modal; after sign-up /dashboard/finish-draft creates
// the event, applies the design and photo, and the designer renders the card
// image with the real invitation link. No publishing, guests, cash gifts or
// paid extras here: those all live on the event page after sign-up.
export default function TryInvitePage() {
  return (
    <SignedOutOnly signedInHref="/dashboard/events/new">
      <TryHeader kind="invite" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-10">
        <InviteEditor />
      </main>
    </SignedOutOnly>
  );
}

type Design = NonNullable<InviteDraft["design"]>;

/** Mounted only on the client (SignedOutOnly), so the draft is read while rendering. */
function InviteEditor() {
  const [draft] = useState(() => parseInviteDraft(readDraftRaw("invite")));
  const [event, setEvent] = useState<EventInput | null>(draft?.event ?? null);
  const [step, setStep] = useState<"details" | "design">(draft?.event ? draft.step : "details");
  const [photoUrl, setPhotoUrl] = useState<string | null | undefined>(draft?.hasPhoto ? undefined : null);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const gate = useSignUpGate("invite");

  // The latest design and photo flag, written with the event as the draft.
  // `opened` is the design as of the last step change: what the designer (and
  // the details form's description) start from. The ref follows every edit.
  const design = useRef<Design | null>(draft?.design ?? null);
  const [opened, setOpened] = useState<Design | null>(draft?.design ?? null);
  const hasPhoto = useRef(Boolean(draft?.hasPhoto));
  const save = useCallback((ev: EventInput | null, nextStep: "details" | "design") => {
    if (!ev) return;
    writeDraft("invite", {
      v: 1,
      event: ev,
      design: design.current,
      step: nextStep,
      hasPhoto: hasPhoto.current,
      savedAt: Date.now(),
    });
  }, []);

  useEffect(() => {
    let alive = true;
    listPublicTemplates()
      .then((d) => {
        if (alive) setTemplates(d.templates);
      })
      .catch(() => {
        if (alive) setLoadError(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!draft?.hasPhoto) return;
    let alive = true;
    loadDraftPhoto("invite").then((blob) => {
      if (!alive) return;
      if (!blob) hasPhoto.current = false;
      setPhotoUrl(blob ? URL.createObjectURL(blob) : null);
    });
    return () => {
      alive = false;
    };
  }, [draft]);

  const onDraftChange = useCallback(
    (d: { themeOverrides: ThemeOverrides; description: string | null }) => {
      design.current = d;
      save(event, "design");
    },
    [event, save],
  );

  const onPhotoFile = useCallback(
    (file: File | null) => {
      if (!file) {
        hasPhoto.current = false;
        setPhotoUrl(null);
        save(event, "design");
        void deleteDraftPhoto("invite");
        return;
      }
      setPhotoUrl(URL.createObjectURL(file));
      void saveDraftPhoto("invite", file).then((ok) => {
        hasPhoto.current = ok;
        save(event, "design");
      });
    },
    [event, save],
  );

  // The designer reads an event row; there is no event yet, so build one from
  // the draft. Empty id = the designer makes no API calls (signed-out mode);
  // the placeholder slug only shows in the watermarked preview's link line.
  const row = useMemo(() => {
    if (!event) return null;
    const d = opened;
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
      description: d ? d.description : (event.description ?? null),
      templateId: event.templateId ?? null,
      themeOverrides: d?.themeOverrides ?? event.themeOverrides ?? {},
      coverImageKey: null,
      capacity: event.capacity ?? null,
      invited: 0,
      attending: 0,
      declined: 0,
      maybe: 0,
      pending: 0,
      headcount: 0,
      newResponses: 0,
    } as EventSummary & Record<string, unknown>;
  }, [event, opened]);

  if (step === "details" || !event || !row) {
    const initial = event
      ? eventFormValues({
          ...event,
          ...(opened ? { description: opened.description } : {}),
        } as Record<string, unknown>)
      : undefined;
    return (
      <>
        <PageHeader
          back={{ href: "/try", label: "All free designs" }}
          eyebrow="Try it free"
          title="Create your invitation"
          description="The basics and a design, no account needed. Next you design the card. Sign up free when you're ready to send it and collect RSVPs."
        />
        <EventForm
          initial={initial}
          submitLabel="Next: design the card"
          cancelHref="/try"
          failureMessage="Couldn't keep your invitation. Try again."
          loadTemplates={listPublicTemplates}
          onSubmit={async (input) => {
            // A different design starts the card over from that design's look.
            if (event && input.templateId !== event.templateId) design.current = null;
            if (design.current) design.current = { ...design.current, description: input.description ?? null };
            setOpened(design.current);
            setEvent(input);
            save(input, "design");
            setStep("design");
            window.scrollTo({ top: 0 });
          }}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Try it free"
        title="Design the card"
        description="The picture you send on WhatsApp with your RSVP link. Sign up free to save it, publish the invitation and send it to guests."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 rounded-full"
              onClick={() => {
                save(event, "details");
                setOpened(design.current);
                setStep("details");
              }}
            >
              <ArrowLeft className="size-4" />
              Event details
            </Button>
            <Button type="button" className="min-h-11 rounded-full" onClick={gate.show}>
              <Send className="size-4" />
              Send it: sign up free
            </Button>
          </>
        }
      />
      {loadError ? (
        <p className="text-sm text-red-600">Couldn&apos;t load the card designs. Refresh to try again.</p>
      ) : templates === null || photoUrl === undefined ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-5 animate-spin text-slate-400" />
        </div>
      ) : (
        <CardEditor
          event={row}
          templates={templates}
          signedOut={{
            onSignUpGate: gate.show,
            onDraftChange,
            onPhotoFile,
            initialPhotoUrl: photoUrl,
          }}
        />
      )}
      {gate.modal}
    </>
  );
}
