"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { listEvents, type EventSummary } from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { PageHeader, PageSpinner } from "../ui";
import { EventsSection, eventCounts } from "./events-section";
import { HUES, INK, KIND_HUE, PRESS } from "../palette";
import { cn } from "@/lib/utils";

/** Every invitation. Home shows the latest few next to the greetings. */
export default function EventsPage() {
  const router = useRouter();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read once per visit: grouping by "past" is a label, not a live clock.
  const [now] = useState(() => Date.now());

  useEffect(() => {
    listEvents()
      .then((e) => setEvents(e.events))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError("Couldn't load your invitations.");
      });
  }, [router]);

  const newButton = (
    <Link href="/dashboard/events/new">
      <Button className={cn("min-h-11 rounded-full font-bold", INK.border, INK.shadowSm, PRESS, HUES[KIND_HUE.invitation].solid)}>
        <Plus className="size-4" />
        New invitation
      </Button>
    </Link>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Invitations"
        title="Your invitations"
        description="A date, a place, an RSVP. Design the card, publish it, and watch the replies come in."
        actions={newButton}
      />

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {!events && !error ? <PageSpinner /> : null}

      {events ? (
        <EventsSection
          events={events}
          counts={eventCounts(events, now)}
          now={now}
          onDeleted={(id) => setEvents((cur) => (cur ?? []).filter((e) => e.id !== id))}
        />
      ) : null}
    </div>
  );
}
