"use client";

import { ArrowRight, BellDot, CalendarDays, ChevronDown, Mail, Pencil, Send, TriangleAlert, Users, Video, Volume2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ApiError } from "@/lib/api/browser";
import {
  listEvents,
  listGreetings,
  listPandaVideos,
  type EventSummary,
  type GreetingSummary,
  type PandaVideoSummary,
} from "@/lib/api/host";
import { CATEGORY_LABELS } from "@/lib/templateCategories";
import { useMe } from "./me-context";
import { CreateChoice } from "./create-menu";
import { EventCard } from "./events/events-section";
import { GreetingListCard } from "./greetings/greeting-list-card";
import { PageSpinner, Panel } from "./ui";
import { eventPhase } from "./events/event-status";
import { HERO_BG, HUES, INK, KIND_HUE, PRESS, STICKER, STICKER_CHIP, type Hue } from "./palette";
import { HeroDecor } from "./studio";
import { heroLine } from "@/lib/studio";
import { eventTabHref } from "@/lib/eventTabs";
import { stepHref } from "@/lib/newFlow";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

export default function DashboardPage() {
  const router = useRouter();
  const me = useMe();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [greetings, setGreetings] = useState<GreetingSummary[] | null>(null);
  const [pandaVideos, setPandaVideos] = useState<PandaVideoSummary[] | null>(null);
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

    // Best-effort like greetings: an older API without the route just shows
    // no panda section.
    listPandaVideos()
      .then((v) => setPandaVideos(v.videos))
      .catch(() => setPandaVideos([]));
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
          <InvitationsSection
            events={events}
            now={now}
            onDeleted={(id) => setEvents((cur) => (cur ?? []).filter((e) => e.id !== id))}
          />
          <GreetingsSection
            greetings={greetings}
            onDeleted={(id) => setGreetings((cur) => (cur ?? []).filter((g) => g.id !== id))}
          />
          {pandaVideos?.length ? <PandaVideosSection videos={pandaVideos} /> : null}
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
          No parties yet. Tap &ldquo;New invitation&rdquo; above to throw your first one.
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

// --- collapsible section ------------------------------------------------------

// Subscribers for same-tab writes: localStorage's own "storage" event only
// fires in *other* tabs, so a toggle notifies these by hand.
const storedFlagSubs = new Set<() => void>();

/**
 * A boolean kept in localStorage, read through useSyncExternalStore so the
 * server renders `fallback` and the client swaps to the saved value with no
 * hydration mismatch (and no setState-in-effect). Writing updates every live
 * instance in this tab and, via the native event, other tabs.
 */
function useStoredFlag(key: string, fallback: boolean): [boolean, (v: boolean) => void] {
  const raw = useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      storedFlagSubs.add(cb);
      return () => {
        window.removeEventListener("storage", cb);
        storedFlagSubs.delete(cb);
      };
    },
    () => window.localStorage.getItem(key),
    () => null,
  );
  const value = raw === "0" || raw === "1" ? raw === "1" : fallback;
  const set = (v: boolean) => {
    try {
      window.localStorage.setItem(key, v ? "1" : "0");
    } catch {
      // private mode / storage full — fall through and still notify.
    }
    storedFlagSubs.forEach((cb) => cb());
  };
  return [value, set];
}

/**
 * A home list section whose heading (the kind's coloured sticker label) is a
 * toggle: tap to fold the cards away, leaving just the title, a count and a
 * chevron. The open/closed choice is remembered per section in localStorage,
 * read after mount so SSR and the first client render agree. The "See all" /
 * action link sits beside it and only shows while open.
 */
function CollapsibleSection({
  icon: Icon,
  hue,
  title,
  count,
  action,
  storageKey,
  defaultOpen,
  children,
}: {
  icon: LucideIcon;
  hue: Hue;
  title: string;
  count?: number;
  action?: React.ReactNode;
  storageKey: string;
  defaultOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setStored] = useStoredFlag(storageKey, defaultOpen);
  function toggle() {
    setStored(!open);
  }
  const panelId = `sec-${storageKey.replace(/[^a-z0-9]/gi, "-")}`;
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={panelId}
          className={cn(
            "inline-flex min-h-11 items-center gap-2.5 rounded-full bg-white py-1 pr-3 pl-1.5 text-lg font-bold text-zinc-900",
            INK.border,
            INK.shadowSm,
            PRESS,
          )}
        >
          <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full border border-zinc-200", HUES[hue].tile)}>
            <Icon className="size-4" aria-hidden />
          </span>
          {title}
          {count ? (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-bold text-zinc-600">{count}</span>
          ) : null}
          <ChevronDown className={cn("size-4 text-zinc-500 transition-transform", !open && "-rotate-90")} aria-hidden />
        </button>
        {open ? action : null}
      </div>
      {open ? <div id={panelId}>{children}</div> : null}
    </section>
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
    <CollapsibleSection
      icon={Mail}
      hue={KIND_HUE.greeting}
      title="Your greetings"
      count={greetings.length}
      storageKey="dash.greetings"
      defaultOpen={greetings.length === 0}
      action={
        greetings.length > GREETINGS_ON_HOME ? (
          <Link
            href="/dashboard/greetings"
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-full bg-white px-4 text-sm font-bold text-rose-700", INK.border, INK.shadowSm, PRESS)}
          >
            See all {greetings.length}
            <ArrowRight className="size-4" />
          </Link>
        ) : null
      }
    >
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
    </CollapsibleSection>
  );
}

// --- panda videos -----------------------------------------------------------

const PANDA_VIDEOS_ON_HOME = 4;

/** The host's saved panda video exports — rendered only when there are any. */
function PandaVideosSection({ videos }: { videos: PandaVideoSummary[] }) {
  const recent = videos.slice(0, PANDA_VIDEOS_ON_HOME);
  return (
    <CollapsibleSection
      icon={Video}
      hue="amber"
      title="Your video greetings"
      count={videos.length}
      storageKey="dash.videos"
      defaultOpen={false}
      action={
        <Link
          href="/dashboard/panda-video"
          className={cn("inline-flex min-h-11 items-center gap-1 rounded-full bg-white px-4 text-sm font-bold text-amber-700", INK.border, INK.shadowSm, PRESS)}
        >
          {videos.length > PANDA_VIDEOS_ON_HOME ? `See all ${videos.length}` : "Make another"}
          <ArrowRight className="size-4" />
        </Link>
      }
    >
      <ul className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
        {recent.map((v) => {
          const sent = !!v.sentRecipients?.length;
          return (
            <li key={v.id} className="min-w-0">
              <div className={cn("overflow-hidden rounded-2xl bg-white", INK.border, INK.shadowSm)}>
                <a href={`/p/${v.id}`} target="_blank" rel="noreferrer" className={cn("block", PRESS)}>
                  <div className="relative">
                    <video src={v.videoUrl} muted playsInline preload="metadata" className="aspect-[9/16] w-full bg-zinc-100 object-cover" />
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                      <Volume2 className="size-3" /> Sound on
                    </span>
                  </div>
                  <div className="px-3 pt-2">
                    <p className="truncate text-sm font-semibold text-zinc-900">
                      {v.cardText || CATEGORY_LABELS[v.category] || v.category}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {new Date(v.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      {sent ? ` · sent to ${v.sentRecipients!.length}` : ""}
                    </p>
                  </div>
                </a>
                {/* Already sent → Resend (pick new recipients); a draft → Edit
                    (change it and re-make). Both reopen it in the maker. */}
                <Link
                  href={`/dashboard/panda-video?video=${v.id}&mode=${sent ? "resend" : "edit"}`}
                  className="mt-2 flex min-h-9 items-center justify-center gap-1.5 border-t border-zinc-100 text-xs font-bold text-amber-700 hover:bg-amber-50"
                >
                  {sent ? <Send className="size-3.5" /> : <Pencil className="size-3.5" />}
                  {sent ? "Resend" : "Edit"}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </CollapsibleSection>
  );
}
