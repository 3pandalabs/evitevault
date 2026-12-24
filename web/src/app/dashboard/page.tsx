"use client";

import { ArrowRight, BellDot, CalendarDays, Plus, TriangleAlert, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { listEvents, listGreetings, type EventSummary, type GreetingSummary } from "@/lib/api/host";
import { useMe } from "./me-context";
import { CardsRow } from "./cards-options";
import { CollapsibleSection } from "./collapsible-section";
import { NudgeBanner } from "./nudge-banner";
import { EventCard } from "./events/events-section";
import { PageSpinner, Panel } from "./ui";
import { eventPhase } from "./events/event-status";
import { HERO_BG, HUES, INK, KIND_HUE, PRESS, STICKER, STICKER_CHIP } from "./palette";
import { HeroDecor } from "./studio";
import { heroLine } from "@/lib/studio";
import { eventTabHref } from "@/lib/eventTabs";
import { stepHref } from "@/lib/newFlow";
import { cn } from "@/lib/utils";

export default function DashboardPage() {
  const router = useRouter();
  const me = useMe();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [greetings, setGreetings] = useState<GreetingSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read once per visit: grouping by "past" is a label, not a live clock.
  const [now] = useState(() => Date.now());

  useEffect(() => {
    // Events gate the page; greetings only feed the hero line and its chips
    // (their list lives on Cards & greetings), so a 404 from an older API
    // just counts none.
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

  // Simple flow R5 (2026-12-20): hero with the one primary "New invite"
  // button, needs-attention, your invitations, then a compact Cards &
  // greetings row. Greeting and video lists live on /dashboard/cards.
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
      {/* Re-engagement nudge (in-app only); the API decides when. */}
      <NudgeBanner />
      <NeedsAttention events={events} now={now} />
      <InvitationsSection
        events={events}
        now={now}
        onDeleted={(id) => setEvents((cur) => (cur ?? []).filter((e) => e.id !== id))}
      />
      <CardsRow />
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
        <p className={cn(STICKER_CHIP, "bg-white/15 text-white")}>Your party studio</p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">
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
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {/* The one primary action on Home (simple flow R5). */}
          <Link
            href="/new/details"
            className={cn("inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-6 text-base font-bold text-violet-800", INK.border, INK.shadowSm, PRESS)}
          >
            <Plus className="size-5" aria-hidden />
            New invite
          </Link>
          {h.eventId ? (
            <Link
              href={`/dashboard/events/${h.eventId}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold text-white ring-1 ring-white/60 hover:bg-white/15"
            >
              Open it
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}

// --- needs attention ---------------------------------------------------------

function NeedsAttention({ events, now }: { events: EventSummary[]; now: number }) {
  // Each item opens where its fix is (simple flow R4): a draft goes to the
  // Send step, replies and an empty list to the Replies tab.
  const items: { ev: EventSummary; icon: typeof BellDot; text: string; tone: "warn" | "info"; href: string }[] = [];
  for (const ev of events) {
    const phase = eventPhase(ev, now);
    if (phase === "draft" && new Date(ev.startsAt).getTime() > now) {
      items.push({ ev, icon: TriangleAlert, tone: "warn", href: stepHref("send", ev.id), text: "Not sent yet: the link works for guests once you send it." });
    } else if (ev.newResponses > 0) {
      items.push({ ev, icon: BellDot, tone: "info", href: eventTabHref(ev.id, "replies"), text: `${ev.newResponses} new ${ev.newResponses === 1 ? "reply" : "replies"} to read.` });
    } else if (phase === "upcoming" && ev.invited === 0) {
      items.push({ ev, icon: Users, tone: "warn", href: eventTabHref(ev.id, "replies"), text: "Live, but nobody is on the guest list yet." });
    }
  }
  if (items.length === 0) return null;

  return (
    <Panel title="Needs your attention" icon={BellDot} hue="amber">
      <ul className="divide-y divide-zinc-100">
        {items.slice(0, 5).map(({ ev, icon: Icon, text, tone, href }) => (
          <li key={ev.id} className="min-w-0">
            <Link
              href={href}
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

// --- invitations -------------------------------------------------------------

const EVENTS_ON_HOME = 4;

/** A condensed preview on Home — the full search/filter/paginated list lives
 *  at /dashboard/events, same split as GreetingsSection below. */
function InvitationsSection({
  events,
  now,
  onDeleted,
}: {
  events: EventSummary[];
  now: number;
  onDeleted: (id: string) => void;
}) {
  // Upcoming soonest first, then drafts, then past most-recently-over first —
  // what the hero line and NeedsAttention already treat as "what matters now".
  const rank = (ev: EventSummary) => {
    const phase = eventPhase(ev, now);
    return phase === "upcoming" ? 0 : phase === "draft" ? 1 : 2;
  };
  const recent = [...events]
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      const d = new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
      return ra === 2 ? -d : d;
    })
    .slice(0, EVENTS_ON_HOME);

  return (
    <CollapsibleSection
      icon={CalendarDays}
      hue={KIND_HUE.invitation}
      title="Your invitations"
      count={events.length}
      storageKey="dash.invitations"
      defaultOpen
      action={
        events.length > EVENTS_ON_HOME ? (
          <Link
            href="/dashboard/events"
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-full bg-white px-4 text-sm font-bold text-violet-700", INK.border, INK.shadowSm, PRESS)}
          >
            See all {events.length}
            <ArrowRight className="size-4" />
          </Link>
        ) : null
      }
    >
      {events.length === 0 ? (
        <p className={cn(STICKER, "mt-4 border-dashed px-4 py-8 text-center text-sm font-medium text-zinc-700")}>
          No parties yet. Tap &ldquo;New invite&rdquo; above to throw your first one.
        </p>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {recent.map((ev) => (
            <li key={ev.id} className="min-w-0">
              <EventCard ev={ev} now={now} onDeleted={() => onDeleted(ev.id)} />
            </li>
          ))}
        </ul>
      )}
    </CollapsibleSection>
  );
}

