"use client";

import { Bookmark, Loader2, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/browser";
import type { MixedPrintQuote, PrintPackView, StoredPrintAddress, UnmailablePerson } from "@/lib/api/host";
import { ADDRESS_PROBLEM_TEXT, type AddressProblem } from "@/lib/mailingAddress";
import {
  CHECKOUT_ERROR_TEXT,
  DONT_MAIL_NOTE,
  deliveryWindowText,
  dollars,
  inlineAddressProblem,
  ORDER_STATE_TEXT,
  priceSummaryLines,
  shortDay,
  toggleSelection,
} from "@/lib/printOrder";
import { cn } from "@/lib/utils";

// One print order, a choice per person (mixed orders): the pieces shared by
// the event panel (dashboard/events/[eventId]/print-order.tsx) and the
// holiday-card page (dashboard/greetings/[greetingId]/print/page.tsx).
//
//   PeopleChooser  each person: "Mail it" (a postcard) or "Don't mail"; a
//                  missing address can be added inline, one person at a time
//   HandOutPacks   "Also send me cards to hand out myself" (packs of 10)
//   PriceSummary   postcards x price, packs x price, one total
//   PackLine       the hand-out pack's status and tracking on an order
//   SaveForLater   keep the choices on this device and come back later
//
// Never rendered inside the Android app: both callers return early there.

type Hue = { solid: string; pill: string };

export type ReadyPerson = { id: string; name: string; city: string; region: string; address?: StoredPrintAddress };

/** "12 Oak St, Apt 4, Austin, TX 78701": where the postcard goes, shown under the name. */
export function addressLine(p: ReadyPerson): string {
  const a = p.address;
  if (!a?.addressLine1) return `${p.city}, ${p.region}`;
  return [a.addressLine1, a.addressLine2, a.city, `${a.region ?? ""} ${a.postalCode ?? ""}`.trim()].filter(Boolean).join(", ");
}

export type AddressFields = {
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
};

const EMPTY_ADDRESS: AddressFields = { addressLine1: "", addressLine2: "", city: "", region: "", postalCode: "" };

function addressError(err: unknown): string {
  const code = err instanceof ApiError ? err.code : "";
  if (code === "guest_cap") return "This event's guest list is full on the free plan.";
  return ADDRESS_PROBLEM_TEXT[code as AddressProblem] ?? (code === "duplicate" || code === "conflict" ? "That person is already in your contacts." : "Couldn't save the address. Please try again.");
}

/** Street, apartment, city, state, ZIP: the same fields everywhere an address is typed. */
export function AddressInputs({ value, onChange, idPrefix }: { value: AddressFields; onChange: (v: AddressFields) => void; idPrefix: string }) {
  return (
    <>
      <Input
        aria-label="Street address"
        id={`${idPrefix}-line1`}
        placeholder="Street address"
        autoComplete="address-line1"
        value={value.addressLine1}
        onChange={(e) => onChange({ ...value, addressLine1: e.target.value })}
      />
      <Input
        aria-label="Apartment, suite (optional)"
        placeholder="Apartment, suite (optional)"
        autoComplete="address-line2"
        value={value.addressLine2}
        onChange={(e) => onChange({ ...value, addressLine2: e.target.value })}
      />
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-2">
        <Input aria-label="City" placeholder="City" value={value.city} onChange={(e) => onChange({ ...value, city: e.target.value })} />
        <Input
          aria-label="State"
          placeholder="State"
          maxLength={2}
          value={value.region}
          onChange={(e) => onChange({ ...value, region: e.target.value.toUpperCase() })}
        />
        <Input
          aria-label="ZIP code"
          placeholder="ZIP"
          inputMode="numeric"
          maxLength={10}
          value={value.postalCode}
          onChange={(e) => onChange({ ...value, postalCode: e.target.value })}
        />
      </div>
    </>
  );
}

/** One person's address typed inline on the print page; saved through the caller (guest or contact). */
function InlineAddressForm({
  person,
  withName,
  onSave,
  onCancel,
  hue,
}: {
  person: UnmailablePerson | null;
  /** Adding a new contact: name (and optional email) too. */
  withName: boolean;
  /** `again`: the host pressed "Save and add another". */
  onSave: (a: { name: string; email: string } & AddressFields, again: boolean) => Promise<void>;
  onCancel: () => void;
  hue: Hue;
}) {
  const stored = person?.address;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [addr, setAddr] = useState<AddressFields>({
    addressLine1: stored?.addressLine1 ?? "",
    addressLine2: stored?.addressLine2 ?? "",
    city: stored?.city ?? "",
    region: stored?.region ?? "",
    postalCode: stored?.postalCode ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idPrefix = `addr-${person?.id ?? "new"}`;

  async function save(again = false) {
    if (withName && !name.trim()) return setError(ADDRESS_PROBLEM_TEXT.name_required);
    const problem = inlineAddressProblem({ ...addr, addressLine2: addr.addressLine2 || null });
    if (problem) return setError(ADDRESS_PROBLEM_TEXT[problem]);
    setBusy(true);
    setError(null);
    try {
      await onSave({ name: name.trim(), email: email.trim(), ...addr }, again);
    } catch (err) {
      setError(addressError(err));
      setBusy(false);
    }
  }

  return (
    <fieldset className="mt-2 grid gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm">
      <legend className="sr-only">{person ? `Mailing address for ${person.name}` : "Add someone"}</legend>
      {withName ? (
        <>
          <Input aria-label="Name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Input aria-label="Email (optional)" placeholder="Email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </>
      ) : null}
      <AddressInputs value={addr} onChange={setAddr} idPrefix={idPrefix} />
      {error ? (
        <p className="text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className={cn("min-h-11 rounded-full", hue.solid)} disabled={busy} onClick={() => void save()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Save and mail it
        </Button>
        {withName ? (
          <Button type="button" variant="outline" className="min-h-11 rounded-full" disabled={busy} onClick={() => void save(true)}>
            <Plus className="size-4" aria-hidden />
            Save and add another
          </Button>
        ) : null}
        <Button type="button" variant="outline" className="min-h-11 rounded-full" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </fieldset>
  );
}

/**
 * Each person: "Mail it" or "Don't mail", with the address the postcard goes
 * to under the name and "Edit address" (inline, one person at a time). Mail
 * it is the default for anyone with a complete, deliverable address; the
 * others are not mailed until an address is added.
 */
export function PeopleChooser({
  audience,
  ready,
  missing,
  undeliverable,
  mailIt,
  onMailItChange,
  mailAvailable,
  mailUnitCents,
  hue,
  onSaveAddress,
  onAddPerson,
}: {
  audience: "guests" | "contacts";
  ready: readonly ReadyPerson[];
  missing: readonly UnmailablePerson[];
  undeliverable: readonly UnmailablePerson[];
  mailIt: ReadonlySet<string>;
  onMailItChange: (next: Set<string>) => void;
  mailAvailable: boolean;
  mailUnitCents: number;
  hue: Hue;
  /** Saves a complete address for one person; afterwards they can be mailed. */
  onSaveAddress: (person: UnmailablePerson, address: AddressFields) => Promise<void>;
  /** Add someone new with an address: a contact (holiday cards) or a guest (events, not emailed). */
  onAddPerson?: (input: { name: string; email: string } & AddressFields) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  // One inline form at a time: a person's id, "new", or none.
  const [editing, setEditing] = useState<string | null>(null);
  // "Save and add another": a fresh form (new key) and who was just added.
  const [newFormKey, setNewFormKey] = useState(0);
  const [added, setAdded] = useState<string[]>([]);
  const q = query.trim().toLowerCase();
  const match = (s: string) => !q || s.toLowerCase().includes(q);
  const shownReady = ready.filter((p) => match(`${p.name} ${addressLine(p)}`));
  const unmailable = useMemo(
    () => [
      ...missing.map((p) => ({ ...p, why: "No mailing address yet" })),
      ...undeliverable.map((p) => ({ ...p, why: "The post office can't deliver to this address" })),
    ],
    [missing, undeliverable],
  );
  const shownUnmailable = unmailable.filter((p) => match(p.name));
  const mailed = ready.filter((p) => mailIt.has(p.id)).length;
  const total = ready.length + unmailable.length;
  const person = audience === "guests" ? "guest" : "contact";

  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium text-zinc-900">Who gets a printed card</p>
      <p className="text-zinc-700">
        {mailed} to mail · {total - mailed} not mailed
        {mailAvailable ? ` · ${dollars(mailUnitCents)} a postcard, tax and postage included` : ""}
      </p>
      {!mailAvailable ? <p className="text-amber-900">Mailing postcards isn&apos;t available right now, so no one is mailed.</p> : null}
      {total > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {total > 6 ? (
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-600" />
              <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${audience}`} aria-label={`Search ${audience}`} className="pl-9" />
            </div>
          ) : null}
          {mailAvailable && ready.length ? (
            <>
              <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => onMailItChange(toggleSelection(mailIt, shownReady.map((p) => p.id), true))}>
                Mail all
              </Button>
              <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => onMailItChange(toggleSelection(mailIt, shownReady.map((p) => p.id), false))}>
                Mail none
              </Button>
            </>
          ) : null}
        </div>
      ) : (
        <p className="text-zinc-700">No {audience} yet.</p>
      )}
      {total > 0 ? (
        <ul className="max-h-80 space-y-1 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-2">
          {shownReady.map((p) => {
            const on = mailIt.has(p.id);
            return (
              <li key={p.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate">{p.name}</span>
                    <span className="block text-xs break-words text-zinc-600">{addressLine(p)}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1" role="group" aria-label={`How ${p.name} gets it`}>
                  {(["mail", "digital"] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={c === "mail" ? on : !on}
                      disabled={!mailAvailable && c === "mail"}
                      onClick={() => onMailItChange(toggleSelection(mailIt, [p.id], c === "mail"))}
                      className={cn(
                        "min-h-11 rounded-full border px-3 text-xs font-medium",
                        (c === "mail" ? on : !on) ? hue.pill : "border-zinc-200 bg-white text-zinc-700",
                        !mailAvailable && c === "mail" && "opacity-50",
                      )}
                    >
                      {c === "mail" ? "Mail it" : "Don't mail"}
                    </button>
                  ))}
                  {editing !== p.id ? (
                    <Button type="button" variant="ghost" className="min-h-11 rounded-full text-xs" onClick={() => setEditing(p.id)} aria-label={`Edit ${p.name}'s address`}>
                      Edit address
                    </Button>
                  ) : null}
                  </span>
                </div>
                {editing === p.id ? (
                  <InlineAddressForm
                    key={p.id}
                    person={{ id: p.id, name: p.name, address: p.address }}
                    withName={false}
                    hue={hue}
                    onCancel={() => setEditing(null)}
                    onSave={async (a) => {
                      await onSaveAddress({ id: p.id, name: p.name, address: p.address }, a);
                      setEditing(null);
                    }}
                  />
                ) : null}
              </li>
            );
          })}
          {shownUnmailable.map((p) => (
            <li key={p.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 truncate">
                  {p.name} <span className="text-zinc-500">({p.why})</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-xs text-zinc-600">Not mailed</span>
                  {editing !== p.id ? (
                    <Button type="button" variant="outline" className="min-h-11 rounded-full text-xs" onClick={() => setEditing(p.id)}>
                      {p.address?.addressLine1 ? "Fix address" : "Add address"}
                    </Button>
                  ) : null}
                </span>
              </div>
              {editing === p.id ? (
                <InlineAddressForm
                  key={p.id}
                  person={p}
                  withName={false}
                  hue={hue}
                  onCancel={() => setEditing(null)}
                  onSave={async (a) => {
                    await onSaveAddress(p, a);
                    setEditing(null);
                  }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {onAddPerson ? (
        editing === "new" ? (
          <InlineAddressForm
            key={`new-${newFormKey}`}
            person={null}
            withName
            hue={hue}
            onCancel={() => setEditing(null)}
            onSave={async (a, again) => {
              await onAddPerson(a);
              setAdded((list) => [...list, a.name]);
              if (again) setNewFormKey((k) => k + 1);
              else setEditing(null);
            }}
          />
        ) : (
          <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => setEditing("new")}>
            <Plus className="size-4" aria-hidden />
            Add a {person}
          </Button>
        )
      ) : null}
      {onAddPerson && audience === "guests" && editing === "new" ? (
        <p className="text-xs text-zinc-600">
          Adding a guest here doesn&apos;t email them. You can send them the digital invitation from the Replies tab if you want.
        </p>
      ) : null}
      {added.length ? (
        <p className="text-emerald-800" role="status">
          Added: {added.join(", ")}.
        </p>
      ) : null}
      <p className="text-xs text-zinc-600">{DONT_MAIL_NOTE[audience]}</p>
    </div>
  );
}

/** "Also send me cards to hand out myself": packs of 10 shipped to the host, in the same order. */
export function HandOutPacks({
  available,
  on,
  onToggle,
  ship,
  onShipChange,
  qtyText,
  onQtyText,
  quantity,
  shipMin,
  shipStep,
  unitCents,
}: {
  available: boolean;
  on: boolean;
  onToggle: (on: boolean) => void;
  ship: { name: string } & AddressFields;
  onShipChange: (v: { name: string } & AddressFields) => void;
  qtyText: string;
  onQtyText: (v: string) => void;
  quantity: number;
  shipMin: number;
  shipStep: number;
  unitCents: number;
}) {
  return (
    <div className="space-y-2 text-sm">
      <label className={cn("flex min-h-11 items-center gap-2 font-medium text-zinc-900", !available && "opacity-50")}>
        <input type="checkbox" className="size-4" checked={on && available} disabled={!available} onChange={(e) => onToggle(e.target.checked)} />
        Also send me cards to hand out myself
      </label>
      <p className="text-zinc-700">
        {available
          ? `5 x 7 in cards printed on both sides, with envelopes, in packs of ${shipStep}, shipped to you in one box. ${dollars(unitCents * shipStep)} a pack (${dollars(unitCents)} a card), tax and shipping included.`
          : "Cards shipped to you aren't available right now."}
      </p>
      {on && available ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1 font-medium text-zinc-900">Ship to</legend>
          <Input aria-label="Name" placeholder="Name" autoComplete="name" value={ship.name} onChange={(e) => onShipChange({ ...ship, name: e.target.value })} />
          <AddressInputs value={ship} onChange={(a) => onShipChange({ ...ship, ...a })} idPrefix="ship" />
          <p className="text-xs text-zinc-600">Saved as your address for next time.</p>
          <label className="mt-1 flex items-center gap-2">
            <span className="text-zinc-800">How many cards</span>
            <Input
              type="number"
              className="w-24"
              min={shipMin}
              max={2000}
              step={shipStep}
              value={qtyText}
              onChange={(e) => onQtyText(e.target.value)}
              onBlur={() => onQtyText(String(quantity))}
            />
            <span className="text-xs text-zinc-600">
              {quantity / shipStep} pack{quantity === shipStep ? "" : "s"} of {shipStep}
            </span>
          </label>
        </fieldset>
      ) : null}
    </div>
  );
}

/** One price for the whole order, and when each part arrives. */
export function PriceSummary({
  quote,
  error,
  empty,
  emptyText,
}: {
  quote: MixedPrintQuote | null;
  error: string | null;
  /** Nobody to mail and no pack: nothing to price. */
  empty: boolean;
  emptyText: string;
}) {
  const both = (quote?.parts.length ?? 0) > 1;
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3 text-sm" aria-live="polite">
      {empty ? (
        <p className="text-zinc-700">{emptyText}</p>
      ) : quote && quote.totalCents !== undefined ? (
        <>
          <ul className="space-y-0.5 text-zinc-800">
            {priceSummaryLines(quote).map((l) => (
              <li key={l.label} className="flex justify-between gap-2">
                <span>{l.label}</span>
                <span>{l.amount}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 flex justify-between gap-2 border-t border-zinc-100 pt-1 text-base font-semibold text-zinc-900">
            <span>
              Total <span className="text-sm font-normal text-zinc-600">tax included</span>
            </span>
            <span>{dollars(quote.totalCents)}</span>
          </p>
          {quote.parts.map((p) => (
            <p key={p.mode} className="text-zinc-700">
              {both ? (p.mode === "mail_to_guests" ? "Postcards: " : "Cards to you: ") : ""}
              {deliveryWindowText(p.delivery.earliest, p.delivery.latest)}
              {p.delivery.estimated ? " (estimate)" : ""}.
            </p>
          ))}
          {quote.testMode ? <p className="text-xs text-zinc-600">Test mode: you&apos;ll be charged 50 cents for the whole order and nothing is printed.</p> : null}
        </>
      ) : error ? (
        <p className="text-red-700">{error}</p>
      ) : quote?.problem ? (
        <p className="text-red-700">{CHECKOUT_ERROR_TEXT[quote.problem] ?? "This order can't be priced. Check the number of cards."}</p>
      ) : (
        <Loader2 className="size-4 animate-spin text-zinc-400" aria-label="Getting a price" />
      )}
    </div>
  );
}

/** The hand-out pack of a mixed order: its own status, and tracking once it ships. */
export function PackLine({ pack }: { pack: PrintPackView }) {
  return (
    <p className="text-zinc-700">
      Cards to hand out: {pack.quantity} ({pack.packs} pack{pack.packs === 1 ? "" : "s"}) to {pack.shipTo?.name ?? "you"} ·{" "}
      {ORDER_STATE_TEXT[pack.state] ?? pack.state} · to the printer {shortDay(pack.sendDate)}
      {pack.trackingUrl ? (
        <>
          {" · "}
          <a className="underline" href={pack.trackingUrl} target="_blank" rel="noreferrer">
            Track the box
          </a>
        </>
      ) : null}
    </p>
  );
}

export { EMPTY_ADDRESS };

/** "Save for later": the choices are kept on the server until the host comes back (any device), orders, or starts over. */
export function SaveForLater({
  savedAt,
  restored,
  failed,
  onSave,
  onStartOver,
}: {
  savedAt: string | null;
  /** The form opened with choices saved earlier. */
  restored: boolean;
  /** The save failed (offline, server error). */
  failed: boolean;
  onSave: () => void;
  onStartOver: () => void;
}) {
  const when = savedAt ? new Date(savedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={onSave}>
          <Bookmark className="size-4" />
          Save for later
        </Button>
        {savedAt ? (
          <Button type="button" variant="ghost" className="min-h-11 rounded-full text-zinc-700" onClick={onStartOver}>
            Start over
          </Button>
        ) : null}
      </div>
      {failed ? (
        <p className="text-amber-900" role="status">
          Couldn&apos;t save your choices. Please try again.
        </p>
      ) : savedAt ? (
        <p className="text-emerald-800" role="status">
          {restored ? `Picked up where you left off (saved ${when}).` : `Saved ${when}. Pick it up any time, on any device.`}
        </p>
      ) : null}
      <p className="text-xs text-zinc-600">Nothing is ordered or charged until you pay.</p>
    </div>
  );
}
