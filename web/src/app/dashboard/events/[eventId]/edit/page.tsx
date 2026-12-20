"use client";

import { Loader2 } from "lucide-react";
import { PageHeader } from "../../../ui";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { getEvent, updateEvent, type EventInput, type ThemeOverrides } from "@/lib/api/host";
import { formatEventDate, formatEventTime, formatTimeZoneLabel } from "@/lib/utils";
import { EventForm, eventFormValues, type EventFormValues } from "../../event-form";
import { NotifyGuestsDialog, type EventChange } from "./notify-guests-dialog";

// "" and null both mean "no address"; a trailing space is not a change.
const same = (a?: string | null, b?: string | null) => (a ?? "").trim() === (b ?? "").trim();
const sameInstant = (a?: string | null, b?: string | null) =>
  a == null || b == null ? a == b : new Date(a).getTime() === new Date(b).getTime();

function describeWhen(input: { startsAt: string; endsAt?: string | null; timezone: string }) {
  const start = `${formatEventDate(input.startsAt, input.timezone)}, ${formatEventTime(input.startsAt, input.timezone)}`;
  const end = input.endsAt ? ` – ${formatEventTime(input.endsAt, input.timezone)}` : "";
  return `${start}${end} ${formatTimeZoneLabel(input.startsAt, input.timezone)}`;
}

function describeWhere(input: { locationName?: string | null; locationAddress?: string | null }) {
  return [input.locationName, input.locationAddress].filter(Boolean).join(", ");
}

/**
 * Only time and place. A guest has already acted on those — booked a sitter,
 * planned a drive — so a change to either is worth an email; a reworded
 * description or a new plus-one limit is not.
 */
function detectChanges(before: EventInput, after: EventInput): EventChange[] {
  const changes: EventChange[] = [];

  if (
    !sameInstant(before.startsAt, after.startsAt) ||
    !sameInstant(before.endsAt, after.endsAt) ||
    !same(before.timezone, after.timezone)
  ) {
    changes.push({ label: "When", from: describeWhen(before), to: describeWhen(after) });
  }

  if (!same(before.locationName, after.locationName) || !same(before.locationAddress, after.locationAddress)) {
    changes.push({ label: "Where", from: describeWhere(before), to: describeWhere(after) });
  }

  return changes;
}

export default function EditEventPage() {
  const router = useRouter();
  const { eventId } = useParams<{ eventId: string }>();

  const [initial, setInitial] = useState<Partial<EventFormValues> | null>(null);
  // The event exactly as it was loaded. Kept apart from `initial` (which is
  // form-shaped) so the saved values can be diffed against what the guests
  // were last told.
  const [original, setOriginal] = useState<EventInput | null>(null);
  const [title, setTitle] = useState<string>("");
  const [published, setPublished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingNotice, setPendingNotice] = useState<{
    changes: EventChange[];
    body: string;
  } | null>(null);

  useEffect(() => {
    getEvent(eventId)
      .then((ev) => {
        setTitle(ev.title);
        setPublished(ev.status === "published");
        setOriginal(ev as unknown as EventInput);
        setInitial(eventFormValues(ev as unknown as Record<string, unknown>));
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError("Couldn't load this event.");
      });
  }, [eventId, router]);

  if (error) return <p className="text-sm text-red-600">{error}</p>;

  // The form seeds its fields from `initial` once, on mount, so it must not be
  // rendered before the event has loaded — otherwise every field would be
  // stuck on the create-time defaults.
  if (!initial) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="size-5 animate-spin text-slate-400" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        back={{ href: `/dashboard/events/${eventId}`, label: `Back to ${title || "the event"}` }}
        eyebrow="Edit event"
        title="Event details"
        description={
          published
            ? "This invitation is published — changes are live for guests as soon as you save."
            : "This event is still a draft, so nothing you change here is visible to guests yet."
        }
      />

      <EventForm
        initial={initial}
        submitLabel="Save changes"
        cancelHref={`/dashboard/events/${eventId}`}
        failureMessage="Couldn't save the changes. Check the fields and try again."
        onSubmit={async (input) => {
          try {
            // The form owns only the artwork and the animated background of
            // themeOverrides. Carry the host's own uploaded card across, or
            // saving the details would drop it (and the API deletes the
            // original it no longer points at).
            const ownCard = (original as { themeOverrides?: ThemeOverrides | null } | null)?.themeOverrides?.ownCard;
            await updateEvent(
              eventId,
              ownCard ? { ...input, themeOverrides: { ...(input.themeOverrides ?? {}), ownCard } } : input,
            );

            // Offered only for a published event: on a draft nobody has been
            // told anything yet, so there is nothing to correct.
            const changes = published && original ? detectChanges(original, input) : [];
            if (changes.length > 0) {
              setPendingNotice({
                changes,
                body: [
                  `The details for ${input.title} have changed.`,
                  "",
                  ...changes.map((c) => `${c.label}: ${c.to}`),
                  "",
                  "Sorry for the change — the invitation has the latest details.",
                ].join("\n"),
              });
              return;
            }

            router.push(`/dashboard/events/${eventId}`);
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
              router.replace("/login");
              return;
            }
            throw err;
          }
        }}
      />

      {pendingNotice ? (
        <NotifyGuestsDialog
          eventId={eventId}
          eventTitle={title}
          changes={pendingNotice.changes}
          defaultBody={pendingNotice.body}
          onDone={() => router.push(`/dashboard/events/${eventId}`)}
        />
      ) : null}
    </div>
  );
}
