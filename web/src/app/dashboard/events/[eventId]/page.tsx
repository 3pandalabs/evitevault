"use client";

import {
  CalendarDays,
  Copy,
  Download,
  Eye,
  ImagePlus,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Palette,
  Pencil,
  Search,
  Send,
  Sparkles,
  TriangleAlert,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  downloadGuestCsv,
  getAnalytics,
  getEvent,
  listGuests,
  markResponsesSeen,
  presignDownload,
  previewLink,
  sendInvitations,
  uploadCoverImage,
  type Analytics,
  type EventSummary,
  type FailedGuest,
  type GuestRow,
} from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  cn,
  formatEventDate,
  formatEventTime,
  formatRelative,
  formatTimestamp,
  formatTimeZoneLabel,
} from "@/lib/utils";
import { DeleteEventButton } from "../delete-event-button";
import { eventPhase } from "../event-status";
import { useMe } from "../../me-context";
import { BackLink, EmptyState, PageSpinner, Panel, RsvpChip, Segmented, StatusPill } from "../../ui";
import { ExtraPanel } from "../../extra-panel";
import { HUES, INK, RSVP_HUE, STICKER, STICKER_CHIP, TAB_HUE } from "../../palette";
import { CountdownChip, fallbackLook, resolveLook, StatBubbles, templatesById, type Look } from "../../studio";
import { MiniCover } from "../../mini-cover";
import type { ThemeOverrides } from "@/lib/api/host";
import type { LucideIcon } from "lucide-react";
import { PhotoAlbumCard } from "./photo-album";
import { EventQrCode } from "./qr-code";
import { ShareButtons, GuestShareButtons, buildInviteMessage, whatsappNumber, whatsappUrl } from "./share";
import { VideoInviteCard } from "./video-invite";
import { PrintOrderCard } from "./print-order";
import { CashGiftsCard } from "./cash-gifts";
import { AlbumManager } from "./album-manager";
import { CohostsPanel } from "./cohosts-panel";
import { DatePollEditor } from "./date-poll-editor";
import { ExtrasSettings, type ExtrasBlock } from "./extras-settings";
import { GuestAddress } from "./guest-address";
import { MailingAddressToggle } from "./mailing-address-toggle";
import { freeOnlyAccount } from "@/lib/appPayments";
import { PotluckEditor } from "./potluck-editor";
import { answersSummary, QuestionsEditor } from "./questions-editor";
import { WaitlistPanel } from "./waitlist-panel";
import { resolveEventTab, type EventTab } from "@/lib/eventTabs";
import {
  buildNudgeMessage,
  filterReplies,
  nudgeTargets,
  replyCounts,
  sortForReplies,
  type ReplyFilter,
} from "@/lib/eventReplies";
import { stepHref } from "@/lib/newFlow";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

// The event hub, three tabs (simple flow R4, 2026-12-20):
// - Replies (default): big counts, one guest list with chips + search, nudge
//   non-repliers on WhatsApp, "Share again" and "Add guests" (both go to the
//   /new steps), "Email N guests" for anyone not yet emailed.
// - Invite: the card (Edit card, Upload my own), the details, share options,
//   Video invite and Printed cards.
// - Extras: ONE list of optional rows (ExtraPanel, each with its On/Off state
//   and one line), then Delete event (owner only).
// Every tab's panels stay MOUNTED and are only hidden, so a half-typed form
// survives switching tabs and every feature card keeps fetching/polling.
// Old ?tab= values (overview, guests, invitation, settings, and the
// eight-tab names) map in lib/eventTabs.ts.
//
// Saving guests never emails them (the R3 queued model): new guests get the
// invite when the host presses Send / "Email N guests".
type Tab = EventTab;

export default function EventDetailPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const me = useMe();
  const [tab, setTabState] = useState<Tab>(() => resolveEventTab(searchParams));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rsvpFilter, setRsvpFilter] = useState<ReplyFilter>("all");
  const [query, setQuery] = useState("");
  const [showNudge, setShowNudge] = useState(false);
  // Read once per visit: "has the day ended" is a label, not a live clock.
  const [now] = useState(() => Date.now());

  const [event, setEvent] = useState<EventSummary | null>(null);
  const [guests, setGuests] = useState<GuestRow[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  // Held with the key it was minted for, so a stale URL is never shown against
  // a newly replaced cover — see the derived `coverUrl` below.
  const [cover, setCover] = useState<{ key: string; url: string } | null>(null);
  // The saved card picture for the Invite tab's preview, keyed the same way.
  const [card, setCard] = useState<{ key: string; url: string } | null>(null);
  const [addResult, setAddResult] = useState<string | null>(null);
  const [failedGuests, setFailedGuests] = useState<FailedGuest[]>([]);
  const [retrying, setRetrying] = useState(false);
  const [inviting, setInviting] = useState(false);

  // Guests who can be emailed and haven't been. `invitedAt` is written from the
  // send result, so this is "mail has not reached them". Guests added from the
  // Guests step (or before the event went live) wait here until the host
  // presses "Email N guests".
  const uninvited = guests.filter((g) => g.email && !g.invitedAt);
  const [previewing, setPreviewing] = useState(false);
  const coverRef = useRef<HTMLInputElement>(null);
  const seenClearedRef = useRef(false);
  // Captured on first load and held for the session: the server value is
  // cleared moments later, but the highlights should persist while the host is
  // still reading the page. State rather than a ref because it IS render data.
  const [seenBaseline, setSeenBaseline] = useState<string | null | undefined>(undefined);
  // The event's own look (template + overrides) for the themed header strip.
  const [look, setLook] = useState<Look>(() => fallbackLook(eventId));

  const load = useCallback(async (): Promise<void> => {
    try {
      // Three independent reads — run them together rather than waterfalling,
      // the detail view is useless until all three land anyway.
      const fetchAll = () => Promise.all([getEvent(eventId), listGuests(eventId), getAnalytics(eventId)]);
      // One quiet retry: coming back from Stripe (or waking a sleeping tab)
      // can race the session refresh, and the second try then succeeds.
      const [ev, gs, an] = await fetchAll().catch(async () => {
        await new Promise((r) => setTimeout(r, 1200));
        return fetchAll();
      });
      // Functional form so this only takes effect on the first load and
      // doesn't need to be a dependency of the callback.
      setSeenBaseline((prev) => (prev === undefined ? ev.responsesSeenAt ?? null : prev));
      setEvent(ev as unknown as EventSummary);
      void templatesById().then((t) => {
        const tid = ev.templateId as string | null | undefined;
        setLook(resolveLook(eventId, tid ? t.get(tid) : undefined, ev.themeOverrides as ThemeOverrides | null));
      });
      setGuests(gs.guests);
      setAnalytics(an);

      // Clear the marker only AFTER rendering what was new, and only on the
      // first load — a refresh triggered by adding guests or publishing
      // shouldn't wipe responses the host hasn't actually read yet.
      if (!seenClearedRef.current && (ev.newResponses ?? 0) > 0) {
        seenClearedRef.current = true;
        markResponsesSeen(eventId).catch(() => {
          // Best effort. Failing to clear means they see the badge again,
          // which is a far better outcome than losing the event data because
          // a bookkeeping call failed.
        });
      }
    } catch {
      setLoadError("Couldn't load this event.");
    }
  }, [eventId]);

  useEffect(() => {
    // react-hooks/set-state-in-effect can't see that load() awaits before its
    // first setState — the rule targets synchronous cascading renders, and
    // there are none here. Fetching on mount is what an effect is for.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // The bucket is private, so the stored key has to be exchanged for a
  // short-lived read URL before it can go in an <img>. Keyed on coverImageKey
  // rather than the event, so replacing the image re-presigns and a plain
  // refresh doesn't. `cancelled` guards the case where the host replaces the
  // cover twice quickly and the first presign resolves last.
  const coverKey = event?.coverImageKey ?? null;
  useEffect(() => {
    if (!coverKey) return;
    let cancelled = false;
    presignDownload(coverKey)
      .then(({ url }) => {
        if (!cancelled) setCover({ key: coverKey, url });
      })
      .catch(() => {
        // Non-fatal: the caption below still says a cover is set, and the
        // guest-facing invitation renders it regardless of this preview.
      });
    return () => {
      cancelled = true;
    };
  }, [coverKey]);

  // Derived rather than cleared in the effect: a URL minted for the previous
  // key must not be rendered against the new one while its presign is in
  // flight, and clearing state synchronously inside an effect is what
  // react-hooks/set-state-in-effect exists to prevent.
  const coverUrl = cover && cover.key === coverKey ? cover.url : null;

  const cardKey = (event as (EventSummary & { cardImageKey?: string | null }) | null)?.cardImageKey ?? null;
  useEffect(() => {
    if (!cardKey) return;
    let cancelled = false;
    presignDownload(cardKey)
      .then(({ url }) => {
        if (!cancelled) setCard({ key: cardKey, url });
      })
      .catch(() => {
        // Non-fatal: the Invite tab says a card is saved without the picture.
      });
    return () => {
      cancelled = true;
    };
  }, [cardKey]);
  const cardUrl = card && card.key === cardKey ? card.url : null;

  async function onPreview() {
    setPreviewing(true);
    setError(null);
    try {
      const { url } = await previewLink(eventId);
      // Opened after the await; falling back to same-tab navigation matters
      // more than the new tab does — a blocked preview looks like a broken button.
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) window.location.href = url;
    } catch {
      setError("Couldn't open a preview just now.");
    } finally {
      setPreviewing(false);
    }
  }

  // "Email N guests": the explicit send (send-invitations queues and sends;
  // the hourly job finishes what the day's allowance couldn't). Named guests,
  // so `includeResponded: true`: someone who replied through a forwarded link
  // still never got their own invitation.
  async function onSendInvitations() {
    const ids = uninvited.map((g) => g.id);
    if (ids.length === 0) return;
    setInviting(true);
    setError(null);
    setFailedGuests([]);
    try {
      const res = await sendInvitations(eventId, true, ids);
      if (!res.emailConfigured) {
        setAddResult("Email isn't set up yet, so nothing was sent. Share the link on WhatsApp instead.");
      } else {
        const failed =
          res.failed > 0
            ? res.quotaExhausted
              ? ` ${res.failed} will go out later today.`
              : ` ${res.failed} didn't go out.`
            : "";
        const test = res.testNotSent ? ` Test mode: ${res.testNotSent} not sent.` : "";
        setAddResult(`Emailed ${res.delivered} guest${res.delivered === 1 ? "" : "s"}.${failed}${test}`);
        setFailedGuests(res.quotaExhausted ? [] : (res.failedGuests ?? []));
      }
      await load();
    } catch {
      setError("Couldn't send those invitations.");
    } finally {
      setInviting(false);
    }
  }

  // Named guests whose mail failed; `includeResponded: true` so someone who
  // replied in the meantime isn't silently dropped from the retry.
  async function onRetryFailed() {
    const ids = failedGuests.map((g) => g.id);
    if (ids.length === 0) return;
    setRetrying(true);
    setError(null);
    try {
      const res = await sendInvitations(eventId, true, ids);
      const stillFailed = res.failedGuests ?? [];
      setFailedGuests(stillFailed);
      setAddResult(
        stillFailed.length === 0
          ? `Sent the remaining ${res.delivered}.`
          : `Sent ${res.delivered}. ${stillFailed.length} still didn't go out.`,
      );
      await load();
    } catch {
      setError("Couldn't send those invitations.");
    } finally {
      setRetrying(false);
    }
  }

  // Keeps the other query params (Stripe's ?video=paid is read by the video
  // card while it polls) and doesn't add a history entry per tab click.
  function setTab(next: Tab) {
    setTabState(next);
    const params = new URLSearchParams(window.location.search);
    if (next === "replies") params.delete("tab");
    else params.set("tab", next);
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  }

  if (loadError) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title={loadError}
        action={
          <Link href="/dashboard">
            <Button variant="outline" className="rounded-full">
              Back to your events
            </Button>
          </Link>
        }
      />
    );
  }
  if (!event || !analytics) return <PageSpinner />;

  const invitationUrl = `${SITE_URL}/e/${event.slug}`;
  const published = event.status === "published";
  const phase = eventPhase(event, now);
  const whenLabel = `${formatEventDate(event.startsAt, event.timezone)} at ${formatEventTime(event.startsAt, event.timezone)} ${formatTimeZoneLabel(event.startsAt, event.timezone)}`;
  // Display hints only: the API decides VIDEO_INVITES / CASH_GIFTS
  // (/auth/me features), and each card also renders nothing on the API's 404.
  // A co-host manages the event but not its paid features, its co-hosts or
  // its deletion; the API enforces it, this just doesn't offer them.
  const isOwner = event.myRole !== "cohost";
  const giftsOn = me?.features?.cashGifts === true && isOwner;
  // India free-only market (/auth/me features.market): hide the US-only money
  // and mail surfaces. The guest page follows the OWNER's market on the API.
  const freeOnly = freeOnlyAccount(me);
  const questions = event.rsvpQuestions ?? [];
  const hasCard = Boolean(cardKey);
  const hasOwnCard = Boolean(((event as EventSummary & { themeOverrides?: { ownCard?: unknown } | null }).themeOverrides?.ownCard));
  // An animated background (and no uploaded own card): shares go out as the MP4.
  const hasAnimatedCard =
    !hasOwnCard &&
    Boolean((event as EventSummary & { themeOverrides?: { animatedBg?: unknown } | null }).themeOverrides?.animatedBg);

  // Compared against the baseline captured on first load, not the live server
  // value — that gets cleared moments after the page renders.
  const isNewResponse = (g: GuestRow) =>
    Boolean(g.respondedAt) &&
    (!seenBaseline || new Date(g.respondedAt!) > new Date(seenBaseline));
  const newResponses = guests.filter(isNewResponse).length;

  async function copy(text: string, label: string) {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  }

  const sendHref = stepHref("send", eventId);
  const guestsHref = stepHref("guests", eventId);

  const publishButtons = (
    <div className="flex flex-wrap gap-2">
      {/* The preview link is minted per click, scoped to this event and dead
          in two hours. */}
      <Button variant="outline" className="min-h-11 rounded-full" disabled={previewing} onClick={onPreview}>
        {previewing ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
        Preview
      </Button>
      {/* No separate Publish (simple flow R3): the Send step makes the event
          live on the first share or email. */}
      <Link href={sendHref}>
        <Button className="min-h-11 rounded-full">
          <Send className="size-4" />
          Send invite
        </Button>
      </Link>
    </div>
  );

  const counts = replyCounts(guests);
  const tabs: { value: Tab; label: string; icon: LucideIcon; count?: number; dot?: boolean }[] = [
    { value: "replies", label: "Replies", icon: Users, count: guests.length || undefined, dot: newResponses + counts.waitlisted > 0 },
    { value: "invite", label: "Invite", icon: Palette, dot: Boolean(event.cardStale) },
    { value: "extras", label: "Extras", icon: Sparkles },
  ];
  const show = (t: Tab) => tab === t;

  const filteredGuests = filterReplies(sortForReplies(guests), rsvpFilter, query);
  const nudge = published ? nudgeTargets(guests) : [];
  const statusPill = <StatusPill status={phase === "past" ? "past" : event.status} />;
  const guestLink = (g: GuestRow) => `${invitationUrl}?t=${g.inviteToken}`;
  const onGuestSaved = (u: GuestRow) => setGuests((list) => list.map((x) => (x.id === u.id ? { ...x, ...u } : x)));
  const notesOf = (g: GuestRow) =>
    [answersSummary(questions, g.answers), g.dietaryNotes, g.message].filter(Boolean).join(" · ");
  const invitationState = (g: GuestRow) =>
    g.source === "public"
      ? { text: "Replied via the link", cls: "text-zinc-500" }
      : g.invitedAt
        ? { text: `Emailed ${formatRelative(g.invitedAt)}`, cls: "text-zinc-600" }
        : g.email
          ? { text: "Not emailed yet", cls: "font-medium text-amber-700" }
          : { text: "No email: share their link", cls: "text-zinc-500" };
  // Each guest's own link, so their reply arrives already attributed to them
  // rather than as a stranger filling in the open form.
  const shareFor = (g: GuestRow) => (
    <GuestShareButtons
      url={guestLink(g)}
      subject={event.title}
      email={g.email}
      phone={g.phone}
      message={buildInviteMessage({
        title: event.title,
        whenLabel,
        url: guestLink(g),
        guestName: g.name.split(" ")[0],
      })}
    />
  );
  const newDot = (
    <span
      className="size-2 shrink-0 rounded-full bg-rose-500"
      aria-label="New since you last looked"
      title="New since you last looked"
    />
  );
  const onSaved = (e: EventSummary) => setEvent((prev) => (prev ? { ...prev, ...e } : e));
  // One ExtrasSettings per row so the Extras list can interleave them.
  const settingsRow = (b: ExtrasBlock) => (
    <ExtrasSettings key={`${b}-${event.id}`} only={[b]} event={event} onSaved={onSaved} />
  );

  return (
    <div className="space-y-6">
      <BackLink href="/dashboard">Home</BackLink>

      {/* What it is, when and where, and the link guests use. The strip IS
          the invitation's look (its cover photo, or its template's colours and
          artwork, title on its own surface) so the host feels inside that
          party; the controls sit below on white. */}
      <header className={cn(STICKER, "overflow-hidden")}>
        <MiniCover
          look={look}
          coverUrl={coverUrl}
          title={event.title}
          size="lg"
          className="min-h-56 border-b border-zinc-200 sm:min-h-64"
          subtitle={
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="flex min-w-0 items-start gap-1.5">
                <CalendarDays className="mt-0.5 size-4 shrink-0" style={{ color: look.palette.accent }} />
                <span className="min-w-0">
                  {formatEventDate(event.startsAt, event.timezone)}
                  {" · "}
                  {formatEventTime(event.startsAt, event.timezone)} {formatTimeZoneLabel(event.startsAt, event.timezone)}
                </span>
              </span>
              {event.locationName ? (
                <span className="flex min-w-0 items-start gap-1.5">
                  <MapPin className="mt-0.5 size-4 shrink-0" style={{ color: look.palette.accent }} />
                  <span className="min-w-0 break-words">{event.locationName}</span>
                </span>
              ) : null}
            </div>
          }
        >
          <div className="absolute top-3 right-3 left-3 flex flex-wrap items-start justify-between gap-2 sm:top-4 sm:right-4 sm:left-4">
            {statusPill}
            {phase === "past" ? null : <CountdownChip ev={event} now={now} />}
          </div>
        </MiniCover>
        <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            {!published ? (
              publishButtons
            ) : (
              <a href={invitationUrl} target="_blank" rel="noopener noreferrer">
                <Button variant="outline" className="rounded-full">
                  <Eye className="size-4" />
                  View invitation
                </Button>
              </a>
            )}
            <Link href={`/dashboard/events/${eventId}/edit`}>
              <Button variant="outline" className="rounded-full">
                <Pencil className="size-4" />
                Edit details
              </Button>
            </Link>
          </div>
        </div>

        <div className="mt-4 border-t-2 border-dashed border-zinc-300 pt-4">
          {published ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <code className="max-w-full min-w-0 truncate rounded-lg bg-zinc-100 px-2.5 py-1.5 text-xs text-zinc-700">
                {invitationUrl}
              </code>
              <Button variant="ghost" size="sm" className="min-h-11" onClick={() => copy(invitationUrl, "link")}>
                <Copy className="size-3.5" />
                {copied === "link" ? "Copied" : "Copy link"}
              </Button>
            </div>
          ) : (
            /* Loud on purpose. A host who thinks their invitation is out, when
               it is actually a draft whose link 404s, finds out from a guest —
               usually too late. */
            <p className="flex items-center gap-2 text-sm font-semibold text-red-600">
              <TriangleAlert className="size-4 shrink-0" />
              This is a draft — the link doesn&apos;t work for guests until you send it.
            </p>
          )}
        </div>
        </div>
      </header>


      {/* Tabs: sticky under the site header so they stay reachable on a long
          guest list. 106px / 61px = the header's height on phones / desktop. */}
      <nav
        aria-label="Event sections"
        className="sticky top-[115px] z-20 -mx-4 px-4 py-2 md:top-[62px]"
      >
        {/* Playful pills on a white sticker rail: the active tab fills with
            its own hue (TAB_HUE) and pops up off the rail. */}
        <div role="tablist" className={cn("flex gap-1.5 overflow-x-auto rounded-full bg-white p-1.5", INK.border, INK.shadowSm)}>
          {tabs.map((t) => {
            const h = HUES[TAB_HUE[t.value]];
            const on = tab === t.value;
            return (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(t.value)}
                className={cn(
                  "relative inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border-2 px-3.5 text-sm font-bold transition-[background-color,transform] duration-150 motion-safe:active:scale-95",
                  on ? cn("border-transparent", h.sticker, INK.shadowSm) : "border-transparent text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900",
                )}
              >
                <t.icon className={cn("size-4 shrink-0", on ? "text-zinc-900" : h.icon)} aria-hidden />
                {t.label}
                {t.count ? (
                  <span className={cn("rounded-full px-1.5 text-xs tabular-nums", on ? "bg-white text-zinc-900" : "bg-zinc-100 text-zinc-700")}>{t.count}</span>
                ) : null}
                {t.dot ? <span className="size-2 rounded-full bg-rose-500" aria-label="Needs a look" /> : null}
              </button>
            );
          })}
        </div>
      </nav>


      {/* Action feedback stays visible whichever tab the action came from. */}
      {error ? (
        <p role="alert" className={cn(STICKER, "border-red-700 bg-red-50 px-4 py-3 text-sm font-medium text-red-800")}>
          {error}
        </p>
      ) : null}
      {addResult ? (
        <p className={cn(STICKER, "rv-pop px-4 py-3 text-sm font-medium text-zinc-800")}>{addResult}</p>
      ) : null}

      {/* ---------------- Replies ---------------- */}
      <div hidden={!show("replies")} className="space-y-4">
        {!published ? (
          /* A draft: loud on purpose. A host who thinks the invite is out finds
             out from a guest, usually too late. */
          <section className={cn("rounded-2xl p-5 sm:p-6", INK.border, INK.shadow, HUES.amber.sticker)}>
            <p className="flex items-center gap-2 text-lg font-bold text-zinc-900">
              <TriangleAlert className="size-5 shrink-0" />
              Not sent yet
            </p>
            <p className="mt-1 max-w-2xl text-sm font-medium text-zinc-800">
              Your invite is a draft: the link doesn&apos;t work for guests until you send it. Sending it the first
              time makes it live.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={sendHref}>
                <Button className="min-h-11 rounded-full">
                  <Send className="size-4" />
                  Send invite →
                </Button>
              </Link>
              <Link href={guestsHref}>
                <Button variant="outline" className="min-h-11 rounded-full bg-white">
                  <UserPlus className="size-4" />
                  Add guests
                </Button>
              </Link>
            </div>
          </section>
        ) : (
          /* Pinned at the top: the two things a host comes back to do. */
          <div className="grid grid-cols-2 gap-2">
            <Link href={sendHref} className="min-w-0">
              <Button className="min-h-12 w-full rounded-full bg-[#25D366] px-3 font-bold text-white hover:bg-[#1ebe5a]">
                <MessageCircle className="size-4 shrink-0" />
                Share again
              </Button>
            </Link>
            <Link href={guestsHref} className="min-w-0">
              <Button variant="outline" className="min-h-12 w-full rounded-full bg-white px-3 font-bold">
                <UserPlus className="size-4 shrink-0" />
                Add guests
              </Button>
            </Link>
          </div>
        )}

        {/* The numbers, counted from the same rows the chips filter. */}
        <Panel title="Replies" icon={Users} hue="emerald">
          <StatBubbles
            items={[
              { label: "coming", value: counts.coming, hue: RSVP_HUE.attending },
              { label: "maybe", value: counts.maybe, hue: RSVP_HUE.maybe },
              { label: "can't", value: counts.cant, hue: RSVP_HUE.declined },
              { label: "no reply", value: counts.noReply, hue: RSVP_HUE.pending },
            ]}
          />
          <p className="mt-3 text-sm font-semibold text-zinc-900">
            {counts.headcount} {counts.headcount === 1 ? "person" : "people"} coming
            {counts.headcount !== counts.coming ? " incl. plus-ones" : ""}
            {event.capacity ? ` of ${event.capacity}` : ""}
          </p>
          <p className="mt-1 text-xs font-medium text-zinc-600">
            {analytics.views.total} view{analytics.views.total === 1 ? "" : "s"} ({analytics.views.uniqueVisitors} unique)
            {" · "}
            {Math.round(analytics.responseRate * 100)}% replied
            {counts.waitlisted > 0 ? ` · ${counts.waitlisted} on the waitlist` : ""}
          </p>
        </Panel>

        {/* Saved but never emailed: guests from the Guests step, or anyone a
            send could not reach. Nothing is emailed until this is pressed. */}
        {published && uninvited.length > 0 ? (
          <div className={cn(STICKER, "p-4")}>
            <p className="text-sm font-bold text-zinc-900">
              {uninvited.length} guest{uninvited.length === 1 ? " hasn't" : "s haven't"} been emailed the invite
            </p>
            <p className="mt-1 text-xs text-zinc-600">
              Only guests with an email address who haven&apos;t had it yet. There&apos;s a daily limit; anything over
              it goes out later today.
            </p>
            <Button className="mt-3 min-h-11 rounded-full" disabled={inviting} onClick={onSendInvitations}>
              {inviting ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
              Email {uninvited.length} guest{uninvited.length === 1 ? "" : "s"}
            </Button>
          </div>
        ) : null}

        {/* Named, not counted: a host shown who they were can re-send to exactly those. */}
        {failedGuests.length > 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm font-medium text-amber-900">
              {failedGuests.length} invitation{failedGuests.length === 1 ? "" : "s"} didn&apos;t go out
            </p>
            <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-sm text-amber-900/80">
              {failedGuests.map((g) => (
                <li key={g.id} className="break-words">
                  {g.name} <span className="text-amber-900/60">· {g.email}</span>
                </li>
              ))}
            </ul>
            <Button variant="outline" className="mt-3 min-h-11" disabled={retrying} onClick={onRetryFailed}>
              {retrying ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
              Try these again
            </Button>
          </div>
        ) : null}

        <WaitlistPanel
          eventId={eventId}
          guests={guests}
          capacity={event.capacity}
          headcount={analytics.rsvp.headcount}
          onChanged={() => void load()}
        />

        {/* A nudge from the host's own WhatsApp, one guest at a time (each
            with their own link). Never a bulk send: one tap per guest. */}
        {nudge.length > 0 ? (
          <section className={cn(STICKER, "p-4")}>
            <Button
              variant="outline"
              aria-expanded={showNudge}
              onClick={() => setShowNudge((v) => !v)}
              className="min-h-11 w-full justify-start rounded-full bg-white text-left whitespace-normal"
            >
              <MessageCircle className="size-4 shrink-0 text-[#1ebe5a]" />
              Nudge {nudge.length === 1 ? "the 1 guest" : `everyone (${nudge.length})`} who hasn&apos;t replied on WhatsApp
            </Button>
            {showNudge ? (
              <>
                <p className="mt-3 text-xs text-zinc-600">
                  Tap each name: WhatsApp opens with a short reminder and their own RSVP link. Guests without a phone
                  number open WhatsApp so you can pick the contact.
                </p>
                <ul className="mt-2 divide-y divide-zinc-100">
                  {nudge.map((g) => (
                    <li key={g.id} className="flex min-w-0 items-center gap-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-zinc-900">{g.name}</span>
                        {g.phone ? <span className="block truncate text-xs text-zinc-600">{g.phone}</span> : null}
                      </span>
                      <a
                        href={whatsappUrl(
                          buildNudgeMessage({ title: event.title, url: guestLink(g), guestName: g.name.split(" ")[0] }),
                          g.phone,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={whatsappNumber(g.phone) ? `WhatsApp ${g.phone}` : "Opens WhatsApp: pick the contact"}
                        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#25D366] px-4 text-sm font-semibold text-white hover:bg-[#1ebe5a]"
                      >
                        <MessageCircle className="size-4" />
                        Nudge
                      </a>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        ) : null}

        <Panel
          title="Guests"
          icon={Users}
          hue="sky"
          description={
            newResponses > 0
              ? `${newResponses} new ${newResponses === 1 ? "reply" : "replies"} since you last looked, marked with a dot.`
              : "Latest replies first. Each guest has a personal link, so their reply arrives as them."
          }
          actions={
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 rounded-full"
              onClick={() => downloadGuestCsv(eventId, event.slug)}
            >
              <Download className="size-4" />
              Download CSV
            </Button>
          }
        >
          <div className="mb-3">
            <Segmented
              label="Filter guests by answer"
              hue="sky"
              value={rsvpFilter}
              onChange={setRsvpFilter}
              options={[
                { value: "all", label: "All", count: guests.length },
                { value: "attending", label: "Coming", count: counts.coming, hue: RSVP_HUE.attending },
                { value: "maybe", label: "Maybe", count: counts.maybe, hue: RSVP_HUE.maybe },
                { value: "declined", label: "Can't", count: counts.cant, hue: RSVP_HUE.declined },
                { value: "pending", label: "No reply", count: counts.noReply, hue: RSVP_HUE.pending },
                ...(counts.waitlisted > 0
                  ? [{ value: "waitlisted" as const, label: "Waitlist", count: counts.waitlisted, hue: RSVP_HUE.waitlisted }]
                  : []),
              ]}
            />
          </div>
          {guests.length > 0 ? (
            <div className="relative mb-4">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" aria-hidden />
              <Input
                type="search"
                aria-label="Search guests"
                placeholder="Search by name, email or phone"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-h-11 pl-9"
              />
            </div>
          ) : null}
          {guests.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-sm text-zinc-500">
                No guests yet. Share one link in a group chat, or add guests to send each their own link.
              </p>
              <Link href={guestsHref}>
                <Button variant="outline" className="mt-3 min-h-11 rounded-full">
                  <UserPlus className="size-4" />
                  Add guests
                </Button>
              </Link>
            </div>
          ) : filteredGuests.length === 0 ? (
            <p className="py-6 text-center text-sm text-zinc-500">Nobody here.</p>
          ) : (
            <>
              {/* Phones and tablets: one card per guest instead of a sideways-scrolling table. */}
              <ul className="divide-y divide-zinc-100 lg:hidden">
                {filteredGuests.map((g) => {
                  const inv = invitationState(g);
                  const notes = notesOf(g);
                  return (
                    <li key={g.id} className="py-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            {isNewResponse(g) ? newDot : null}
                            <span className="truncate font-medium text-zinc-900">{g.name}</span>
                          </div>
                          {g.email ? <div className="truncate text-xs text-zinc-500">{g.email}</div> : null}
                        </div>
                        <RsvpChip status={g.rsvpStatus} />
                      </div>
                      <p className="mt-1 text-xs text-zinc-500">
                        <span className={inv.cls}>{inv.text}</span>
                        {g.firstViewedAt ? " · opened" : ""}
                        {g.respondedAt ? ` · replied ${formatRelative(g.respondedAt)}` : ""}
                        {g.rsvpStatus === "attending" ? ` · party of ${1 + g.plusOnes}` : ""}
                        {g.plusOneNames?.length ? ` (+ ${g.plusOneNames.join(", ")})` : ""}
                      </p>
                      {notes ? <p className="mt-1 text-xs break-words text-zinc-600">{notes}</p> : null}
                      {freeOnly ? null : <GuestAddress eventId={eventId} guest={g} onSaved={onGuestSaved} />}
                      <div className="mt-2">{shareFor(g)}</div>
                    </li>
                  );
                })}
              </ul>
              <div className="-mx-5 hidden overflow-x-auto px-5 sm:-mx-6 sm:px-6 lg:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500">
                      <th className="pr-4 pb-2 font-medium">Guest</th>
                      <th className="pr-4 pb-2 font-medium">Invitation</th>
                      <th className="pr-4 pb-2 font-medium">Reply</th>
                      <th className="pr-4 pb-2 font-medium">Party</th>
                      <th className="pr-4 pb-2 font-medium">Notes</th>
                      <th className="pb-2 font-medium">Personal link</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGuests.map((g) => {
                      const inv = invitationState(g);
                      return (
                        <tr key={g.id} className="border-b border-zinc-100 align-top last:border-0">
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-1.5">
                              {isNewResponse(g) ? newDot : null}
                              <span className="font-medium text-zinc-900">{g.name}</span>
                            </div>
                            {g.email ? <div className="text-xs text-zinc-500">{g.email}</div> : null}
                            {freeOnly ? null : <GuestAddress eventId={eventId} guest={g} onSaved={onGuestSaved} />}
                          </td>
                          <td className="py-3 pr-4 text-xs whitespace-nowrap">
                            <span className={inv.cls}>{inv.text}</span>
                            {g.firstViewedAt ? (
                              <span className="mt-0.5 flex items-center gap-1 text-zinc-500">
                                <Eye className="size-3" aria-hidden /> Opened
                              </span>
                            ) : null}
                          </td>
                          {/* When they answered, not merely that they did. It moves
                              when a guest changes their answer, so it always reads
                              as the current reply's time. */}
                          <td className="py-3 pr-4 whitespace-nowrap">
                            <RsvpChip status={g.rsvpStatus} />
                            {g.respondedAt ? (
                              <div className="mt-1 text-xs text-zinc-500" title={formatTimestamp(g.respondedAt, event.timezone)}>
                                {formatRelative(g.respondedAt)}
                              </div>
                            ) : null}
                          </td>
                          <td className="py-3 pr-4">
                            {g.rsvpStatus === "attending" ? (
                              <>
                                <div>{1 + g.plusOnes}</div>
                                {/* Names for the people they're bringing — what a
                                    host needs for place cards and a door list. */}
                                {g.plusOneNames?.length ? (
                                  <div className="text-xs text-zinc-500">+ {g.plusOneNames.join(", ")}</div>
                                ) : null}
                              </>
                            ) : (
                              <span className="text-zinc-400">—</span>
                            )}
                          </td>
                          <td className="max-w-[16rem] py-3 pr-4 text-zinc-600">{notesOf(g) || "—"}</td>
                          <td className="py-3">{shareFor(g)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Panel>
      </div>

      {/* ---------------- Invite (card, details, share, video, print) ---------------- */}
      <div hidden={!show("invite")} className="space-y-4">
        {/* The card image is flattened once and never re-rendered, so an edit to
            the title, date or place leaves it showing the old ones. Amber
            rather than red: nothing is broken, but it is wrong. */}
        {event.cardStale && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <TriangleAlert className="size-4 shrink-0 text-amber-700" />
            <p className="min-w-0 flex-1 text-sm text-amber-900">
              Your saved card is out of date: this event has changed since it was made. Link previews and anything
              already shared still show the old details.
            </p>
            <Link href={`/dashboard/events/${eventId}/design${hasOwnCard ? "?own=1" : ""}`}>
              <Button size="sm" variant="outline" className="min-h-11">
                <Palette className="size-4" />
                Update the card
              </Button>
            </Link>
          </div>
        )}

        <Panel
          title="Your card"
          icon={Palette}
          hue="violet"
          description="The picture (or animated video) you send on WhatsApp, and the preview people see when the link is shared."
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            {hasCard ? (
              <div className="mx-auto w-full max-w-[16rem] shrink-0 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 sm:mx-0">
                {cardUrl ? (
                  /* Presigned R2 URL on a per-request host: next/image would need
                     every one in remotePatterns. */
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cardUrl} alt="Your invitation card" className="h-auto w-full" />
                ) : (
                  <div className="flex aspect-[4/5] items-center justify-center">
                    <Loader2 className="size-5 animate-spin text-zinc-400" />
                  </div>
                )}
              </div>
            ) : null}
            <div className="min-w-0 space-y-3">
              <p className="text-sm text-zinc-600">
                {hasCard
                  ? event.cardStale
                    ? "Saved, but out of date."
                    : hasOwnCard
                      ? "Your own uploaded card, saved and up to date."
                      : hasAnimatedCard
                        ? "Animated: it goes out as a short video."
                        : "Saved and up to date."
                  : "No card saved yet. Pick a design, or upload a card you already have."}
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href={`/dashboard/events/${eventId}/design${hasOwnCard ? "?own=1" : ""}`}>
                  <Button className="min-h-11 rounded-full">
                    <Palette className="size-4" />
                    {hasCard ? "Edit card" : "Design the card"}
                  </Button>
                </Link>
                {!hasOwnCard ? (
                  <Link href={`/dashboard/events/${eventId}/design?own=1`}>
                    <Button variant="outline" className="min-h-11 rounded-full">
                      <ImagePlus className="size-4" />
                      Upload my own
                    </Button>
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        </Panel>

        <Panel
          title="Details"
          icon={Pencil}
          hue="teal"
          actions={
            <Link href={`/dashboard/events/${eventId}/edit`}>
              <Button size="sm" variant="outline" className="min-h-11 rounded-full">
                <Pencil className="size-4" />
                Edit details
              </Button>
            </Link>
          }
        >
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-zinc-500">When</dt>
              <dd className="mt-0.5 font-medium break-words text-zinc-900">{whenLabel}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-zinc-500">Where</dt>
              <dd className="mt-0.5 font-medium break-words text-zinc-900">{event.locationName || "Not set"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-zinc-500">Who can reply</dt>
              <dd className="mt-0.5 font-medium text-zinc-900">
                {event.allowPublicRsvp === false ? "Invited guests only" : "Anyone with the link"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-zinc-500">Capacity</dt>
              <dd className="mt-0.5 font-medium text-zinc-900">{event.capacity ?? "No limit"}</dd>
            </div>
          </dl>
        </Panel>

        <Panel title="Share" icon={Send} hue="sky">
          {published ? (
            <div className="space-y-4">
              <ShareButtons
                url={invitationUrl}
                cardImageKey={cardKey}
                animatedEventId={hasAnimatedCard ? event.id : null}
                subject={event.title}
                message={buildInviteMessage({ title: event.title, whenLabel, url: invitationUrl })}
              />
              {/* Only for a published event: a QR pointing at a draft would scan to a 404. */}
              <EventQrCode url={invitationUrl} slug={event.slug} />
              {event.allowPublicRsvp === false ? (
                <p className="rounded-xl border border-zinc-200 bg-amber-100 px-3 py-2 text-sm text-amber-900">
                  This event is invitation-only, so scanning the QR code shows the invitation but can&apos;t be used to
                  reply. Turn on &ldquo;anyone with the link can RSVP&rdquo; in Edit details, or share each guest&apos;s
                  personal link instead.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-zinc-600">Not sent yet. Sending it the first time makes the link work.</p>
              <Link href={sendHref}>
                <Button className="min-h-11 rounded-full">
                  <Send className="size-4" />
                  Send invite →
                </Button>
              </Link>
            </div>
          )}
        </Panel>

        {/* Video invite renders nothing while the API has it off for this
            account (and for a co-host: the API 404s). Printed cards: owner
            only, US, website only (nothing in the Android app), and nothing
            while the API has printing off (PRINT_US). */}
        <section className="space-y-2">
          <h2 className={cn(STICKER_CHIP, "ml-1 bg-white text-zinc-900")}>More ways to invite</h2>
          <VideoInviteCard
            eventId={eventId}
            title={event.title}
            rsvpUrl={published ? invitationUrl : undefined}
            defaults={{
              headline: event.title,
              when: `${formatEventDate(event.startsAt, event.timezone)} · ${formatEventTime(event.startsAt, event.timezone)}`,
              where: event.locationName ?? "",
            }}
          />
          <PrintOrderCard event={event as EventSummary & Record<string, unknown>} isOwner={isOwner} />
          <ExtraPanel
            title="Cover photo"
            icon={ImagePlus}
            hue="rose"
            description="The picture at the top of the invitation page."
            status={event.coverImageKey ? "On" : "Off"}
            on={Boolean(event.coverImageKey)}
          >
            <input
              ref={coverRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setUploading(true);
                setError(null);
                try {
                  await uploadCoverImage(eventId, file);
                  await load();
                } catch {
                  setError("Couldn't upload that image.");
                } finally {
                  setUploading(false);
                  e.target.value = "";
                }
              }}
            />
            <div className="space-y-3">
              {event.coverImageKey ? (
                <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
                  {coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={coverUrl} alt="Event cover" className="h-40 w-full object-cover sm:h-48" />
                  ) : (
                    <div className="flex h-40 items-center justify-center sm:h-48">
                      <Loader2 className="size-5 animate-spin text-zinc-400" />
                    </div>
                  )}
                </div>
              ) : null}
              <p className="text-sm text-zinc-500">
                {event.coverImageKey
                  ? "Replacing it deletes the old one."
                  : "Optional: until you add one, the design's own artwork fills the top of the invitation. JPEG, PNG, WebP or AVIF, up to 10MB."}
              </p>
              <Button
                variant="outline"
                className="min-h-11 rounded-full"
                disabled={uploading}
                onClick={() => coverRef.current?.click()}
              >
                {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                {event.coverImageKey ? "Replace" : "Upload"}
              </Button>
            </div>
          </ExtraPanel>
        </section>
      </div>

      {/* ---------------- Extras: one list ---------------- */}
      <div hidden={!show("extras")} className="space-y-3">
        <p className="text-sm font-medium text-zinc-800">
          Optional. Each row says what it does and whether it&apos;s on; tap one to set it up.
        </p>
        {settingsRow("plusOnes")}
        <QuestionsEditor
          key={`q-${questions.length}`}
          eventId={eventId}
          initial={questions}
          onSaved={(q) => setEvent((e) => (e ? { ...e, rsvpQuestions: q } : e))}
        />
        <PotluckEditor
          eventId={eventId}
          enabled={event.potluckEnabled ?? false}
          onToggled={(on) => setEvent((e) => (e ? { ...e, potluckEnabled: on } : e))}
        />
        <DatePollEditor eventId={eventId} timezone={event.timezone} onPicked={() => void load()} />
        {settingsRow("waitlist")}
        {settingsRow("reminders")}
        <AlbumManager
          eventId={eventId}
          slug={event.slug}
          onChanged={(patch) => setEvent((e) => (e ? { ...e, ...patch } : e))}
        />
        <PhotoAlbumCard
          eventId={eventId}
          albumUrl={event.photoAlbumUrl ?? null}
          recipientCounts={{
            all: guests.filter((g) => g.email).length,
            attending: guests.filter((g) => g.email && g.rsvpStatus === "attending").length,
          }}
        />
        {settingsRow("links")}
        {/* Owner only: a co-host can't manage co-hosts (the API refuses too). */}
        {isOwner ? <CohostsPanel eventId={eventId} isOwner={isOwner} /> : null}
        {settingsRow("chipIn")}
        {/* Mounted only when the API says cash gifts are on for this account
            (owner only); the card itself also renders nothing on the API's 404. */}
        {giftsOn ? (
          <>
            <CashGiftsCard eventId={eventId} />
            <p className="px-1 text-xs font-medium text-zinc-800">
              Payout status and Stripe tax forms are also under{" "}
              <Link href="/dashboard/account" className="underline">
                Account
              </Link>
              .
            </p>
          </>
        ) : null}
        {/* Printed cards are US only: no address ask in a free-only market (India). */}
        {freeOnly ? null : (
          <MailingAddressToggle
            eventId={eventId}
            enabled={event.askMailingAddress ?? false}
            onToggled={(on) => setEvent((e) => (e ? { ...e, askMailingAddress: on } : e))}
          />
        )}

        {/* Last and set apart, so it is never the thing a host reaches for by
            accident. Owner only: a co-host can't delete. */}
        {isOwner ? (
          <div className="pt-6">
            <Panel title="Delete this event" tone="danger">
              <p className="mb-4 max-w-prose text-sm text-zinc-600">
                Removes the invitation, its guest list and every RSVP. Anyone holding the link, or a printed QR code,
                will find nothing there.
              </p>
              <DeleteEventButton
                eventId={eventId}
                title={event.title}
                size="default"
                onDeleted={() => router.replace("/dashboard")}
              />
            </Panel>
          </div>
        ) : null}
      </div>
    </div>
  );
}
