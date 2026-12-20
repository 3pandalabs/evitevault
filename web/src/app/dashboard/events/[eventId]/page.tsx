"use client";

import {
  CalendarDays,
  ChevronRight,
  Copy,
  Download,
  Eye,
  ImagePlus,
  LayoutDashboard,
  Settings,
  Sparkles,
  Loader2,
  Mail,
  MapPin,
  Palette,
  Pencil,
  Plus,
  Send,
  TriangleAlert,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  addGuests,
  downloadGuestCsv,
  getAnalytics,
  getEvent,
  listGuests,
  markResponsesSeen,
  presignDownload,
  previewLink,
  publishEvent,
  sendInvitations,
  uploadCoverImage,
  type Analytics,
  type EventSummary,
  type FailedGuest,
  type GuestRow,
} from "@/lib/api/host";
import { ApiError } from "@/lib/api/browser";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import {
  cn,
  formatEventDate,
  formatEventTime,
  formatRelative,
  formatTimestamp,
  formatTimeZoneLabel,
} from "@/lib/utils";
import { DeleteEventButton } from "../delete-event-button";
import { effectiveEnd, eventPhase } from "../event-status";
import { useMe } from "../../me-context";
import { BackLink, EmptyState, PageSpinner, Panel, RsvpChip, Segmented, StatusPill } from "../../ui";
import { ExtraPanel } from "../../extra-panel";
import { EXTRA_HUE, HUES, INK, RSVP_HUE, STICKER, STICKER_CHIP, TAB_HUE } from "../../palette";
import { burstConfetti, CountdownChip, fallbackLook, resolveLook, StatBubbles, templatesById, type Look } from "../../studio";
import { MiniCover } from "../../mini-cover";
import type { ThemeOverrides } from "@/lib/api/host";
import type { LucideIcon } from "lucide-react";
import { PhotoAlbumCard } from "./photo-album";
import { EventQrCode } from "./qr-code";
import { ShareButtons, GuestShareButtons, buildInviteMessage } from "./share";
import { VideoInviteCard } from "./video-invite";
import { PrintOrderCard } from "./print-order";
import { CashGiftsCard } from "./cash-gifts";
import { AlbumManager } from "./album-manager";
import { CohostsPanel } from "./cohosts-panel";
import { PandaVideoPanel } from "./panda-video-panel";
import { DatePollEditor } from "./date-poll-editor";
import { ExtrasSettings } from "./extras-settings";
import { GuestImport } from "./guest-import";
import { GuestAddress } from "./guest-address";
import { MailingAddressToggle } from "./mailing-address-toggle";
import { freeOnlyAccount } from "@/lib/appPayments";
import { UpgradeCard } from "../../upgrade-card";
import { PotluckEditor } from "./potluck-editor";
import { answersSummary, QuestionsEditor } from "./questions-editor";
import { WaitlistPanel } from "./waitlist-panel";
import { resolveEventTab, type EventTab } from "@/lib/eventTabs";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

// The event hub, kept to five tabs (2026-11-28): Overview, Invitation (card,
// cover, video), Guests (invite, list, replies, waitlist), Extras (everything
// optional on the guest page and after the day) and Settings. Every tab's
// panels stay MOUNTED and are only hidden, so a half-typed guest list or video
// form survives switching tabs and every feature card keeps fetching/polling.
// Optional features sit in collapsed rows (ExtraPanel). Old ?tab= values
// (design, rsvps, plan, after, gifts) map in lib/eventTabs.ts.
type Tab = EventTab;

export default function EventDetailPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const me = useMe();
  const [tab, setTabState] = useState<Tab>(() => resolveEventTab(searchParams));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rsvpFilter, setRsvpFilter] = useState<"all" | GuestRow["rsvpStatus"]>("all");
  // Read once per visit: "has the day ended" is a label, not a live clock.
  const [now] = useState(() => Date.now());

  const [event, setEvent] = useState<EventSummary | null>(null);
  const [guests, setGuests] = useState<GuestRow[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [uploading, setUploading] = useState(false);
  // Held with the key it was minted for, so a stale URL is never shown against
  // a newly replaced cover — see the derived `coverUrl` below.
  const [cover, setCover] = useState<{ key: string; url: string } | null>(null);
  const [bulkGuests, setBulkGuests] = useState("");
  const [addingGuests, setAddingGuests] = useState(false);
  const [addResult, setAddResult] = useState<string | null>(null);
  // Set when the API refused new guests over the free cap (402 guest_cap, PAID_UPGRADES).
  const [guestCapHit, setGuestCapHit] = useState(false);
  const [failedGuests, setFailedGuests] = useState<FailedGuest[]>([]);
  const [retrying, setRetrying] = useState(false);
  const [inviting, setInviting] = useState(false);

  // Guests who can be emailed and haven't been. `invitedAt` is written from the
  // send result, so this is "mail has not reached them" rather than "a flag was
  // set when the row was created" — which is what it used to mean, and why the
  // list could claim people were invited when nothing had been sent.
  const uninvited = guests.filter((g) => g.email && !g.invitedAt);
  const [previewing, setPreviewing] = useState(false);
  const coverRef = useRef<HTMLInputElement>(null);
  const seenClearedRef = useRef(false);
  // Captured on first load and held for the session: the server value is
  // cleared moments later, but the highlights should persist while the host is
  // still reading the page.
  //
  // State rather than a ref because it IS render data — which row gets a dot
  // depends on it. A ref read during render is the anti-pattern
  // react-hooks/refs exists to catch.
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

  async function onPublish() {
    setPublishing(true);
    setError(null);
    setAddResult(null);
    setFailedGuests([]);
    try {
      await publishEvent(eventId);
      burstConfetti();
      // Publishing sends nothing — it makes the link work. Saying what happens
      // next is the point: the guest box only appears now, and a host who
      // stops here has an event nobody has heard about.
      setAddResult("Published. Your invitation link is live — add your guests below and they'll be emailed.");
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "incomplete_event") {
        setError("Add a title and a date before publishing.");
      } else {
        setError("Couldn't publish this event.");
      }
    } finally {
      setPublishing(false);
    }
  }

  async function onPreview() {
    setPreviewing(true);
    setError(null);
    try {
      const { url } = await previewLink(eventId);
      // Opened after the await, so the popup blocker sees a window.open that
      // isn't in the click handler's own tick. Falling back to same-tab
      // navigation matters more than the new tab does — a blocked preview
      // looks exactly like a broken button.
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) window.location.href = url;
    } catch {
      setError("Couldn't open a preview just now.");
    } finally {
      setPreviewing(false);
    }
  }

  // The explicit send. `includeResponded: true` because the guests are named:
  // the filter that matters is "we have not written to them", which is already
  // applied here, and someone who replied through a forwarded link still never
  // got their own invitation.
  async function onSendInvitations() {
    const ids = uninvited.map((g) => g.id);
    if (ids.length === 0) return;
    setInviting(true);
    setError(null);
    setFailedGuests([]);
    try {
      const res = await sendInvitations(eventId, true, ids);
      if (!res.emailConfigured) {
        setAddResult("Email isn't set up yet, so nothing was sent — share the link or QR code instead.");
      } else {
        const failed = res.failed > 0 ? ` ${res.failed} didn't go out.` : "";
        const test = res.testNotSent ? ` Test mode: ${res.testNotSent} not sent.` : "";
        setAddResult(`Emailed ${res.delivered} guest${res.delivered === 1 ? "" : "s"}.${failed}${test}`);
        setFailedGuests(res.failedGuests ?? []);
      }
      await load();
    } catch {
      setError("Couldn't send those invitations.");
    } finally {
      setInviting(false);
    }
  }

  // `includeResponded: true` on purpose. These guests were chosen by name
  // because mail to them failed, and someone who replied in the meantime —
  // through a link a friend forwarded, say — would otherwise be silently
  // dropped from the retry without the host being told.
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

  async function onAddGuests() {
    setAddingGuests(true);
    setError(null);
    setAddResult(null);
    try {
      // "Name, email" per line, email optional — a guest with no address is
      // legitimate (invited by hand, or over the phone), and the API only
      // requires a name.
      const parsed = bulkGuests
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [name, email] = line.split(",").map((s) => s.trim());
          return { name, email: email || null };
        })
        .filter((g) => g.name);

      if (parsed.length === 0) return;

      const res = await addGuests(eventId, parsed);
      setBulkGuests("");

      // Say plainly what happened to the email, rather than letting "Added 5"
      // imply five invitations went out when none did.
      //
      // No "publish first" branch any more: guests cannot be added to a draft,
      // so reaching this code at all means the event is live and the add was a
      // send. The backlog panel below picks up whatever did not make it.
      const parts = [`Added ${res.added}.`];
      if (res.skipped > 0) parts.push(`Skipped ${res.skipped} already on the list.`);
      if (!res.emailConfigured) {
        parts.push("Email isn't set up yet, so no invitations were sent — share the link or QR code.");
      } else if (res.emailed > 0) {
        parts.push(`Emailed ${res.emailed}.`);
      }
      if (res.emailsFailed > 0) parts.push(`${res.emailsFailed} email(s) failed.`);
      // Admin testing as host / test host: guest email is held back (lib/testMode).
      if (res.testNotSent) parts.push(`Test mode: ${res.testNotSent} invitation(s) not sent.`);
      setAddResult(parts.join(" "));
      setFailedGuests(res.failedGuests ?? []);
      await load();
    } catch (err) {
      // Free guest cap (paid upgrades): nothing was added; the upgrade card
      // below the box explains it. Any other failure is the generic message.
      if (err instanceof ApiError && err.code === "guest_cap") setGuestCapHit(true);
      else setError("Couldn't add those guests.");
    } finally {
      setAddingGuests(false);
    }
  }


  // Keeps the other query params (Stripe's ?video=paid is read by the video
  // card while it polls) and doesn't add a history entry per tab click.
  function setTab(next: Tab) {
    setTabState(next);
    const params = new URLSearchParams(window.location.search);
    if (next === "overview") params.delete("tab");
    else params.set("tab", next);
    const qs = params.toString();
    window.history.replaceState(null, qs ? `?${qs}` : window.location.pathname);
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
  const ended = effectiveEnd(event) < now;
  const whenLabel = `${formatEventDate(event.startsAt, event.timezone)} at ${formatEventTime(event.startsAt, event.timezone)} ${formatTimeZoneLabel(event.startsAt, event.timezone)}`;
  // Display hints only: the API decides VIDEO_INVITES / CASH_GIFTS
  // (/auth/me features), and each card also renders nothing on the API's 404.
  // A co-host (migration 0017) manages the event but not its paid features
  // or its deletion; the API enforces it, this just doesn't offer them.
  const isOwner = event.myRole !== "cohost";
  const giftsOn = me?.features?.cashGifts === true && isOwner;
  // India free-only market (/auth/me features.market): hide the US-only money
  // and mail surfaces. The guest page follows the OWNER's market on the API.
  const freeOnly = freeOnlyAccount(me);
  const questions = event.rsvpQuestions ?? [];
  const hasCard = Boolean((event as EventSummary & { cardImageKey?: string | null }).cardImageKey);
  const hasOwnCard = Boolean(((event as EventSummary & { themeOverrides?: { ownCard?: unknown } | null }).themeOverrides?.ownCard));
  // An animated background (and no uploaded own card): shares go out as the MP4.
  const hasAnimatedCard =
    !hasOwnCard &&
    Boolean((event as EventSummary & { themeOverrides?: { animatedBg?: unknown } | null }).themeOverrides?.animatedBg);

  // Compared against the baseline captured on first load, not the live server
  // value — that gets cleared moments after the page renders, and the
  // highlights should stay put while the host is reading.
  const isNewResponse = (g: GuestRow) =>
    Boolean(g.respondedAt) &&
    (!seenBaseline || new Date(g.respondedAt!) > new Date(seenBaseline));
  const newResponses = guests.filter(isNewResponse).length;
  const responded = guests.filter((g) => g.respondedAt);

  async function copy(text: string, label: string) {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  }


  const publishButtons = (
    <div className="flex flex-wrap gap-2">
      {/* The preview link is minted per click, scoped to this event and dead
          in two hours. */}
      <Button variant="outline" className="rounded-full" disabled={previewing} onClick={onPreview}>
        {previewing ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
        Preview
      </Button>
      <Button className="rounded-full" onClick={onPublish} disabled={publishing}>
        {publishing ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        Publish
      </Button>
    </div>
  );

  // The one thing to do next, said plainly on the Overview.
  const next: { title: string; body: string; action: React.ReactNode } | null = !published
    ? {
        title: "Publish when it looks right",
        body: "Your invitation is a draft: the link doesn't work for guests yet. Preview it, then publish. Publishing sends nothing — you add guests after.",
        action: publishButtons,
      }
    : uninvited.length > 0
      ? {
          title: `${uninvited.length} invitation${uninvited.length === 1 ? "" : "s"} still to send`,
          body: "Their invitation didn't go out yet. Send them from the Guests tab.",
          action: (
            <Button className="rounded-full" onClick={() => setTab("guests")}>
              <Mail className="size-4" />
              Go to guests
            </Button>
          ),
        }
      : guests.length === 0 && !ended
        ? {
            title: "Invite your guests",
            body: "Paste your guest list and they're emailed straight away — or share the link, a WhatsApp message or the QR code yourself.",
            action: (
              <Button className="rounded-full" onClick={() => setTab("guests")}>
                <UserPlus className="size-4" />
                Add guests
              </Button>
            ),
          }
        : ended && !event.photoAlbumUrl
          ? {
              title: "Share the photos",
              body: "The day is over. Point guests at a shared album and thank them in one go.",
              action: (
                <Button className="rounded-full" onClick={() => setTab("extras")}>
                  <ImagePlus className="size-4" />
                  Photo album
                </Button>
              ),
            }
          : null;

  const waitlisted = guests.filter((g) => g.rsvpStatus === "waitlisted").length;
  const tabs: { value: Tab; label: string; icon: LucideIcon; count?: number; dot?: boolean }[] = [
    { value: "overview", label: "Overview", icon: LayoutDashboard },
    { value: "invitation", label: "Invitation", icon: Palette, dot: Boolean(event.cardStale) },
    { value: "guests", label: "Guests", icon: Users, count: guests.length || undefined, dot: newResponses + waitlisted > 0 },
    { value: "extras", label: "Extras", icon: Sparkles },
    { value: "settings", label: "Settings", icon: Settings },
  ];
  const show = (t: Tab) => tab === t;

  const countOf = (s: GuestRow["rsvpStatus"]) => guests.filter((g) => g.rsvpStatus === s).length;
  const filteredGuests = guests.filter((g) => rsvpFilter === "all" || g.rsvpStatus === rsvpFilter);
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
          ? { text: "Not sent yet", cls: "font-medium text-amber-700" }
          : { text: "No email — share their link", cls: "text-zinc-500" };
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
              This is a draft — the link doesn&apos;t work for guests until you publish it.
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

      {/* ---------------- Overview ---------------- */}
      <div hidden={!show("overview")} className="space-y-6">
        {next ? (
          <section className={cn("rounded-2xl p-5 sm:p-6", INK.border, INK.shadow, HUES.sky.sticker)}>
            <p className="inline-flex rounded-full border border-zinc-200 bg-white px-2.5 py-0.5 text-xs font-bold text-zinc-900">Next step</p>
            <h2 className="mt-2 text-xl font-bold text-zinc-900">{next.title}</h2>
            <p className="mt-1 max-w-2xl text-sm font-medium text-zinc-800">{next.body}</p>
            <div className="mt-4">{next.action}</div>
          </section>
        ) : null}

        {/* The numbers as fun bubbles. */}
        <Panel title="How it's going" icon={Users} hue="emerald">
          <StatBubbles
            items={[
              { label: event.capacity ? `going of ${event.capacity}` : "going", value: analytics.rsvp.headcount, hue: RSVP_HUE.attending },
              { label: "awaiting", value: analytics.rsvp.pending, hue: RSVP_HUE.pending },
              { label: "replied", value: `${Math.round(analytics.responseRate * 100)}%`, hue: "violet" },
              { label: `views (${analytics.views.uniqueVisitors} unique)`, value: analytics.views.total, hue: "amber" },
            ]}
          />
        </Panel>

        <Panel
          title={newResponses > 0 ? `Latest replies · ${newResponses} new` : "Latest replies"}
          actions={
            <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setTab("guests")}>
              All guests
            </Button>
          }
        >
          {responded.length === 0 ? (
            <p className="text-sm text-zinc-500">No replies yet.</p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {[...responded]
                .sort((a, b) => new Date(b.respondedAt!).getTime() - new Date(a.respondedAt!).getTime())
                .slice(0, 5)
                .map((g) => (
                  <li key={g.id} className="flex items-center gap-3 py-2 text-sm">
                    {isNewResponse(g) ? newDot : null}
                    <span className="min-w-0 flex-1 truncate font-medium text-zinc-900">{g.name}</span>
                    <RsvpChip status={g.rsvpStatus} />
                    <span className="w-20 text-right text-xs text-zinc-500">{formatRelative(g.respondedAt!)}</span>
                  </li>
                ))}
            </ul>
          )}
        </Panel>

        <button
          type="button"
          onClick={() => setTab("extras")}
          className={cn("flex min-h-11 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-medium text-zinc-900", INK.border, INK.shadow, HUES.amber.sticker, "transition-transform hover:-translate-y-0.5 motion-reduce:transition-none")}
        >
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200", HUES.amber.tile)}>
            <Sparkles className="size-4" aria-hidden />
          </span>
          <span className="flex-1">
            Optional extras: questions, what to bring, date poll, album, registry{giftsOn ? ", cash gifts" : ""}.
          </span>
          <ChevronRight className="size-4 shrink-0" />
        </button>
      </div>

      {/* ---------------- Invitation (card, cover, video) ---------------- */}
      <div hidden={!show("invitation")} className="space-y-4">
        {/* The card image is flattened once and never re-rendered, so an edit to
            the title, date or place leaves it showing the old ones — in every
            chat it was forwarded to, and in the link preview, silently. Amber
            rather than red: nothing is broken, but it is wrong. */}
        {event.cardStale && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <TriangleAlert className="size-4 shrink-0 text-amber-700" />
            <p className="min-w-0 flex-1 text-sm text-amber-900">
              Your saved invitation card is out of date — this event has changed since it was made.
              Link previews and anything already shared still show the old details.
            </p>
            <Link href={`/dashboard/events/${eventId}/design`}>
              <Button size="sm" variant="outline" className="min-h-11">
                <Palette className="size-4" />
                Update the card
              </Button>
            </Link>
          </div>
        )}

        <Panel
          title="Invitation card"
          icon={Palette}
          hue="violet"
          description="The picture you send on WhatsApp, and the preview people see when the link is shared. The invitation page itself keeps its own layout."
          actions={
            <>
              <Link href={`/dashboard/events/${eventId}/design${hasOwnCard ? "?own=1" : ""}`}>
                <Button size="sm" className="min-h-11 rounded-full">
                  <Palette className="size-4" />
                  {hasCard ? "Edit the card" : "Design the card"}
                </Button>
              </Link>
              {!hasOwnCard ? (
                <Link href={`/dashboard/events/${eventId}/design?own=1`}>
                  <Button size="sm" variant="outline" className="min-h-11 rounded-full">
                    <ImagePlus className="size-4" />
                    Upload your own card
                  </Button>
                </Link>
              ) : null}
            </>
          }
        >
          <p className="text-sm text-zinc-500">
            {hasCard
              ? event.cardStale
                ? "Saved, but out of date."
                : hasOwnCard
                  ? "Your own uploaded card, saved and up to date."
                  : "Saved and up to date."
              : "No card saved yet — optional. Design one, or upload a card you already have."}
          </p>
        </Panel>

        <Panel
          title="Cover image"
          icon={ImagePlus}
          hue="rose"
          actions={
            <>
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
              <Button
                variant="outline"
                size="sm"
                className="min-h-11 rounded-full"
                disabled={uploading}
                onClick={() => coverRef.current?.click()}
              >
                {uploading ? <Loader2 className="size-4 animate-spin" /> : null}
                {event.coverImageKey ? "Replace" : "Upload"}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            {event.coverImageKey ? (
              <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
                {coverUrl ? (
                  /* Presigned R2 URL on a per-request host — next/image would need
                     every one of them in remotePatterns, and optimising a preview
                     the host looks at once buys nothing. */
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
                : "Optional — until you add one, the design's own artwork fills the top of the invitation. JPEG, PNG, WebP or AVIF, up to 10MB."}
            </p>
          </div>
        </Panel>

        {/* Renders nothing while the API has video invites off for this account
            (and for a co-host: the API 404s). */}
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

        {/* Printed cards: owner only, website only (hidden in the Android app),
            and nothing at all while the API has printing off (PRINT_US). */}
        <PrintOrderCard event={event as EventSummary & Record<string, unknown>} isOwner={isOwner} />
      </div>

      {/* ---------------- Guests (invite, list + replies, waitlist) ---------------- */}
      <div hidden={!show("guests")} className="space-y-4">
        <Panel title="Invite guests" icon={UserPlus} hue="emerald">
          {/* Guests cannot be added to a draft. Adding guests only ever mailed
              them if the event was already published, so the natural order —
              create, paste the list, publish — once produced a live event with
              a full guest list and not one invitation sent. Removing the entry
              box while the event is a draft makes that impossible; the panel
              stays, saying what unlocks it. */}
          {!published ? (
            <div className="space-y-3">
              <p className="text-sm text-zinc-600">
                Publish the event first. Guests you add after that are emailed their invitation
                straight away, so the link has to be working before anyone receives it.
              </p>
              {publishButtons}
            </div>
          ) : (
            <div className="space-y-3">
              {/* One textarea rather than a repeating row form: hosts arrive
                  with a list already written down somewhere. */}
              <Textarea
                rows={4}
                value={bulkGuests}
                onChange={(e) => setBulkGuests(e.target.value)}
                placeholder={
                  "One guest per line — name first, then a comma, then their email:\nMeera Iyer, meera@example.com\nSanjay Rao, sanjay@example.com\nName alone works too (no email is sent):\nAsha Patel"
                }
              />
              <p className="text-xs text-zinc-500">
                Name, then a comma, then the email — one guest per line. Guests with an email
                address are sent their invitation as soon as you add them.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button className="rounded-full" disabled={addingGuests || !bulkGuests.trim()} onClick={onAddGuests}>
                  {addingGuests ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                  Add guests
                </Button>
                {/* Deliberately no "email the ones who haven't replied" button:
                    a guest gets exactly one invitation, and the API enforces it. */}
              </div>

              {/* Free guest cap reached (PAID_UPGRADES; renders nothing when off). */}
              {guestCapHit ? (
                <UpgradeCard
                  title="This event has reached the free guest list"
                  body={(info) =>
                    `Free events hold up to ${info?.freeGuestCap ?? 25} guests. Everyone already on the list stays; upgrade this event to add more, or upgrade every event for a year.`
                  }
                  offers={[
                    { kind: "event_upgrade", text: "Upgrade this event" },
                    { kind: "yearly", text: "All events for a year" },
                  ]}
                  eventId={eventId}
                  returnPath={`/dashboard/events/${eventId}?tab=guests`}
                  canBuy={isOwner}
                />
              ) : null}

              {/* A non-zero count here means a send did not land (the day's
                  mail allowance, the gateway, a rejected address): a standing
                  statement of who is still waiting, and a way to try again. */}
              {uninvited.length > 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm font-medium text-amber-900">
                    {uninvited.length} guest{uninvited.length === 1 ? "" : "s"} still waiting for an
                    invitation
                  </p>
                  <p className="mt-1 text-xs text-amber-900/70">
                    Their invitation didn&apos;t go out. There&apos;s a daily limit on how much mail
                    can be sent — if you&apos;ve just added a lot of guests, try again tomorrow.
                  </p>
                  <Button className="mt-3" disabled={inviting} onClick={onSendInvitations}>
                    {inviting ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
                    Send {uninvited.length === 1 ? "the invitation" : `${uninvited.length} invitations`}
                  </Button>
                </div>
              ) : null}

              {/* Named, not counted: a host shown who they were can re-send to
                  exactly those. */}
              {failedGuests.length > 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm font-medium text-amber-900">
                    {failedGuests.length} invitation{failedGuests.length === 1 ? "" : "s"} didn&apos;t
                    go out
                  </p>
                  <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-sm text-amber-900/80">
                    {failedGuests.map((g) => (
                      <li key={g.id} className="break-words">
                        {g.name} <span className="text-amber-900/60">· {g.email}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-amber-900/70">
                    There&apos;s a daily limit on how much mail can go out. If you&apos;ve just sent a
                    lot, try these again tomorrow.
                  </p>
                  <Button variant="outline" className="mt-3" disabled={retrying} onClick={onRetryFailed}>
                    {retrying ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
                    Try these again
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </Panel>

        {published ? (
          <>
            <GuestImport
              eventId={eventId}
              existing={guests}
              onGuestCap={() => setGuestCapHit(true)}
              onImported={(msg) => {
                setAddResult(msg);
                void load();
              }}
            />
            <ExtraPanel
              title="Share it yourself"
              icon={Send} hue={EXTRA_HUE.share}
              description="Send the link from your own WhatsApp, mail or messages."
            >
              <p className="mb-4 text-sm text-zinc-500">
                The invitation comes from you, not from us. Nothing is sent automatically, and there&apos;s no
                sending limit.
              </p>
              <ShareButtons
                url={invitationUrl}
                cardImageKey={(event as EventSummary & { cardImageKey?: string | null }).cardImageKey ?? null}
                animatedEventId={hasAnimatedCard ? event.id : null}
                subject={event.title}
                message={buildInviteMessage({ title: event.title, whenLabel, url: invitationUrl })}
              />
            </ExtraPanel>
            {/* Only for a published event — a QR pointing at a draft would scan to a 404. */}
            <EventQrCode url={invitationUrl} slug={event.slug} />
            {event.allowPublicRsvp === false ? (
              <p className="rounded-xl border border-zinc-200 bg-amber-100 px-3 py-2 text-sm text-amber-900">
                This event is invitation-only, so scanning the QR code shows the invitation but
                can&apos;t be used to reply. Turn on &ldquo;anyone with the link can RSVP&rdquo;, or share
                each guest&apos;s personal link instead.
              </p>
            ) : null}
          </>
        ) : null}

        <WaitlistPanel
          eventId={eventId}
          guests={guests}
          capacity={event.capacity}
          headcount={analytics.rsvp.headcount}
          onChanged={() => void load()}
        />

        <Panel
          title="Guest list"
          icon={Users}
          hue="sky"
          description={
            newResponses > 0
              ? `${newResponses} new ${newResponses === 1 ? "reply" : "replies"} since you last looked, marked with a dot.`
              : "Each guest has a personal link, so their reply arrives already attributed to them."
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
          <div className="mb-5">
            <StatBubbles
              items={[
                { label: "going", value: analytics.rsvp.headcount, hue: RSVP_HUE.attending },
                { label: "maybe", value: analytics.rsvp.maybe, hue: RSVP_HUE.maybe },
                { label: "can't come", value: analytics.rsvp.declined, hue: RSVP_HUE.declined },
                { label: "awaiting", value: analytics.rsvp.pending, hue: RSVP_HUE.pending },
              ]}
            />
            {analytics.rsvp.attending !== analytics.rsvp.headcount ? (
              <p className="mt-2 text-xs font-medium text-zinc-600">
                {analytics.rsvp.headcount} going counts plus-ones ({analytics.rsvp.attending} replied yes).
              </p>
            ) : null}
          </div>
          <div className="mb-4">
            <Segmented
              label="Filter guests"
              hue="sky"
              value={rsvpFilter}
              onChange={setRsvpFilter}
              options={[
                { value: "all", label: "All", count: guests.length },
                { value: "attending", label: "Going", count: countOf("attending"), hue: RSVP_HUE.attending },
                { value: "maybe", label: "Maybe", count: countOf("maybe"), hue: RSVP_HUE.maybe },
                { value: "declined", label: "Can't come", count: countOf("declined"), hue: RSVP_HUE.declined },
                { value: "pending", label: "Awaiting", count: countOf("pending"), hue: RSVP_HUE.pending },
                ...(waitlisted > 0
                  ? [{ value: "waitlisted" as const, label: "Waitlist", count: waitlisted, hue: RSVP_HUE.waitlisted }]
                  : []),
              ]}
            />
          </div>
          {guests.length === 0 ? (
            <p className="py-6 text-center text-sm text-zinc-500">
              No guests yet. Share the invitation link, or add guests to send personal invites.
            </p>
          ) : filteredGuests.length === 0 ? (
            <p className="py-6 text-center text-sm text-zinc-500">Nobody here yet.</p>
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
                      <GuestAddress eventId={eventId} guest={g} onSaved={onGuestSaved} />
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
                            <GuestAddress eventId={eventId} guest={g} onSaved={onGuestSaved} />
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

      {/* ---------------- Extras (optional, all collapsed) ---------------- */}
      <div hidden={!show("extras")} className="space-y-6">
        <p className="text-sm font-medium text-zinc-800">Optional. Each one is off until you turn it on; tap a row to set it up.</p>

        <ExtrasGroup title="On the RSVP form">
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
          {/* Printed cards are US only: no address ask in a free-only market (India). */}
          {freeOnly ? null : (
            <MailingAddressToggle
              eventId={eventId}
              enabled={event.askMailingAddress ?? false}
              onToggled={(on) => setEvent((e) => (e ? { ...e, askMailingAddress: on } : e))}
            />
          )}
        </ExtrasGroup>

        <ExtrasGroup title="Gifts and links">
          <ExtrasSettings
            key={`links-${event.id}`}
            only={["links", "chipIn"]}
            event={event}
            onSaved={(e) => setEvent((prev) => (prev ? { ...prev, ...e } : e))}
          />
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
        </ExtrasGroup>

        <ExtrasGroup title={ended ? "After the day" : "Photos (for after the day)"}>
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
        </ExtrasGroup>
      </div>

      {/* ---------------- Settings ---------------- */}
      <div hidden={!show("settings")} className="space-y-4">
        <Panel
          title="Event details"
          icon={Pencil}
          hue="teal"
          description="Title, date and time, place, design, RSVP options (plus-ones, capacity, deadline, dietary notes) and the guestbook."
          actions={
            <Link href={`/dashboard/events/${eventId}/edit`}>
              <Button size="sm" className="min-h-11 rounded-full">
                <Pencil className="size-4" />
                Edit details
              </Button>
            </Link>
          }
        >
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-zinc-500">Who can reply</dt>
              <dd className="mt-0.5 font-medium text-zinc-900">
                {event.allowPublicRsvp === false ? "Invited guests only" : "Anyone with the link"}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Capacity</dt>
              <dd className="mt-0.5 font-medium text-zinc-900">{event.capacity ?? "No limit"}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Status</dt>
              <dd className="mt-0.5">{statusPill}</dd>
            </div>
          </dl>
        </Panel>

        <ExtrasSettings
          key={`settings-${event.id}`}
          only={["reminders", "waitlist"]}
          event={event}
          onSaved={(e) => setEvent((prev) => (prev ? { ...prev, ...e } : e))}
        />

        <PandaVideoPanel eventId={eventId} />

        <CohostsPanel eventId={eventId} isOwner={isOwner} />

        {/* Last and visually set apart, so it is never the thing a host
            reaches for by accident. Owner only: a co-host can't delete. */}
        {isOwner ? (
          <Panel title="Delete this event" tone="danger">
            <p className="mb-4 max-w-prose text-sm text-zinc-600">
              Removes the invitation, its guest list and every RSVP. Anyone holding the link — or a
              printed QR code — will find nothing there.
            </p>
            <DeleteEventButton
              eventId={eventId}
              title={event.title}
              size="default"
              onDeleted={() => router.replace("/dashboard")}
            />
          </Panel>
        ) : null}
      </div>
    </div>
  );
}

function ExtrasGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className={cn(STICKER_CHIP, "ml-1 bg-white text-zinc-900")}>{title}</h2>
      {children}
    </section>
  );
}
