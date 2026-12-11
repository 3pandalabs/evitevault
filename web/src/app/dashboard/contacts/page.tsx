"use client";

import { BookUser, FileUp, Loader2, Pencil, Plus, Search, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/browser";
import {
  addContacts,
  addContactsFromEvent,
  deleteContact,
  listContacts,
  listEvents,
  updateContact,
  type Contact,
  type ContactInput,
  type EventSummary,
} from "@/lib/api/host";
import { addedSummary, CONTACT_ERROR_TEXT, importRowsToContacts, searchContacts } from "@/lib/contacts";
import { buildImport, type ImportPreview } from "@/lib/guestImport";
import { formatAddress } from "@/lib/mailingAddress";
import { cn } from "@/lib/utils";
import { HUES, KIND_HUE } from "../palette";
import { EmptyState, PageHeader, PageSpinner, Panel } from "../ui";

// Holiday cards: "My contacts", the host's own address book. Mail printed
// greeting cards to them from Greetings ("Mail as printed cards"). Host-only
// data: the API returns contacts to their owner and to nobody else. Behind the
// print flags: on the API's 404 this page says it isn't available.

const H = HUES[KIND_HUE.greeting];

type Draft = { name: string; email: string; addressLine1: string; addressLine2: string; city: string; region: string; postalCode: string };
const EMPTY: Draft = { name: "", email: "", addressLine1: "", addressLine2: "", city: "", region: "", postalCode: "" };

function toDraft(c: Contact): Draft {
  return {
    name: c.name,
    email: c.email ?? "",
    addressLine1: c.addressLine1 ?? "",
    addressLine2: c.addressLine2 ?? "",
    city: c.city ?? "",
    region: c.region ?? "",
    postalCode: c.postalCode ?? "",
  };
}

function toInput(d: Draft): ContactInput {
  const blank = (v: string) => v.trim() || null;
  return {
    name: d.name,
    email: blank(d.email),
    addressLine1: blank(d.addressLine1),
    addressLine2: blank(d.addressLine2),
    city: blank(d.city),
    region: blank(d.region),
    postalCode: blank(d.postalCode),
  };
}

const errorText = (err: unknown) =>
  (err instanceof ApiError && CONTACT_ERROR_TEXT[err.code]) || "Couldn't save. Check the fields and try again.";

export default function ContactsPage() {
  const router = useRouter();
  const [list, setList] = useState<Contact[] | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(() => {
    listContacts()
      .then((r) => {
        if (!r) setOff(true);
        else setList(r.contacts);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) return router.replace("/login");
        setError("Couldn't load your contacts.");
      });
  }, [router]);
  useEffect(load, [load]);

  const shown = useMemo(() => searchContacts(list ?? [], query), [list, query]);
  const missing = (list ?? []).filter((c) => !c.hasAddress).length;

  if (off) {
    return (
      <div>
        <PageHeader eyebrow="Contacts" title="My contacts" />
        <p className="text-sm text-zinc-800">Printed cards aren&apos;t available on your account yet.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Contacts"
        title="My contacts"
        description="Your own address book for printed cards. Mail a greeting to them from Greetings with “Mail as printed cards”. Only you can see these addresses."
        actions={
          <Button className={cn("min-h-11 rounded-full font-bold", H.solid)} onClick={() => setAdding(true)}>
            <Plus className="size-4" />
            Add a contact
          </Button>
        }
      />
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {note ? <p className="text-sm text-zinc-800" role="status">{note}</p> : null}

      {adding ? (
        <Panel title="New contact" hue={KIND_HUE.greeting}>
          <ContactForm
            initial={EMPTY}
            submitLabel="Add contact"
            onCancel={() => setAdding(false)}
            onSubmit={async (d) => {
              const r = await addContacts([toInput(d)]);
              setList((cur) => [...(cur ?? []), ...r.contacts].sort((a, b) => a.name.localeCompare(b.name)));
              setAdding(false);
              setNote(`Added ${d.name.trim()}.`);
            }}
          />
        </Panel>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <CsvImport
          onDone={(msg) => {
            setNote(msg);
            load();
          }}
        />
        <FromEvent
          onDone={(msg) => {
            setNote(msg);
            load();
          }}
        />
      </div>

      {!list && !error ? <PageSpinner /> : null}
      {list && list.length === 0 ? (
        <EmptyState
          icon={BookUser}
          hue={KIND_HUE.greeting}
          title="No contacts yet"
          body="Add people one by one, import a CSV (Google Contacts works), or copy the guests from one of your events."
        />
      ) : null}

      {list && list.length > 0 ? (
        <Panel
          title={`${list.length} contact${list.length === 1 ? "" : "s"}`}
          icon={Users}
          hue={KIND_HUE.greeting}
          description={missing ? `${missing} without a mailing address: they can't be mailed a card until you add one.` : "Everyone has a mailing address."}
        >
          <div className="relative mb-4 w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-700" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search contacts"
              aria-label="Search contacts"
              className="rounded-full border border-zinc-200 bg-white pl-9"
            />
          </div>
          <ul className="divide-y divide-zinc-100">
            {shown.map((c) => (
              <li key={c.id} className="py-3">
                {editing === c.id ? (
                  <ContactForm
                    initial={toDraft(c)}
                    submitLabel="Save"
                    onCancel={() => setEditing(null)}
                    onSubmit={async (d) => {
                      const row = await updateContact(c.id, toInput(d));
                      setList((cur) => (cur ?? []).map((x) => (x.id === c.id ? row : x)));
                      setEditing(null);
                    }}
                  />
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-zinc-900">{c.name}</p>
                      <p className={cn("text-sm", c.hasAddress ? "text-zinc-700" : "text-amber-800")}>
                        {c.hasAddress ? formatAddress(c) : "No mailing address"}
                        {c.addressDeliverable === false ? " (the post office can't deliver here)" : ""}
                      </p>
                      {c.email ? <p className="text-xs text-zinc-600">{c.email}</p> : null}
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" className="min-h-11 rounded-full" onClick={() => setEditing(c.id)} aria-label={`Edit ${c.name}`}>
                        <Pencil className="size-4" />
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        className="min-h-11 rounded-full"
                        aria-label={`Delete ${c.name}`}
                        onClick={async () => {
                          if (!window.confirm(`Delete ${c.name} from your contacts?`)) return;
                          try {
                            await deleteContact(c.id);
                            setList((cur) => (cur ?? []).filter((x) => x.id !== c.id));
                          } catch {
                            setError("Couldn't delete. Please try again.");
                          }
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {shown.length === 0 ? <p className="text-sm text-zinc-800">No contacts match &ldquo;{query}&rdquo;.</p> : null}
        </Panel>
      ) : null}
    </div>
  );
}

function ContactForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: Draft;
  submitLabel: string;
  onSubmit: (d: Draft) => Promise<void>;
  onCancel: () => void;
}) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: k === "region" ? e.target.value.toUpperCase() : e.target.value });

  return (
    <form
      className="grid gap-2 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onSubmit(d);
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Input aria-label="Name" placeholder="Name (as on the envelope)" required value={d.name} onChange={set("name")} />
        <Input aria-label="Email (optional)" placeholder="Email (optional)" type="email" value={d.email} onChange={set("email")} />
      </div>
      <Input aria-label="Street address" placeholder="Street address" value={d.addressLine1} onChange={set("addressLine1")} />
      <Input aria-label="Apartment, suite (optional)" placeholder="Apartment, suite (optional)" value={d.addressLine2} onChange={set("addressLine2")} />
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-2">
        <Input aria-label="City" placeholder="City" value={d.city} onChange={set("city")} />
        <Input aria-label="State" placeholder="State" maxLength={2} value={d.region} onChange={set("region")} />
        <Input aria-label="ZIP code" placeholder="ZIP" inputMode="numeric" maxLength={10} value={d.postalCode} onChange={set("postalCode")} />
      </div>
      <p className="text-xs text-zinc-600">US addresses only. Leave the address empty to add it later.</p>
      {error ? <p className="text-red-700">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" className={cn("min-h-11 rounded-full", H.solid)} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** CSV import: read in the browser (lib/guestImport, Google Contacts understood), previewed, then added. */
function CsvImport({ onDone }: { onDone: (msg: string) => void }) {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setError(null);
    if (f.size > 2_000_000) return setError("That file is too big. Export just the contacts you want (under 2 MB).");
    const p = buildImport(await f.text());
    setPreview(p);
    setSelected(new Set(p.rows.map((_, i) => i))); // all checked by default
    if (p.rows.length === 0) setError("No contacts found. The file needs a Name (or First/Last name) column; address columns are optional.");
  }

  async function confirm() {
    const chosen = preview ? preview.rows.filter((_, i) => selected.has(i)) : [];
    if (!chosen.length) return;
    setBusy(true);
    try {
      const all = importRowsToContacts(chosen);
      const total = { added: 0, skipped: 0, overLimit: 0 };
      for (let i = 0; i < all.length; i += 500) {
        const r = await addContacts(all.slice(i, i + 500));
        total.added += r.added;
        total.skipped += r.skipped;
        total.overLimit += r.overLimit;
      }
      onDone(addedSummary(total));
      setPreview(null);
      setSelected(new Set());
      if (input.current) input.current.value = "";
    } catch {
      setError("Couldn't import. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const found = preview?.rows.length ?? 0;
  const withAddress = preview?.rows.filter((r) => r.addressLine1).length ?? 0;
  const selectedCount = selected.size;
  const allSelected = found > 0 && selectedCount === found;
  const toggle = (i: number) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(preview?.rows.map((_, i) => i)));

  return (
    <Panel title="Import a CSV" icon={FileUp} hue={KIND_HUE.greeting} description="From a spreadsheet, or Google Contacts (Export > Google CSV). Read in your browser, never uploaded as a file.">
      <input ref={input} type="file" accept=".csv,text/csv" aria-label="CSV file" className="block w-full text-sm" onChange={(e) => onFile(e.target.files?.[0])} />
      {preview && preview.rows.length ? (
        <div className="mt-3 space-y-2 text-sm">
          <p className="text-zinc-800">
            {found} contact{found === 1 ? "" : "s"} found, {withAddress} with a complete US address
            {preview.badAddress?.length ? ` (${preview.badAddress.length} address${preview.badAddress.length === 1 ? "" : "es"} incomplete, kept without it)` : ""}. Untick anyone you don&apos;t want to add.
          </p>
          <div className="max-h-56 overflow-auto rounded-xl border border-zinc-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-zinc-50 text-left text-xs text-zinc-500 uppercase">
                <tr>
                  <th scope="col" className="w-10 px-3 py-2">
                    <label className="flex min-h-11 cursor-pointer items-center justify-center">
                      <input
                        ref={(el) => {
                          if (el) el.indeterminate = selectedCount > 0 && !allSelected;
                        }}
                        type="checkbox"
                        className="size-4 accent-rose-600"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label={allSelected ? "Clear all" : "Select all"}
                      />
                    </label>
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">Name</th>
                  <th scope="col" className="px-3 py-2 font-medium">Email</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 200).map((r, i) => (
                  <tr key={i} className="border-t border-zinc-100">
                    <td className="px-3 py-1.5">
                      <label className="flex min-h-11 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          className="size-4 accent-rose-600"
                          checked={selected.has(i)}
                          onChange={() => toggle(i)}
                          aria-label={`Add ${r.name}`}
                        />
                      </label>
                    </td>
                    <td className="max-w-[9rem] truncate px-3 py-1.5">{r.name}</td>
                    <td className="max-w-[10rem] truncate px-3 py-1.5 text-zinc-600">{r.email ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {found > 200 ? <p className="text-xs text-zinc-500">Showing the first 200.</p> : null}
          <div className="flex gap-2">
            <Button className={cn("min-h-11 rounded-full", H.solid)} disabled={busy || selectedCount === 0} onClick={confirm}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Add {selectedCount} contact{selectedCount === 1 ? "" : "s"}
            </Button>
            <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => { setPreview(null); setSelected(new Set()); }}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
    </Panel>
  );
}

/** "Add guests from an event": guests with a complete address become contacts. */
function FromEvent({ onDone }: { onDone: (msg: string) => void }) {
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [eventId, setEventId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listEvents()
      .then((r) => setEvents(r.events.filter((e) => (e as EventSummary & { myRole?: string }).myRole !== "cohost")))
      .catch(() => setEvents([]));
  }, []);

  async function copy() {
    if (!eventId) return;
    setBusy(true);
    setError(null);
    try {
      const r = await addContactsFromEvent(eventId);
      onDone(
        r.withAddress === 0
          ? "None of that event's guests has a complete mailing address."
          : `${addedSummary(r)} ${r.guests - r.withAddress} guest${r.guests - r.withAddress === 1 ? "" : "s"} without an address left out.`,
      );
    } catch {
      setError("Couldn't copy the guests. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Add guests from an event" icon={Users} hue={KIND_HUE.greeting} description="Copies the guests who have a complete mailing address. Their email comes too.">
      {events === null ? (
        <Loader2 className="size-4 animate-spin text-zinc-400" />
      ) : events.length === 0 ? (
        <p className="text-sm text-zinc-800">
          You have no events yet. <Link className="underline" href="/dashboard/events">Invitations</Link>
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Event"
            className="min-h-11 min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-3 text-sm"
            value={eventId}
            onChange={(e) => setEventId(e.target.value)}
          >
            <option value="">Pick an event</option>
            {events.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title}
              </option>
            ))}
          </select>
          <Button className={cn("min-h-11 rounded-full", H.solid)} disabled={!eventId || busy} onClick={copy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Add guests
          </Button>
        </div>
      )}
      {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
    </Panel>
  );
}
