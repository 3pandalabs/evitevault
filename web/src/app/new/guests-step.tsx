"use client";

import { BookUser, Loader2, Mail, Phone, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { ApiError } from "@/lib/api/browser";
import { addGuests, deleteGuest, listContacts, listGuests, type Contact, type GuestRow } from "@/lib/api/host";
import { NEXT_LABELS, parseGuestLines, stepHref } from "@/lib/newFlow";
import { guestsStepNote } from "@/lib/sendFlow";
import { cn } from "@/lib/utils";
import { GuestImport } from "../dashboard/events/[eventId]/guest-import";
import { BackButton, LoadFailed, NEXT_BUTTON, readInviteDraft, saveInviteDraft, Spinner, useHostEvent } from "./flow";

// Step 3 (optional), simple flow R3. Paste names / phones / emails, import a
// CSV or Google Contacts export, or pick from the host's contacts. Guests are
// SAVED, never contacted: on a draft the API emails nobody, and on a live
// event this step still posts sendInvites: false. Only the Send step sends.
// Phones are kept for the Send step's per-guest WhatsApp links.

const PLACEHOLDER =
  "One guest per line: name, then phone and/or email\nMaya Rao, +91 98765 43210\nSam Lee, sam@example.com\nAsha Patel";

const SKIP_LABEL = "Skip, I'll share one link in a group chat";

const GUEST_CAP_MSG =
  "This event has reached the free guest list. Everyone already added stays; you can upgrade on the event page.";

export function GuestsStep({ eventId }: { eventId: string | null }) {
  return eventId ? <SignedInGuests eventId={eventId} /> : <SignedOutGuests />;
}

function Paste({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor="guest-paste">Paste names, phones or emails</Label>
      <Textarea id="guest-paste" rows={5} value={value} onChange={(e) => onChange(e.target.value)} placeholder={PLACEHOLDER} />
      <p className="text-xs text-zinc-600">One guest per line, name first. A phone lets you send them their own WhatsApp link.</p>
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
          className="inline-flex min-h-11 items-center justify-center rounded-full px-4 text-center text-sm font-semibold text-zinc-700 hover:bg-white/70 hover:text-zinc-900"
        >
          {SKIP_LABEL}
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
        <p className="text-sm font-medium text-zinc-800">
          Kept with your invite in this browser. {guestsStepNote(false)}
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

function contactToGuest(c: Contact) {
  return {
    name: c.name,
    email: c.email,
    ...(c.hasAddress
      ? {
          addressLine1: c.addressLine1,
          addressLine2: c.addressLine2,
          city: c.city,
          region: c.region,
          postalCode: c.postalCode,
          country: c.country,
        }
      : {}),
  };
}

function SignedInGuests({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { event, failed } = useHostEvent(eventId);
  const [guests, setGuests] = useState<GuestRow[] | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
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
    // The address book exists only with printed cards on (null otherwise).
    listContacts().then(
      (r) => {
        if (alive) setContacts(r?.contacts ?? []);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [loadGuests]);

  if (failed) return <LoadFailed />;
  if (!event || !guests) return <Spinner />;

  const published = event.status === "published";
  const sendHref = stepHref("send", eventId);
  const onList = new Set(guests.map((g) => g.email?.toLowerCase()).filter(Boolean));
  const pickable = contacts.filter((c) => !c.email || !onList.has(c.email.toLowerCase()));

  // Saves only: sendInvites false on a draft AND on a live event.
  async function save(list: Parameters<typeof addGuests>[1]): Promise<boolean> {
    if (list.length === 0) return true;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      let added = 0;
      for (let i = 0; i < list.length; i += 500) {
        const r = await addGuests(eventId, list.slice(i, i + 500), { sendInvites: false });
        added += r.added;
      }
      setGuests(await loadGuests());
      setNote(
        added > 0
          ? `Added ${added} guest${added === 1 ? "" : "s"}. Nobody has been contacted.`
          : "They're already on your list.",
      );
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return false;
      }
      setError(
        err instanceof ApiError && err.code === "guest_cap" ? GUEST_CAP_MSG : "Couldn't add those guests. Check the list and try again.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addPasted() {
    if (await save(parseGuestLines(text))) setText("");
  }

  async function addPicked() {
    const chosen = pickable.filter((c) => picked.has(c.id)).map(contactToGuest);
    if (await save(chosen)) {
      setPicked(new Set());
      setPicking(false);
    }
  }

  async function remove(g: GuestRow) {
    setRemoving(g.id);
    setError(null);
    try {
      await deleteGuest(eventId, g.id);
      setGuests((rows) => (rows ?? []).filter((r) => r.id !== g.id));
    } catch {
      setError(`Couldn't remove ${g.name}. Try again.`);
    } finally {
      setRemoving(null);
    }
  }

  async function next() {
    // A list still in the box is added on the way, not lost.
    if (text.trim() && !(await save(parseGuestLines(text)))) return;
    router.push(sendHref);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-950">
        {guestsStepNote(published)}
      </p>

      <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
        <Paste value={text} onChange={setText} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            disabled={busy || !text.trim()}
            onClick={() => void addPasted()}
            className="min-h-11 rounded-full"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            Add to list
          </Button>
          {pickable.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => setPicking((v) => !v)}
              aria-expanded={picking}
              className="min-h-11 rounded-full"
            >
              <BookUser className="size-4" />
              Pick from my contacts
            </Button>
          ) : null}
        </div>

        {picking ? (
          <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {pickable.map((c) => (
                <li key={c.id}>
                  <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-white">
                    <input
                      type="checkbox"
                      className="size-5 shrink-0 accent-violet-600"
                      checked={picked.has(c.id)}
                      onChange={(e) =>
                        setPicked((s) => {
                          const n = new Set(s);
                          if (e.target.checked) n.add(c.id);
                          else n.delete(c.id);
                          return n;
                        })
                      }
                    />
                    <span className="min-w-0 truncate text-sm text-zinc-900">
                      {c.name}
                      {c.email ? <span className="text-zinc-600"> · {c.email}</span> : null}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              disabled={busy || picked.size === 0}
              onClick={() => void addPicked()}
              className="min-h-11 w-full rounded-full sm:w-auto"
            >
              Add {picked.size || ""} to the list
            </Button>
          </div>
        ) : null}

        {note ? (
          <p role="status" className="text-sm text-emerald-800">
            {note}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </div>

      <GuestImport
        eventId={eventId}
        existing={guests}
        sendInvites={false}
        onGuestCap={() => setError(GUEST_CAP_MSG)}
        onImported={(msg) => {
          setNote(msg);
          void loadGuests().then(setGuests);
        }}
      />

      {guests.length > 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white shadow-sm">
          <p className="border-b border-zinc-100 px-4 py-3 text-sm font-semibold text-zinc-900">
            {guests.length} guest{guests.length === 1 ? "" : "s"} on your list
          </p>
          <ul className="divide-y divide-zinc-100">
            {guests.map((g) => (
              <li key={g.id} className="flex min-w-0 items-center gap-3 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-900">{g.name}</p>
                  <p className="flex min-w-0 flex-wrap gap-x-3 text-xs text-zinc-600">
                    {g.phone ? (
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <Phone className="size-3 shrink-0" />
                        <span className="truncate">{g.phone}</span>
                      </span>
                    ) : null}
                    {g.email ? (
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <Mail className="size-3 shrink-0" />
                        <span className="truncate">{g.email}</span>
                      </span>
                    ) : null}
                    {g.invitedAt ? <span className="font-medium text-emerald-700">Invited</span> : null}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={removing === g.id}
                  onClick={() => void remove(g)}
                  aria-label={`Remove ${g.name}`}
                  className={cn("size-11 shrink-0 rounded-full text-zinc-500 hover:text-red-700")}
                >
                  {removing === g.id ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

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
