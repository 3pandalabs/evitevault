"use client";

import { Check, Copy, Eye, Loader2, Mail, MessageCircle, MessageSquare, PartyPopper, QrCode } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/browser";
import { listGuests, previewLink, publishEvent, sendInvitations, type GuestRow, type ThemeOverrides } from "@/lib/api/host";
import { parseGuestLines, stepHref } from "@/lib/newFlow";
import {
  emailableGuests,
  emailResultMessage,
  guestCountLine,
  guestInviteUrl,
  LIVE_NOTE,
  liveBeforeShare,
  needsPublish,
  phoneGuests,
} from "@/lib/sendFlow";
import { SITE_URL } from "@/lib/site";
import { cn, formatEventDate, formatEventTime, formatTimeZoneLabel } from "@/lib/utils";
import { EventQrCode } from "../dashboard/events/[eventId]/qr-code";
import { buildInviteMessage, smsUrl, WhatsAppInviteButton, whatsappNumber, whatsappUrl } from "../dashboard/events/[eventId]/share";
import { burstConfetti } from "../dashboard/studio";
import { useSignUpGate } from "../try/try-shell";
import { BackButton, LoadFailed, NEXT_BUTTON, readInviteDraft, saveInviteDraft, Spinner, useHostEvent } from "./flow";

// Step 4 (simple flow R3). Signed out: the account is asked for here (the
// draft is replayed after sign-up and lands back on this step). Signed in:
// WhatsApp first, then Copy link / Email N guests / Text / QR and each
// guest's own WhatsApp link. There is no separate Publish: the FIRST send
// action of any kind makes the event live (POST /publish, which sends
// nothing), then shares or sends, with a one-time note. Share taps WAIT for
// the publish (at most ~3 s, lib/sendFlow liveBeforeShare) so a guest who
// opens the link at once never meets a 404; a share the browser refuses for
// an expired tap shows "Tap again to share". Email goes out only
// from "Email N guests" (the invitations path: quota, test mode, sendGuestMail).

const WHATSAPP = "bg-[#25D366] text-white hover:bg-[#1ebe5a]";

export function SendStep({ eventId }: { eventId: string | null }) {
  return eventId ? <SignedInSend eventId={eventId} /> : <SignedOutSend />;
}

function whenLabel(startsAt: string, timezone: string) {
  return `${formatEventDate(startsAt, timezone)} at ${formatEventTime(startsAt, timezone)} ${formatTimeZoneLabel(startsAt, timezone)}`;
}

function SignedOutSend() {
  const gate = useSignUpGate("invite");
  const [draft] = useState(() => readInviteDraft());
  if (!draft) return <Spinner />;
  const guests = parseGuestLines(draft.guests ?? "").length;
  const ask = () => {
    saveInviteDraft({ step: "send" });
    gate.show();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <p className="text-lg font-bold text-zinc-900">{draft.event.title}</p>
        <p className="text-sm text-zinc-700">{whenLabel(draft.event.startsAt, draft.event.timezone)}</p>
        {guests > 0 ? (
          <p className="mt-1 text-sm text-zinc-700">
            {guests} guest{guests === 1 ? "" : "s"} on your list
          </p>
        ) : null}
        <Button type="button" size="lg" onClick={ask} className={cn("mt-5 min-h-14 w-full rounded-full text-lg font-bold", WHATSAPP)}>
          <MessageCircle className="size-5" />
          Share on WhatsApp
        </Button>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { icon: Copy, label: "Copy link" },
            { icon: Mail, label: guests > 0 ? "Email guests" : "Email" },
            { icon: MessageSquare, label: "Text" },
            { icon: QrCode, label: "QR code" },
          ].map(({ icon: Icon, label }) => (
            <Button key={label} type="button" variant="outline" onClick={ask} className="min-h-11 min-w-0 rounded-full bg-white">
              <Icon className="size-4" />
              {label}
            </Button>
          ))}
        </div>
        <p className="mt-4 text-sm text-zinc-700">
          Create your free account to send it. Your invite, card and guest list are saved and come with you.
        </p>
      </div>
      <BackButton href={stepHref("guests")} />
      {gate.modal}
    </div>
  );
}

function SignedInSend({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { event, failed, reload } = useHostEvent(eventId);
  const [guests, setGuests] = useState<GuestRow[] | null>(null);
  const [liveNote, setLiveNote] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [emailNote, setEmailNote] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A WhatsApp/text link the popup blocker refused after the publish wait.
  const [retryHref, setRetryHref] = useState<string | null>(null);
  // One publish, however many buttons are tapped while it is in flight.
  const going = useRef<Promise<boolean> | null>(null);

  const loadGuests = useCallback(
    () =>
      listGuests(eventId).then(
        (d) => d.guests,
        () => [] as GuestRow[],
      ),
    [eventId],
  );
  useEffect(() => {
    let alive = true;
    void loadGuests().then((rows) => {
      if (alive) setGuests(rows);
    });
    return () => {
      alive = false;
    };
  }, [loadGuests]);

  const status = event?.status ?? "draft";
  /**
   * Makes a draft live (publish sends nothing) and resolves true; true at once
   * when it already is. Share taps await it through liveBeforeShare (bounded,
   * so the tap's user activation survives a slow publish).
   */
  const ensureLive = useCallback((): Promise<boolean> => {
    if (!needsPublish(status)) return Promise.resolve(true);
    if (!going.current) {
      setError(null);
      going.current = publishEvent(eventId).then(
        async () => {
          burstConfetti();
          setLiveNote(true);
          await reload();
          return true;
        },
        (err) => {
          going.current = null;
          if (err instanceof ApiError && err.status === 401) router.replace("/login");
          setError(
            err instanceof ApiError && err.code === "incomplete_event"
              ? "Add a title and a date before sending."
              : "Couldn't make your invite live. Try again.",
          );
          return false;
        },
      );
    }
    return going.current;
  }, [status, eventId, reload, router]);

  if (failed) return <LoadFailed />;
  if (!event || !guests) return <Spinner />;

  const published = event.status === "published";
  const url = `${SITE_URL}/e/${event.slug}`;
  const when = whenLabel(event.startsAt, event.timezone);
  const message = buildInviteMessage({ title: event.title, whenLabel: when, url });
  const toEmail = emailableGuests(guests);
  const withPhone = phoneGuests(guests);
  const overrides = (event.themeOverrides as ThemeOverrides | null) ?? {};
  const cardImageKey = (event.cardImageKey as string | null | undefined) ?? null;
  const animated = !overrides.ownCard && Boolean(overrides.animatedBg);

  async function copyLink() {
    // Clipboard first, while the tap still counts.
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    void ensureLive();
  }

  async function emailGuests() {
    const ids = toEmail.map((g) => g.id);
    if (ids.length === 0) return;
    setEmailing(true);
    setEmailNote(null);
    try {
      if (!(await ensureLive())) return;
      const res = await sendInvitations(eventId, true, ids);
      setEmailNote(emailResultMessage(res));
      setGuests(await loadGuests());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return router.replace("/login");
      setError("Couldn't send those emails. Try again.");
    } finally {
      setEmailing(false);
    }
  }

  /** A link that leaves the page (wa.me, sms:), opened only once the event is live. */
  async function openAfterLive(e: React.MouseEvent, href: string, newTab: boolean) {
    e.preventDefault();
    setRetryHref(null);
    if (!(await liveBeforeShare(ensureLive))) return;
    if (!newTab) {
      window.location.href = href;
      return;
    }
    // No "noopener" feature: with it window.open always returns null.
    const w = window.open(href, "_blank");
    if (w) w.opener = null;
    else setRetryHref(href);
  }

  async function openQr() {
    if (await ensureLive()) setShowQr(true);
  }

  async function preview() {
    setPreviewing(true);
    try {
      // Works for a draft: a two-hour link scoped to this event.
      const { url: href } = await previewLink(eventId);
      const opened = window.open(href, "_blank", "noopener,noreferrer");
      if (!opened) window.location.href = href;
    } catch {
      setError("Couldn't open a preview just now.");
    } finally {
      setPreviewing(false);
    }
  }

  const tile = "min-h-12 min-w-0 rounded-full bg-white px-3 font-semibold";

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <p className="text-lg font-bold break-words text-zinc-900">{event.title}</p>
        <p className="text-sm text-zinc-700">{when}</p>
        <p className="mt-1 text-sm text-zinc-700">{guestCountLine(guests.length)}</p>

        {liveNote ? (
          <p role="status" className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">
            <PartyPopper className="mt-0.5 size-4 shrink-0" />
            {LIVE_NOTE}
          </p>
        ) : null}

        <div className="mt-5">
          <WhatsAppInviteButton
            url={url}
            message={message}
            subject={event.title}
            cardImageKey={cardImageKey}
            animatedEventId={animated ? event.id : null}
            onBeforeShare={ensureLive}
          />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Button type="button" variant="outline" onClick={() => void copyLink()} className={tile}>
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copied ? "Copied" : "Copy link"}
          </Button>
          {toEmail.length > 0 ? (
            <Button type="button" variant="outline" disabled={emailing} onClick={() => void emailGuests()} className={tile}>
              {emailing ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
              Email {toEmail.length} guest{toEmail.length === 1 ? "" : "s"}
            </Button>
          ) : null}
          <a href={smsUrl(message)} onClick={(e) => void openAfterLive(e, smsUrl(message), false)} className="min-w-0">
            <Button type="button" variant="outline" className={cn(tile, "w-full")}>
              <MessageSquare className="size-4" />
              Text
            </Button>
          </a>
          <Button type="button" variant="outline" onClick={() => void openQr()} className={tile}>
            <QrCode className="size-4" />
            QR code
          </Button>
        </div>
        {toEmail.length > 0 && !emailNote ? (
          <p className="mt-2 text-xs text-zinc-600">
            Email goes only to guests with an address who haven&apos;t had the invite yet.
          </p>
        ) : null}

        {emailNote ? (
          <p role="status" className="mt-3 text-sm font-medium text-emerald-800">
            {emailNote}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {retryHref ? (
          <a
            href={retryHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setRetryHref(null)}
            className={cn("mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold", WHATSAPP)}
          >
            <MessageCircle className="size-4" />
            Tap again to share
          </a>
        ) : null}
        {!published && !liveNote ? (
          <p className="mt-4 text-xs text-zinc-600">Your first share makes the invite live. Nobody is contacted until you send.</p>
        ) : null}
      </div>

      {withPhone.length > 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white shadow-sm">
          <p className="border-b border-zinc-100 px-4 py-3 text-sm font-semibold text-zinc-900">
            Send each guest their own link on WhatsApp
          </p>
          <ul className="divide-y divide-zinc-100">
            {withPhone.map((g) => {
              const link = guestInviteUrl(url, g.inviteToken);
              const direct = whatsappNumber(g.phone);
              const waHref = whatsappUrl(
                buildInviteMessage({ title: event.title, whenLabel: when, url: link, guestName: g.name.split(" ")[0] }),
                g.phone,
              );
              return (
                <li key={g.id} className="flex min-w-0 items-center gap-3 px-4 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-900">{g.name}</p>
                    <p className="truncate text-xs text-zinc-600">{g.phone}</p>
                  </div>
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => void openAfterLive(e, waHref, true)}
                    title={direct ? `WhatsApp ${g.phone}` : "Opens WhatsApp: pick the contact"}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold",
                      WHATSAPP,
                    )}
                  >
                    <MessageCircle className="size-4" />
                    WhatsApp
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {showQr && published ? <EventQrCode url={url} slug={event.slug} /> : null}

      <div className="flex justify-center">
        <Button type="button" variant="ghost" disabled={previewing} onClick={() => void preview()} className="min-h-11 rounded-full">
          {previewing ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
          Preview as a guest
        </Button>
      </div>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <BackButton href={stepHref("guests", eventId)} />
        <Link href={`/dashboard/events/${eventId}`} className="w-full sm:w-auto">
          <Button type="button" size="lg" className={published ? NEXT_BUTTON : "min-h-11 w-full rounded-full sm:w-auto"} variant={published ? "default" : "outline"}>
            Go to my event
          </Button>
        </Link>
      </div>
    </div>
  );
}
