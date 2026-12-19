"use client";

import { Loader2 } from "lucide-react";
import { PageHeader } from "../../../ui";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { getEvent, listTemplates, type EventSummary, type Template } from "@/lib/api/host";
import { CardEditor } from "./card-editor";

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
  // ?finish=1: just created from a signed-out /try/invite draft. Save once (it
  // renders the card image with the real link), then open the event.
  const finishing = useSearchParams()?.get("finish") === "1";

  const [event, setEvent] = useState<(EventSummary & Record<string, unknown>) | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      Promise.all([getEvent(eventId), listTemplates()])
        .then(([ev, { templates: rows }]) => {
          setEvent(ev);
          setTemplates(rows);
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
        title="Design the card"
        description="The image you send to WhatsApp, and the preview people see when the invitation link is shared. The invitation page itself keeps its own layout — this is the picture of it."
      />

      {/* Re-fetching after a save keeps coverImageKey and themeOverrides in step
          with what the API actually stored, so a reload can't surprise anyone. */}
      <CardEditor
        event={event}
        templates={templates}
        autoSave={finishing}
        onSaved={finishing ? () => router.replace(`/dashboard/events/${eventId}`) : load}
      />
    </div>
  );
}
