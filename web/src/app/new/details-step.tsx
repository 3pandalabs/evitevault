"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { createEvent, listPublicTemplates, listTemplates, updateEvent, type EventInput } from "@/lib/api/host";
import { NEXT_LABELS, stepHref } from "@/lib/newFlow";
import { EventForm, eventFormValues } from "../dashboard/events/event-form";
import { LoadFailed, readInviteDraft, saveInviteDraft, Spinner, useHostEvent } from "./flow";

/**
 * Step 1. The event form's "steps" layout (EventForm owns the fields and the
 * validation for both this and the edit screen).
 * - Signed in: Next creates the draft event (or, coming Back, saves it) and
 *   moves on with ?event=<id>. Nothing is public until Send.
 * - Signed out: Next writes the local draft (lib/tryDraft "invite").
 */
export function DetailsStep({ eventId, signedIn }: { eventId: string | null; signedIn: boolean }) {
  return eventId ? <EditDetails eventId={eventId} /> : <NewDetails signedOut={!signedIn} />;
}

function NewDetails({ signedOut }: { signedOut: boolean }) {
  const router = useRouter();
  // Signed out with a draft: reopen it. Signed in there's no event yet, so a
  // fresh form (a stale signed-out draft is replayed only after sign-up).
  const [draft] = useState(() => readInviteDraft());

  return (
    <div className="mx-auto max-w-2xl">
      <EventForm
        variant="steps"
        initial={
          signedOut && draft
            ? { ...eventFormValues(draft.event as unknown as Record<string, unknown>), occasion: draft.occasion ?? null }
            : undefined
        }
        submitLabel={NEXT_LABELS.details}
        cancelHref={signedOut ? "/" : "/dashboard"}
        failureMessage="Couldn't save the details. Check the fields and try again."
        loadTemplates={signedOut ? listPublicTemplates : listTemplates}
        onSubmit={async (input, { occasion }) => {
          if (signedOut) {
            // A different occasion's design starts the card over.
            const sameDesign = draft?.event.templateId === input.templateId;
            saveInviteDraft({
              event: { ...input, themeOverrides: sameDesign ? (draft?.event.themeOverrides ?? {}) : {} },
              ...(sameDesign ? {} : { design: null }),
              ...(occasion ? { occasion } : {}),
              step: "design",
            });
            router.push(stepHref("card"));
            return;
          }
          try {
            const created = await createEvent(input);
            router.push(stepHref("card", created.id));
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) return router.replace("/login");
            throw err;
          }
        }}
      />
    </div>
  );
}

function EditDetails({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { event, failed } = useHostEvent(eventId);
  if (failed) return <LoadFailed />;
  if (!event) return <Spinner />;

  return (
    <div className="mx-auto max-w-2xl">
      <EventForm
        variant="steps"
        initial={eventFormValues(event)}
        submitLabel={NEXT_LABELS.details}
        cancelHref={`/dashboard/events/${eventId}`}
        failureMessage="Couldn't save the details. Check the fields and try again."
        onSubmit={async (input) => {
          // The steps form sends no themeOverrides, so the card design is
          // kept, unless the occasion (design) changed: then the card starts
          // over from the new design's look.
          const patch: Partial<EventInput> = { ...input };
          if (input.templateId === event.templateId) delete patch.templateId;
          else patch.themeOverrides = {};
          try {
            await updateEvent(eventId, patch);
            router.push(stepHref("card", eventId));
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) return router.replace("/login");
            throw err;
          }
        }}
      />
    </div>
  );
}
