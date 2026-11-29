"use client";

import {
  ArrowRight,
  BellDot,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Mail,
  MapPin,
  Pencil,
  Search,
  TriangleAlert,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import {
  listEvents,
  listGreetings,
  type EventSummary,
  type GreetingSummary,
} from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatEventDate, formatRelative } from "@/lib/utils";
import { DeleteEventButton } from "./events/delete-event-button";
import { useMe } from "./me-context";
import { CreateChoice } from "./create-menu";
import { GreetingListCard } from "./greetings/greeting-list-card";
import { PageHeader, PageSpinner, Panel, Segmented, StatusPill } from "./ui";
import { eventPhase, RsvpBar } from "./events/event-status";
import { HUES, KIND_HUE, type Hue } from "./palette";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

// Cards per page. The grid is two wide on desktop, so an even number keeps
// the last row full.
const PER_PAGE = 6;

type Filter = "upcoming" | "drafts" | "past" | "all";

export default function DashboardPage() {
  const router = useRouter();
  const me = useMe();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [greetings, setGreetings] = useState<GreetingSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read once per visit: grouping by "past" is a label, not a live clock.
  const [now] = useState(() => Date.now());

  useEffect(() => {
    // Events gate the page; greetings are best-effort (a 404 from an older API
    // just shows the section empty).
    listEvents()
      .then((e) => setEvents(e.events))
      .catch((err) => {
        // A 401 here means the refresh token is gone too (hostFetch already
        // retried), so there is nothing to do but send them back to sign in.
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError("Couldn't load your dashboard.");
      });

    listGreetings()
      .then((g) => setGreetings(g.greetings))
      .catch(() => setGreetings([]));
  }, [router]);

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!events || !greetings) return <PageSpinner />;

  const upcoming = events.filter((e) => eventPhase(e, now) === "upcoming");
  const drafts = events.filter((e) => eventPhase(e, now) === "draft");
  const past = events.filter((e) => eventPhase(e, now) === "past");
  const firstName = me?.displayName?.split(" ")[0];

  const nothingYet = events.length === 0 && greetings.length === 0;

  return (
    <div className="space-y-8">
      <PageHeader
        title={firstName ? `Hi, ${firstName}` : "Home"}
        description={
          nothingYet ? undefined : <Summary upcoming={upcoming} drafts={drafts} events={events} greetings={greetings} />
        }
      />

      {/* Both things a host can make, side by side, always at the top. With
          nothing made yet this IS the page. */}
      {nothingYet ? (
        <section className="rounded-2xl border border-zinc-200 bg-white px-5 py-8 shadow-sm shadow-zinc-900/[0.03] sm:px-8">
          <h2 className="text-center font-medium text-zinc-900">What would you like to make?</h2>
          <p className="mx-auto mt-1 max-w-md text-center text-sm text-zinc-500">
            Pick a design, add your words, then send it.
          </p>
          <CreateChoice className="mx-auto mt-5 max-w-2xl" />
        </section>
      ) : (
        <CreateChoice />
      )}

      {nothingYet ? null : (
        <>
          <NeedsAttention events={events} now={now} />
          <EventsSection
            events={events}
            counts={{ upcoming: upcoming.length, drafts: drafts.length, past: past.length }}
            now={now}
            onDeleted={(id) => setEvents((cur) => (cur ?? []).filter((e) => e.id !== id))}
          />
          <GreetingsSection
            greetings={greetings}
            onDeleted={(id) => setGreetings((cur) => (cur ?? []).filter((g) => g.id !== id))}
          />
        </>
      )}
    </div>
  );
}

// --- summary ----------------------------------------------------------------

/** The whole at-a-glance in one quiet line (it used to be four stat tiles). */
function Summary({
  upcoming,
  drafts,
  events,
  greetings,
}: {
  upcoming: EventSummary[];
  drafts: EventSummary[];
  events: EventSummary[];
  greetings: GreetingSummary[];
}) {
  const going = upcoming.reduce((n, e) => n + e.headcount, 0);
  const awaiting = upcoming.reduce((n, e) => n + e.pending, 0);
  const fresh = events.reduce((n, e) => n + e.newResponses, 0);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [
    plural(upcoming.length, "upcoming invitation", "upcoming invitations"),
    drafts.length ? plural(drafts.length, "draft", "drafts") : null,
    upcoming.length ? `${going} going` : null,
    awaiting ? `${awaiting} awaiting reply` : null,
    fresh ? plural(fresh, "new reply", "new replies") : null,
    greetings.length ? plural(greetings.length, "greeting card", "greeting cards") : null,
  ].filter(Boolean);
  return <>{parts.join(" · ")}</>;
}

// --- needs attention ---------------------------------------------------------

function NeedsAttention({ events, now }: { events: EventSummary[]; now: number }) {
  const items: { ev: EventSummary; icon: typeof BellDot; text: string; tone: "warn" | "info" }[] = [];
  for (const ev of events) {
    const phase = eventPhase(ev, now);
    if (phase === "draft" && new Date(ev.startsAt).getTime() > now) {
      items.push({ ev, icon: TriangleAlert, tone: "warn", text: "Still a draft: the link doesn't work for guests until you publish." });
    } else if (ev.newResponses > 0) {
      items.push({ ev, icon: BellDot, tone: "info", text: `${ev.newResponses} new ${ev.newResponses === 1 ? "reply" : "replies"} to read.` });
    } else if (phase === "upcoming" && ev.invited === 0) {
      items.push({ ev, icon: Users, tone: "warn", text: "Live, but nobody is on the guest list yet." });
    }
  }
  if (items.length === 0) return null;

  return (
    <Panel title="Needs your attention" icon={BellDot} hue="amber">
      <ul className="divide-y divide-zinc-100">
        {items.slice(0, 5).map(({ ev, icon: Icon, text, tone }) => (
          <li key={ev.id}>
            <Link
              href={`/dashboard/events/${ev.id}`}
              className="-mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-zinc-50"
            >
              <Icon className={cn("size-4 shrink-0", tone === "warn" ? HUES.amber.icon : HUES.emerald.icon)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-zinc-900">{ev.title}</span>
                <span className="block text-sm text-zinc-500">{text}</span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-zinc-400" />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// --- events -----------------------------------------------------------------

function EventsSection({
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
  const [filter, setFilter] = useState<Filter>(counts.upcoming > 0 ? "upcoming" : "all");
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

  const pageCount = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  // A delete, a new filter or a new search can drop the current page out of
  // range; clamp rather than render an empty page the user can't leave.
  const current = Math.min(page, pageCount - 1);
  const slice = filtered.slice(current * PER_PAGE, current * PER_PAGE + PER_PAGE);

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle icon={CalendarDays} hue={KIND_HUE.invitation}>
          Your invitations
        </SectionTitle>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <Input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search invitations"
            aria-label="Search invitations"
            className="rounded-full border-zinc-200 bg-white pl-9"
          />
        </div>
      </div>
      <div className="mt-3">
        <Segmented<Filter>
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
        <p className="mt-6 rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-8 text-center text-sm text-zinc-500">
          {query ? (
            <>No invitations match &ldquo;{query}&rdquo;.</>
          ) : events.length === 0 ? (
            <>No invitations yet. Use &ldquo;New invitation&rdquo; above.</>
          ) : (
            "Nothing here yet."
          )}
        </p>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {slice.map((ev) => (
            <li key={ev.id}>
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
          <span className="text-zinc-500">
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

function EventCard({ ev, now, onDeleted }: { ev: EventSummary; now: number; onDeleted: () => void }) {
  const phase = eventPhase(ev, now);
  return (
    // Deliberately NOT one big <Link>: edit and delete are buttons, and a
    // button inside an anchor is invalid markup that swallows clicks.
    <article className="flex h-full flex-col rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm shadow-zinc-900/[0.03] transition-colors hover:border-violet-300">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={phase === "past" ? "past" : ev.status} />
            {ev.newResponses > 0 ? (
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", HUES.rose.pill)}>
                {ev.newResponses} new
              </span>
            ) : null}
            {ev.myRole === "cohost" ? (
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", HUES.teal.pill)}>Co-host</span>
            ) : null}
          </div>
          <Link
            href={`/dashboard/events/${ev.id}`}
            className="mt-2 block truncate text-base font-semibold text-zinc-900 hover:underline"
          >
            {ev.title}
          </Link>
        </div>
      </div>

      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-500">
        <span className="flex items-center gap-1.5">
          <CalendarDays className={cn("size-3.5", HUES.violet.icon)} />
          {formatEventDate(ev.startsAt, ev.timezone)} · {formatRelative(ev.startsAt)}
        </span>
        {ev.locationName ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <MapPin className={cn("size-3.5 shrink-0", HUES.rose.icon)} />
            <span className="truncate">{ev.locationName}</span>
          </span>
        ) : null}
      </p>

      <div className="mt-4 flex-1">
        {ev.status === "draft" ? (
          <p className="text-sm text-zinc-500">Draft. Publish to start inviting guests.</p>
        ) : (
          <RsvpBar ev={ev} />
        )}
      </div>

      <div className="mt-4 flex items-center gap-2 border-t border-zinc-100 pt-4">
        <Link href={`/dashboard/events/${ev.id}`} className="flex-1">
          <Button size="sm" className={cn("min-h-11 w-full rounded-full sm:w-auto", HUES[KIND_HUE.invitation].solid)}>
            Open
            <ArrowRight className="size-4" />
          </Button>
        </Link>
        <Link href={`/dashboard/events/${ev.id}/edit`}>
          <Button variant="outline" size="sm" className="min-h-11 rounded-full" aria-label={`Edit ${ev.title}`}>
            <Pencil className="size-4" />
            <span className="hidden sm:inline">Edit</span>
          </Button>
        </Link>
        {/* Only the owner can delete; a co-host's card has no delete. */}
        {ev.myRole !== "cohost" ? <DeleteEventButton eventId={ev.id} title={ev.title} onDeleted={onDeleted} /> : null}
      </div>
    </article>
  );
}

// --- section title ------------------------------------------------------------

/** A list heading with its kind's colour tile (violet invitations, rose greetings). */
function SectionTitle({ icon: Icon, hue, children }: { icon: LucideIcon; hue: Hue; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2.5 text-lg font-semibold text-zinc-900">
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", HUES[hue].tile)}>
        <Icon className="size-4" aria-hidden />
      </span>
      {children}
    </h2>
  );
}

// --- greetings --------------------------------------------------------------

const GREETINGS_ON_HOME = 4;

function GreetingsSection({ greetings, onDeleted }: { greetings: GreetingSummary[]; onDeleted: (id: string) => void }) {
  // Most recently edited first: the card you were just working on.
  const recent = [...greetings]
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, GREETINGS_ON_HOME);
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle icon={Mail} hue={KIND_HUE.greeting}>
          Your greetings
        </SectionTitle>
        {greetings.length > GREETINGS_ON_HOME ? (
          <Link
            href="/dashboard/greetings"
            className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-rose-700 hover:text-rose-800"
          >
            See all {greetings.length}
            <ArrowRight className="size-4" />
          </Link>
        ) : null}
      </div>
      {greetings.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-zinc-300 bg-white px-4 py-8 text-center text-sm text-zinc-500">
          No greeting cards yet. Use &ldquo;New greeting card&rdquo; above.
        </p>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {recent.map((g) => (
            <li key={g.id}>
              <GreetingListCard g={g} onDeleted={() => onDeleted(g.id)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
