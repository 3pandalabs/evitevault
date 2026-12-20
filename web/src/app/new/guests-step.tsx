"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { ApiError } from "@/lib/api/browser";
import { addGuests, listGuests, type GuestRow } from "@/lib/api/host";
import { NEXT_LABELS, parseGuestLines, stepHref } from "@/lib/newFlow";
import { GuestImport } from "../dashboard/events/[eventId]/guest-import";
import { BackButton, LoadFailed, NEXT_BUTTON, readInviteDraft, saveInviteDraft, Spinner, useHostEvent } from "./flow";

// Step 3 (optional), R1 version: the paste box plus, signed in, today's CSV
// import. Guests go on the list WITHOUT being contacted (a draft emails
// nobody; Send makes the event live). R3 replaces this with the full Guests
// step (contacts picker, phone-first list).

const PLACEHOLDER =
  "One guest per line: name, then email and/or phone\nMaya Rao, maya@example.com\nSam Lee, +1 415 555 0100\nAsha Patel";

export function GuestsStep({ eventId }: { eventId: string | null }) {
  return eventId ? <SignedInGuests eventId={eventId} /> : <SignedOutGuests />;
}

function Paste({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor="guest-paste">Paste your guest list</Label>
      <Textarea id="guest-paste" rows={6} value={value} onChange={(e) => onChange(e.target.value)} placeholder={PLACEHOLDER} />
      <p className="text-xs text-zinc-600">Name first, then a comma. Email and phone are optional.</p>
    </div>
  );
}

function Footer({ back, skipHref, next }: { back: string; skipHref: string; next: React.ReactNode }) {
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
      <BackButton href={back} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
        <Link
          href={skipHref}
          className="inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-semibold text-zinc-700 hover:bg-white/70 hover:text-zinc-900"
        >
          Skip: I&apos;ll share one link
        </Link>
        {next}
      </div>
    </div>
  );
}

function SignedOutGuests() {
  const router = useRouter();
  const [text, setText] = useState(() => readInviteDraft()?.guests ?? "");
  const count = parseGuestLines(text).length;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
        <Paste
          value={text}
          onChange={(v) => {
            setText(v);
            saveInviteDraft({ guests: v, step: "guests" });
          }}
        />
        <p className="text-sm text-zinc-700">
          Kept with your invite in this browser. Nobody is contacted until you send.
        </p>
      </div>
      <Footer
        back={stepHref("card")}
        skipHref={stepHref("send")}
        next={
          <Button
            type="button"
            size="lg"
            className={NEXT_BUTTON}
            onClick={() => {
              saveInviteDraft({ guests: text, step: "send" });
              router.push(stepHref("send"));
            }}
          >
            {NEXT_LABELS.guests}
            {count > 0 ? ` (${count} guest${count === 1 ? "" : "s"})` : ""}
          </Button>
        }
      />
    </div>
  );
}

function SignedInGuests({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { event, failed } = useHostEvent(eventId);
  const [guests, setGuests] = useState<GuestRow[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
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
  const sendHref = stepHref("send", eventId);

  async function next() {
    const parsed = parseGuestLines(text);
    if (parsed.length === 0) return router.push(sendHref);
    setBusy(true);
    setError(null);
    try {
      // On a draft this only builds the list: the API emails nobody until the
      // event is published (Send). A live event invites them by email now.
      await addGuests(eventId, parsed.slice(0, 500), { sendInvites: published });
      router.push(sendHref);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return router.replace("/login");
      setError(
        err instanceof ApiError && err.code === "guest_cap"
          ? "This event has reached the free guest list. Everyone already added stays; you can upgrade on the event page."
          : "Couldn't add those guests. Check the list and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
        {guests.length > 0 ? (
          <p className="text-sm font-medium text-zinc-900">
            {guests.length} guest{guests.length === 1 ? "" : "s"} on the list:{" "}
            <span className="font-normal text-zinc-700">
              {guests
                .slice(0, 6)
                .map((g) => g.name)
                .join(", ")}
              {guests.length > 6 ? "…" : ""}
            </span>
          </p>
        ) : null}
        <Paste value={text} onChange={setText} />
        <p className="text-sm text-zinc-700">
          {published
            ? "Your invitation is live: guests with an email get it by email when you add them."
            : "Nobody is contacted yet. When you send, guests with an email get the invitation by email."}
        </p>
        {note ? <p className="text-sm text-emerald-800">{note}</p> : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </div>

      <GuestImport
        eventId={eventId}
        existing={guests}
        onGuestCap={() =>
          setError("This event has reached the free guest list. Everyone already added stays; you can upgrade on the event page.")
        }
        onImported={(msg) => {
          setNote(msg);
          void loadGuests().then(setGuests);
        }}
      />

      <Footer
        back={stepHref("card", eventId)}
        skipHref={sendHref}
        next={
          <Button type="button" size="lg" className={NEXT_BUTTON} disabled={busy} onClick={() => void next()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {NEXT_LABELS.guests}
          </Button>
        }
      />
    </div>
  );
}
