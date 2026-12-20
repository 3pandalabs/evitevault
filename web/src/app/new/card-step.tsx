"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listPublicTemplates, listTemplates, type Template, type ThemeOverrides } from "@/lib/api/host";
import { DEFAULT_OWN_CARD_SETTINGS, type OwnCardSettings } from "@/lib/card/ownCard";
import { NEXT_LABELS, stepHref } from "@/lib/newFlow";
import { deleteDraftPhoto, loadDraftOwnCard, loadDraftPhoto, saveDraftOwnCard, saveDraftPhoto } from "@/lib/tryDraft";
import { CardEditor } from "../dashboard/events/[eventId]/design/card-editor";
import type { SignedOutOwnCard } from "../dashboard/events/[eventId]/design/own-card-editor";
import { useSignUpGate } from "../try/try-shell";
import {
  BackButton,
  LoadFailed,
  readInviteDraft,
  saveInviteDraft,
  Spinner,
  useHostEvent,
  type FlowEvent,
} from "./flow";

// Step 2: the card editor (shared with the event's design page). A live
// preview, then Designs (animated ones marked) / Upload my own / Style. Its
// primary button is "Next: add guests": it saves the card (image, design,
// own card, animated MP4 pre-render), then moves on.

export function CardStep({ eventId }: { eventId: string | null }) {
  return eventId ? <SignedInCard eventId={eventId} /> : <SignedOutCard />;
}

function SignedInCard({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { event, failed } = useHostEvent(eventId);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listTemplates()
      .then((d) => setTemplates(d.templates))
      .catch(() => setError("Couldn't load the card designs. Refresh to try again."));
  }, []);

  if (failed) return <LoadFailed />;
  if (!event || !templates) return error ? <p className="text-sm text-red-700">{error}</p> : <Spinner />;

  return (
    <div className="min-w-0">
      <CardEditor
        event={event}
        templates={templates}
        primaryLabel={NEXT_LABELS.card}
        // Next saves the card (the picture guests get, with the real link and
        // QR code), then moves on.
        onSaved={() => router.push(stepHref("guests", eventId))}
      />
      <div className="mt-6">
        <BackButton href={stepHref("details", eventId)} />
      </div>
    </div>
  );
}

type OwnRestore = NonNullable<SignedOutOwnCard["initial"]>;

function SignedOutCard() {
  const router = useRouter();
  const gate = useSignUpGate("invite");
  // The flow page only renders this step when a draft exists. Read once: the
  // editor's own edits go straight to storage.
  const [draft] = useState(() => readInviteDraft());
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  // undefined = still reading from IndexedDB.
  const [photoUrl, setPhotoUrl] = useState<string | null | undefined>(draft?.hasPhoto ? undefined : null);
  const [own, setOwn] = useState<OwnRestore | null | undefined>(draft?.ownCard ? undefined : null);
  // The own-card editor's latest settings, for when the picture comes after
  // the host already changed the layout.
  const ownSettings = useRef<OwnCardSettings>(draft?.ownCard ?? DEFAULT_OWN_CARD_SETTINGS);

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

  useEffect(() => {
    if (own !== undefined) return;
    let alive = true;
    const meta = draft?.ownCard;
    void loadDraftOwnCard().then((blob) => {
      if (!alive) return;
      if (!blob || !meta) {
        saveInviteDraft({ ownCard: null });
        setOwn(null);
        return;
      }
      setOwn({ ...meta, src: URL.createObjectURL(blob) });
    });
    return () => {
      alive = false;
    };
  }, [own, draft?.ownCard]);

  const onDraftChange = useCallback(
    (d: { templateId: string | null; themeOverrides: ThemeOverrides; description: string | null }) => {
      const current = readInviteDraft();
      if (!current) return;
      saveInviteDraft({
        event: { ...current.event, templateId: d.templateId ?? current.event.templateId ?? null },
        design: { themeOverrides: d.themeOverrides, description: d.description },
      });
    },
    [],
  );

  const onPhotoFile = useCallback((file: File | null) => {
    if (!file) {
      saveInviteDraft({ hasPhoto: false });
      setPhotoUrl(null);
      void deleteDraftPhoto("invite");
      return;
    }
    void saveDraftPhoto("invite", file).then((ok) => saveInviteDraft({ hasPhoto: ok }));
  }, []);

  const ownHandlers = useMemo(
    () => ({
      onImage: (blob: Blob, size: { width: number; height: number }) => {
        void saveDraftOwnCard(blob).then((ok) => {
          if (!ok) return;
          const use = readInviteDraft()?.ownCard?.use ?? false;
          saveInviteDraft({ ownCard: { ...ownSettings.current, ...size, use } });
        });
      },
      onSettings: (settings: OwnCardSettings) => {
        ownSettings.current = settings;
        const current = readInviteDraft()?.ownCard;
        if (current) saveInviteDraft({ ownCard: { ...current, ...settings } });
      },
    }),
    [],
  );

  // Going on from a tab decides which card is used after sign-up.
  const goOn = useCallback(
    (choice: "design" | "own") => {
      const current = readInviteDraft()?.ownCard;
      saveInviteDraft({ step: "guests", ...(current ? { ownCard: { ...current, use: choice === "own" } } : {}) });
      router.push(stepHref("guests"));
    },
    [router],
  );

  // The designer reads an event row; there is no event yet, so build one from
  // the draft. Empty id = the designer makes no API calls (signed-out mode).
  const row = useMemo(() => {
    const event = draft?.event;
    if (!event) return null;
    const design = draft?.design ?? null;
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
  }, [draft]);

  if (!draft || !row) return <Spinner />;
  if (loadError) return <p className="text-sm text-red-700">Couldn&apos;t load the card designs. Refresh to try again.</p>;
  if (!templates || photoUrl === undefined || own === undefined) return <Spinner />;

  const showGate = () => {
    // Signing up from here lands back on this step.
    saveInviteDraft({ step: "design" });
    gate.show();
  };

  return (
    <div className="min-w-0">
      <CardEditor
        event={row}
        templates={templates}
        primaryLabel={NEXT_LABELS.card}
        signedOut={{
          onSignUpGate: showGate,
          onNext: goOn,
          onDraftChange,
          onPhotoFile,
          initialPhotoUrl: photoUrl,
          own: {
            onSignUpGate: showGate,
            initial: own,
            onImage: ownHandlers.onImage,
            onSettings: ownHandlers.onSettings,
            onNext: () => goOn("own"),
          },
        }}
      />
      <div className="mt-6">
        <BackButton href={stepHref("details")} />
      </div>
      {gate.modal}
    </div>
  );
}
