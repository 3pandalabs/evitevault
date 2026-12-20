"use client";

import { ArrowLeft, Loader2 } from "lucide-react";
import { PageHeader } from "../../../ui";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { getEvent, listTemplates, type EventSummary, type Template } from "@/lib/api/host";
import { CardEditor, type CardTab } from "./card-editor";
import { parseFinishThen, stepHref } from "@/lib/newFlow";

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
  // The editor's first tab: "Upload my own" when the event's card already is
  // the host's own or the link asked for it (?own=1, from the Invitation
  // tab), "Style" for ?tab=style, else Designs.
  const [tab, setTab] = useState<CardTab | null>(null);

  const load = useCallback(
    () =>
      Promise.all([getEvent(eventId), listTemplates()])
        .then(([ev, { templates: rows }]) => {
          setEvent(ev);
          setTemplates(rows);
          setTab((current) => {
            if (current) return current;
            const hasOwn = Boolean((ev.themeOverrides as { ownCard?: unknown } | null)?.ownCard);
            const query = new URLSearchParams(window.location.search);
            if (hasOwn || query.get("own") === "1") return "own";
            return query.get("tab") === "style" ? "style" : "designs";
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

  const eventHref = `/dashboard/events/${eventId}?tab=invitation`;

  return (
    <div className="min-w-0">
      <PageHeader
        back={{ href: eventHref, label: event.title }}
        eyebrow="Card"
        title="Your invitation card"
        description="The picture you send on WhatsApp, and the preview people see when the invitation link is shared. Pick a design, upload a card you already have, or fine-tune the style."
      />

      {/* The same editor as the /new Card step: one card editor, not two.
          Re-fetching after a save keeps coverImageKey and themeOverrides in
          step with what the API actually stored. */}
      <CardEditor
        event={event}
        templates={templates}
        initialTab={tab ?? undefined}
        autoSave={finishing}
        onSaved={finishing ? () => router.replace(finishedHref) : load}
      />

      <div className="mt-6">
        <Link
          href={eventHref}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-800 shadow-sm hover:bg-zinc-50"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Back to event
        </Link>
      </div>
    </div>
  );
}
