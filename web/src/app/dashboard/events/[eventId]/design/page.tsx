"use client";

import { Loader2 } from "lucide-react";
import { PageHeader } from "../../../ui";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { getEvent, listTemplates, type EventSummary, type Template } from "@/lib/api/host";
import { CardEditor } from "./card-editor";
import { OwnCardEditor } from "./own-card-editor";
import { parseFinishThen, stepHref } from "@/lib/newFlow";
import { cn } from "@/lib/utils";

/**
 * Loads what the designer needs and gets out of the way.
 *
 * Client-rendered like the rest of the dashboard — see the note at the top of
 * lib/api/host.ts. The API is the authorization boundary; this page only
 * redirects on a 401 so the host lands somewhere sensible rather than staring
 * at a spinner.
 */
export default function DesignCardPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const router = useRouter();
  // ?finish=1: just created from a signed-out draft (the /new steps). Save
  // once (it renders the card image with the real link), then hand back to
  // the step they signed up from (?then=card|guests|send), else the event.
  const search = useSearchParams();
  const finishing = search?.get("finish") === "1";
  const then = parseFinishThen(search?.get("then"));
  const finishedHref = then ? stepHref(then, eventId) : `/dashboard/events/${eventId}`;

  const [event, setEvent] = useState<(EventSummary & Record<string, unknown>) | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [error, setError] = useState<string | null>(null);
  // "design" = the card designer; "own" = Upload your own card. Starts on
  // "own" when the event's card already is the host's own, or when the link
  // asked for it (?own=1, from event creation and the Invitation tab). Read
  // from window rather than useSearchParams to keep this page out of a
  // Suspense boundary.
  const [mode, setMode] = useState<"design" | "own" | null>(null);

  const load = useCallback(
    () =>
      Promise.all([getEvent(eventId), listTemplates()])
        .then(([ev, { templates: rows }]) => {
          setEvent(ev);
          setTemplates(rows);
          setMode((current) => {
            if (current) return current;
            const hasOwn = Boolean((ev.themeOverrides as { ownCard?: unknown } | null)?.ownCard);
            const asked = new URLSearchParams(window.location.search).get("own") === "1";
            return hasOwn || asked ? "own" : "design";
          });
        })
        .catch((err) => {
          if (err instanceof ApiError && err.status === 401) {
            router.replace("/login");
            return;
          }
          setError("This invitation couldn't be loaded.");
        }),
    [eventId, router],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p className="text-slate-700">{error}</p>
        <Link href="/dashboard" className="mt-4 inline-block text-sm underline">
          Back to your events
        </Link>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="animate-spin text-slate-400" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        back={{ href: `/dashboard/events/${eventId}?tab=invitation`, label: event.title }}
        eyebrow="Design"
        title="Your invitation card"
        description="The image you send to WhatsApp, and the preview people see when the invitation link is shared. Design one here, or upload a card you already have and we add the QR code and RSVP link."
      />

      <div role="tablist" aria-label="Card type" className="mb-6 flex flex-wrap gap-2">
        {(
          [
            ["design", "Design a card"],
            ["own", "Upload your own card"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={mode === key}
            onClick={() => setMode(key)}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm font-medium transition-colors",
              mode === key
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-zinc-200 bg-white text-zinc-700 shadow-sm hover:bg-zinc-50",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Re-fetching after a save keeps coverImageKey and themeOverrides in step
          with what the API actually stored, so a reload can't surprise anyone.
          Whichever editor saves last decides the event's card. */}
      {mode === "own" ? (
        <OwnCardEditor event={event} onSaved={load} />
      ) : (
        <CardEditor
          event={event}
          templates={templates}
          autoSave={finishing}
          onSaved={finishing ? () => router.replace(finishedHref) : load}
        />
      )}
    </div>
  );
}
