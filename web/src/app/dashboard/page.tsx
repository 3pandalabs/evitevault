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
import { formatEventDate } from "@/lib/utils";
import { DeleteEventButton } from "./events/delete-event-button";
import { useMe } from "./me-context";
import { CreateChoice } from "./create-menu";
import { GreetingListCard } from "./greetings/greeting-list-card";
import { PageSpinner, Panel, Segmented, StatusPill } from "./ui";
import { eventPhase } from "./events/event-status";
import { HERO_BG, HUES, INK, KIND_HUE, PRESS, STICKER, STICKER_CHIP, type Hue } from "./palette";
import { AvatarStack, CountdownChip, HeroDecor, RsvpDonut, useEventCardData } from "./studio";
import { MiniCover } from "./mini-cover";
import { heroLine } from "@/lib/studio";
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
      <Hero
        firstName={firstName}
        upcoming={upcoming}
        drafts={drafts}
        past={past}
        events={events}
        greetings={greetings}
        now={now}
        nothingYet={nothingYet}
      />

      {/* Both things a host can make, side by side, always at the top. With
          nothing made yet this IS the page. */}
      <section aria-label="Make something">
        {nothingYet ? (
          <p className="mb-3 text-center text-base font-bold text-zinc-900">What would you like to make?</p>
        ) : null}
        <CreateChoice className={nothingYet ? "mx-auto max-w-3xl" : undefined} />
      </section>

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

// --- hero -------------------------------------------------------------------

/** The host's party board header: a greeting, a line that changes with what's going on, and the numbers. */
function Hero({
  firstName,
  upcoming,
  drafts,
  past,
  events,
  greetings,
  now,
  nothingYet,
}: {
  firstName?: string;
  upcoming: EventSummary[];
  drafts: EventSummary[];
  past: EventSummary[];
  events: EventSummary[];
  greetings: GreetingSummary[];
  now: number;
  nothingYet: boolean;
}) {
  const h = heroLine({ upcoming, drafts, pastCount: past.length, greetingsCount: greetings.length }, now);
  const going = upcoming.reduce((n, e) => n + e.headcount, 0);
  const awaiting = upcoming.reduce((n, e) => n + e.pending, 0);
  const fresh = events.reduce((n, e) => n + e.newResponses, 0);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const chips = nothingYet
    ? []
    : [
        plural(upcoming.length, "upcoming", "upcoming"),
        drafts.length ? plural(drafts.length, "draft", "drafts") : null,
        upcoming.length ? `${going} going` : null,
        awaiting ? `${awaiting} awaiting` : null,
        fresh ? plural(fresh, "new reply", "new replies") : null,
        greetings.length ? plural(greetings.length, "card", "cards") : null,
      ].filter((c): c is string => Boolean(c));
  return (
    <section className={cn("relative overflow-hidden rounded-[2rem] px-5 py-7 sm:px-10 sm:py-10", HERO_BG, INK.border, INK.shadowLg)}>
      <HeroDecor className="pointer-events-none absolute -right-12 -bottom-4 h-28 w-auto opacity-90 sm:right-0 sm:bottom-0 sm:h-56 md:h-64" />
      <div className="relative max-w-xl">
        <p className={cn(STICKER_CHIP, "-rotate-2 bg-amber-300 text-zinc-900")}>Your party studio</p>
        <h1 className="mt-3 text-4xl font-black tracking-tight sm:text-5xl">
          {firstName ? `Hi, ${firstName}!` : "Hello!"}
        </h1>
        <p className="mt-2 text-base font-medium text-white sm:text-lg">{h.line}</p>
        {chips.length ? (
          <ul className="mt-4 flex flex-wrap gap-2 pr-16 sm:pr-0">
            {chips.map((c) => (
              <li key={c} className="rounded-full bg-white/20 px-3 py-1 text-xs font-bold text-white ring-1 ring-white/40">
                {c}
              </li>
            ))}
          </ul>
        ) : null}
        {h.eventId ? (
          <Link
            href={`/dashboard/events/${h.eventId}`}
            className={cn("mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-violet-800", INK.border, INK.shadowSm, PRESS)}
          >
            Open it
            <ArrowRight className="size-4" />
          </Link>
        ) : null}
      </div>
    </section>
  );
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
          <li key={ev.id} className="min-w-0">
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
            className="rounded-full border-2 border-zinc-900 bg-white pl-9"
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

function EventCard({ ev, now, onDeleted }: { ev: EventSummary; now: number; onDeleted: () => void }) {
  const phase = eventPhase(ev, now);
  const { look, coverUrl, names } = useEventCardData(ev);
  return (
    // A mini version of the invitation itself: its own colours and cover art
    // up top, the RSVP donut and who's coming below. Deliberately NOT one big
    // <Link>: edit and delete are buttons, and a button inside an anchor is
    // invalid markup that swallows clicks.
    <article className={cn(STICKER, "flex h-full flex-col overflow-hidden transition-transform duration-200 hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0")}>
      <Link href={`/dashboard/events/${ev.id}`} aria-label={`Open ${ev.title}`} className="block border-b-2 border-zinc-900">
        <MiniCover look={look} coverUrl={coverUrl} title={ev.title} className="h-40">
          <div className="absolute top-3 right-3 left-3 flex flex-wrap items-start justify-between gap-2">
            {phase === "past" ? <StatusPill status="past" /> : <CountdownChip ev={ev} now={now} />}
            <span className="flex flex-wrap justify-end gap-1.5">
              {ev.status !== "published" || phase === "past" ? null : <StatusPill status="published" />}
              {ev.status === "draft" ? <StatusPill status="draft" /> : null}
              {ev.newResponses > 0 ? (
                <span className={cn(STICKER_CHIP, HUES.rose.solid, "rotate-3")}>{ev.newResponses} new!</span>
              ) : null}
              {ev.myRole === "cohost" ? <span className={cn(STICKER_CHIP, HUES.teal.sticker)}>Co-host</span> : null}
            </span>
          </div>
        </MiniCover>
      </Link>

      <div className="flex flex-1 items-center gap-4 p-4">
        {ev.status === "draft" ? (
          <span className={cn("flex size-[76px] shrink-0 -rotate-6 items-center justify-center rounded-2xl border-2 border-dashed border-zinc-900 text-center text-xs font-bold", HUES.amber.sticker)}>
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
          <Button variant="outline" size="sm" className="min-h-11 rounded-full border-2 border-zinc-900 font-semibold" aria-label={`Edit ${ev.title}`}>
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

/** A list heading as a white sticker label with its kind's colour (violet invitations, rose greetings). */
function SectionTitle({ icon: Icon, hue, children }: { icon: LucideIcon; hue: Hue; children: React.ReactNode }) {
  return (
    <h2 className={cn("inline-flex min-h-11 -rotate-1 items-center gap-2.5 rounded-full bg-white py-1 pr-4 pl-1.5 text-lg font-black text-zinc-900", INK.border, INK.shadowSm)}>
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-zinc-900", HUES[hue].tile)}>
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
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-full bg-white px-4 text-sm font-bold text-rose-700", INK.border, INK.shadowSm, PRESS)}
          >
            See all {greetings.length}
            <ArrowRight className="size-4" />
          </Link>
        ) : null}
      </div>
      {greetings.length === 0 ? (
        <p className={cn(STICKER, "mt-4 border-dashed px-4 py-8 text-center text-sm font-medium text-zinc-700")}>
          No cards yet. A thank-you or a season&apos;s greeting is one tap away.
        </p>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {recent.map((g) => (
            <li key={g.id} className="min-w-0">
              <GreetingListCard g={g} onDeleted={() => onDeleted(g.id)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
