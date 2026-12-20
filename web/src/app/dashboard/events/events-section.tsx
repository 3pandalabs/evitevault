"use client";

// The full invitations list: search, phase filter, pagination, and the mini
// invitation card. Used by the dedicated "/dashboard/events" page (the whole
// page) and reused by Home for the "Open" tile styling — EventCard is
// exported separately so Home's condensed preview renders identical cards
// without pulling in the filter/pagination chrome around them.

import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Pencil,
  Printer,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { EventSummary } from "@/lib/api/host";
import { usePaymentsAllowed } from "@/lib/appPayments";
import { useMe } from "../me-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatEventDate, cn } from "@/lib/utils";
import { DeleteEventButton } from "./delete-event-button";
import { eventPhase } from "./event-status";
import { HUES, INK, KIND_HUE, STICKER, STICKER_CHIP } from "../palette";
import { AvatarStack, CountdownChip, RsvpDonut, useEventCardData } from "../studio";
import { MiniCover } from "../mini-cover";
import { Segmented, StatusPill } from "../ui";

export type EventFilter = "upcoming" | "drafts" | "past" | "all";

// Cards per page. The grid is two wide on desktop, so an even number keeps
// the last row full.
export const EVENTS_PER_PAGE = 6;

export function eventCounts(events: EventSummary[], now: number) {
  return {
    upcoming: events.filter((e) => eventPhase(e, now) === "upcoming").length,
    drafts: events.filter((e) => eventPhase(e, now) === "draft").length,
    past: events.filter((e) => eventPhase(e, now) === "past").length,
  };
}

export function EventsSection({
  events,
  counts,
  now,
  onDeleted,
}: {
  events: EventSummary[];
  counts: { upcoming: number; drafts: number; past: number };
  now: number;
  onDeleted: (id: string) => void;
}) {
  const [filter, setFilter] = useState<EventFilter>(counts.upcoming > 0 ? "upcoming" : "all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events
      .filter((ev) => {
        const phase = eventPhase(ev, now);
        if (filter === "upcoming" && phase !== "upcoming") return false;
        if (filter === "drafts" && phase !== "draft") return false;
        if (filter === "past" && phase !== "past") return false;
        return !q || ev.title.toLowerCase().includes(q) || (ev.locationName ?? "").toLowerCase().includes(q);
      })
      .sort((a, b) => {
        // Soonest first for what's coming; most recent first for what's over.
        const d = new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
        return filter === "past" ? -d : d;
      });
  }, [events, filter, query, now]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / EVENTS_PER_PAGE));
  // A delete, a new filter or a new search can drop the current page out of
  // range; clamp rather than render an empty page the user can't leave.
  const current = Math.min(page, pageCount - 1);
  const slice = filtered.slice(current * EVENTS_PER_PAGE, current * EVENTS_PER_PAGE + EVENTS_PER_PAGE);

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-700" />
          <Input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search invitations"
            aria-label="Search invitations"
            className="rounded-full border border-zinc-200 bg-white pl-9"
          />
        </div>
      </div>
      <div className="mt-3">
        <Segmented<EventFilter>
          label="Filter invitations"
          hue={KIND_HUE.invitation}
          value={filter}
          onChange={(f) => {
            setFilter(f);
            setPage(0);
          }}
          options={[
            { value: "upcoming", label: "Upcoming", count: counts.upcoming },
            { value: "drafts", label: "Drafts", count: counts.drafts },
            { value: "past", label: "Past", count: counts.past },
            { value: "all", label: "All", count: events.length },
          ]}
        />
      </div>

      {filtered.length === 0 ? (
        <p className={cn(STICKER, "mt-6 border-dashed px-4 py-8 text-center text-sm font-medium text-zinc-700")}>
          {query ? (
            <>No invitations match &ldquo;{query}&rdquo;.</>
          ) : events.length === 0 ? (
            <>No parties yet. Tap &ldquo;New invitation&rdquo; above to throw your first one.</>
          ) : (
            "Nothing here yet."
          )}
        </p>
      ) : (
        <ul className="mt-5 grid gap-5 md:grid-cols-2">
          {slice.map((ev) => (
            <li key={ev.id} className="min-w-0">
              <EventCard ev={ev} now={now} onDeleted={() => onDeleted(ev.id)} />
            </li>
          ))}
        </ul>
      )}

      {pageCount > 1 ? (
        <div className="mt-5 flex items-center justify-center gap-3 text-sm">
          <Button variant="outline" size="sm" className="min-h-11" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Previous page">
            <ChevronLeft className="size-4" />
            Previous
          </Button>
          <span className="font-semibold text-zinc-800">
            Page {current + 1} of {pageCount}
          </span>
          <Button variant="outline" size="sm" className="min-h-11" disabled={current >= pageCount - 1} onClick={() => setPage(current + 1)} aria-label="Next page">
            Next
            <ChevronRight className="size-4" />
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export function EventCard({ ev, now, onDeleted }: { ev: EventSummary; now: number; onDeleted: () => void }) {
  const phase = eventPhase(ev, now);
  const { look, coverUrl, names } = useEventCardData(ev);
  // Print & mail, visible on the card (owner only; printing on for the
  // account; never in the Android app). Opens the invitation's print panel.
  const me = useMe();
  const paymentsOk = usePaymentsAllowed(me);
  const canPrint = Boolean(me?.features?.printCards) && paymentsOk && ev.myRole !== "cohost" && phase !== "past";
  return (
    // A mini version of the invitation itself: its own colours and cover art
    // up top, the RSVP donut and who's coming below. Deliberately NOT one big
    // <Link>: edit and delete are buttons, and a button inside an anchor is
    // invalid markup that swallows clicks.
    <article className={cn(STICKER, "flex h-full flex-col overflow-hidden transition-transform duration-200 motion-reduce:transition-none motion-reduce:hover:translate-y-0")}>
      <Link href={`/dashboard/events/${ev.id}`} aria-label={`Open ${ev.title}`} className="block border-b border-zinc-200">
        <MiniCover look={look} coverUrl={coverUrl} title={ev.title} className="h-40">
          <div className="absolute top-3 right-3 left-3 flex flex-wrap items-start justify-between gap-2">
            {phase === "past" ? <StatusPill status="past" /> : <CountdownChip ev={ev} now={now} />}
            <span className="flex flex-wrap justify-end gap-1.5">
              {ev.status !== "published" || phase === "past" ? null : <StatusPill status="published" />}
              {ev.status === "draft" ? <StatusPill status="draft" /> : null}
              {ev.newResponses > 0 ? (
                <span className={cn(STICKER_CHIP, HUES.rose.solid)}>{ev.newResponses} new!</span>
              ) : null}
              {ev.myRole === "cohost" ? <span className={cn(STICKER_CHIP, HUES.teal.sticker)}>Co-host</span> : null}
            </span>
          </div>
        </MiniCover>
      </Link>

      <div className="flex flex-1 items-center gap-4 p-4">
        {ev.status === "draft" ? (
          <span className={cn("flex size-[76px] shrink-0 items-center justify-center rounded-2xl border border-dashed border-zinc-300 text-center text-xs font-bold", HUES.amber.sticker)}>
            Not sent yet
          </span>
        ) : (
          <RsvpDonut ev={ev} />
        )}
        <div className="min-w-0 flex-1 space-y-1.5 text-sm text-zinc-700">
          <p className="flex items-center gap-1.5">
            <CalendarDays className={cn("size-4 shrink-0", HUES.violet.icon)} />
            <span className="truncate">{formatEventDate(ev.startsAt, ev.timezone)}</span>
          </p>
          {ev.locationName ? (
            <p className="flex min-w-0 items-center gap-1.5">
              <MapPin className={cn("size-4 shrink-0", HUES.rose.icon)} />
              <span className="truncate">{ev.locationName}</span>
            </p>
          ) : null}
          {ev.status === "draft" ? (
            <p className="text-xs font-medium text-zinc-600">Publish to start inviting guests.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <AvatarStack names={names} />
              <span className="text-xs font-medium text-zinc-600">
                {ev.maybe} maybe · {ev.declined} no · {ev.pending} awaiting
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 border-t-2 border-dashed border-zinc-300 px-4 py-3">
        <Link href={`/dashboard/events/${ev.id}`} className="flex-1">
          <Button size="sm" className={cn("min-h-11 w-full rounded-full font-bold sm:w-auto", INK.border, HUES[KIND_HUE.invitation].solid)}>
            Open
            <ArrowRight className="size-4" />
          </Button>
        </Link>
        <Link href={`/dashboard/events/${ev.id}/edit`}>
          <Button variant="outline" size="sm" className="min-h-11 rounded-full border border-zinc-200 font-semibold" aria-label={`Edit ${ev.title}`}>
            <Pencil className="size-4" />
            <span className="hidden sm:inline">Edit</span>
          </Button>
        </Link>
        {canPrint ? (
          <Link href={`/dashboard/events/${ev.id}?tab=invitation#print`} aria-label={`Print and mail ${ev.title}`}>
            <Button variant="outline" size="sm" className="min-h-11 rounded-full border border-zinc-200 font-semibold">
              <Printer className="size-4" />
              Print
            </Button>
          </Link>
        ) : null}
        {/* Only the owner can delete; a co-host's card has no delete. */}
        {ev.myRole !== "cohost" ? <DeleteEventButton eventId={ev.id} title={ev.title} onDeleted={onDeleted} /> : null}
      </div>
    </article>
  );
}
