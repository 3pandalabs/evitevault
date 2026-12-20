"use client";

import { Copy, Loader2, Mail, MessageCircle, MessageSquare, PartyPopper, QrCode } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/browser";
import { listGuests, publishEvent, type GuestRow, type ThemeOverrides } from "@/lib/api/host";
import { parseGuestLines, stepHref } from "@/lib/newFlow";
import { SITE_URL } from "@/lib/site";
import { cn, formatEventDate, formatEventTime, formatTimeZoneLabel } from "@/lib/utils";
import { EventQrCode } from "../dashboard/events/[eventId]/qr-code";
import { buildInviteMessage, ShareButtons } from "../dashboard/events/[eventId]/share";
import { burstConfetti } from "../dashboard/studio";
import { useSignUpGate } from "../try/try-shell";
import { BackButton, LoadFailed, NEXT_BUTTON, readInviteDraft, saveInviteDraft, Spinner, useHostEvent } from "./flow";

// Step 4, R1 version. Signed out: the account is asked for here (the draft is
// replayed after sign-up and lands back on this step). Signed in: one
// explicit "Make it live" with a confirmation (publishing emails the guests
// who have an address), then today's Share invitation buttons (card picture
// or animated MP4 + the tap-to-RSVP link) and the QR code. R3 replaces this
// with the WhatsApp-first Send screen where the first share makes it live.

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
        <Button type="button" size="lg" onClick={ask} className={cn("mt-5 min-h-12 w-full rounded-full text-base font-bold", WHATSAPP)}>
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
            <Button key={label} type="button" variant="outline" onClick={ask} className="min-h-11 min-w-0 rounded-full">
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
  const [confirming, setConfirming] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  if (failed) return <LoadFailed />;
  if (!event || !guests) return <Spinner />;

  const published = event.status === "published";
  const url = `${SITE_URL}/e/${event.slug}`;
  const toEmail = guests.filter((g) => g.email && !g.invitedAt).length;
  const overrides = (event.themeOverrides as ThemeOverrides | null) ?? {};
  const cardImageKey = (event.cardImageKey as string | null | undefined) ?? null;
  const animated = !overrides.ownCard && Boolean(overrides.animatedBg);

  async function goLive() {
    setPublishing(true);
    setError(null);
    try {
      await publishEvent(eventId);
      burstConfetti();
      setConfirming(false);
      await Promise.all([reload(), loadGuests().then(setGuests)]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return router.replace("/login");
      setError(
        err instanceof ApiError && err.code === "incomplete_event"
          ? "Add a title and a date before sending."
          : "Couldn't make it live. Try again.",
      );
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <p className="text-lg font-bold text-zinc-900">{event.title}</p>
        <p className="text-sm text-zinc-700">{whenLabel(event.startsAt, event.timezone)}</p>
        <p className="mt-1 text-sm text-zinc-700">
          {guests.length > 0 ? `${guests.length} guest${guests.length === 1 ? "" : "s"} on your list` : "No guest list: share one link"}
        </p>

        {!published ? (
          confirming ? (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm font-semibold text-amber-950">Sending makes your invitation live.</p>
              <p className="mt-1 text-sm text-amber-950">
                The link starts working
                {toEmail > 0 ? ` and ${toEmail} guest${toEmail === 1 ? "" : "s"} with an email get it by email now` : ""}.
                Then share it on WhatsApp, by text or anywhere.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Button type="button" size="lg" disabled={publishing} onClick={() => void goLive()} className={cn("min-h-11 rounded-full font-bold", WHATSAPP)}>
                  {publishing ? <Loader2 className="size-4 animate-spin" /> : <PartyPopper className="size-4" />}
                  Yes, make it live
                </Button>
                <Button type="button" variant="ghost" size="lg" disabled={publishing} onClick={() => setConfirming(false)} className="min-h-11 rounded-full">
                  Not yet
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" size="lg" onClick={() => setConfirming(true)} className={cn("mt-5 min-h-12 w-full rounded-full text-base font-bold", WHATSAPP)}>
              <MessageCircle className="size-5" />
              Send my invite
            </Button>
          )
        ) : (
          <div className="mt-5">
            <p className="mb-3 text-sm font-medium text-emerald-800">It&apos;s live. Share it with your guests:</p>
            <ShareButtons
              url={url}
              cardImageKey={cardImageKey}
              animatedEventId={animated ? event.id : null}
              subject={event.title}
              message={buildInviteMessage({ title: event.title, whenLabel: whenLabel(event.startsAt, event.timezone), url })}
            />
          </div>
        )}
        {error ? (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </div>

      {published ? <EventQrCode url={url} slug={event.slug} /> : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <BackButton href={stepHref("guests", eventId)} />
        <Link href={`/dashboard/events/${eventId}`}>
          <Button type="button" size="lg" variant={published ? "default" : "outline"} className={published ? NEXT_BUTTON : "min-h-11 w-full rounded-full sm:w-auto"}>
            {published ? "Go to my event: who's coming" : "Save draft, send later"}
          </Button>
        </Link>
      </div>
    </div>
  );
}
