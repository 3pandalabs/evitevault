// Holiday cards: the host's personal address book (`contacts`, migration 0027).
// Pure rules, tested in contacts.test.ts: validation (the same US address
// rules as guests, lib/print/address.ts), the dedupe key that mirrors the
// unique index uq_contacts_host_name_zip, copying guests into contacts, and the
// print order items made from contacts.
//
// Privacy: contacts are host-only. /me/contacts returns them to their owner
// and nothing else ever does.

import { z } from "zod";
import { addressFieldsSchema, fromBody, guestAddressColumns, normalizeUsAddress, type AddressProblem } from "./address.js";
import { splitGuestsByAddress, type GuestAddressRow, type ReadyGuest } from "./orderPolicy.js";

export const MAX_CONTACTS = 2000;
export const MAX_CONTACTS_PER_ADD = 500;

export const contactInputSchema = z.object({
  name: z.string().max(200),
  email: z.string().max(320).nullish(),
  ...addressFieldsSchema,
});
export type ContactInput = z.infer<typeof contactInputSchema>;

export type ContactProblem = AddressProblem | "name_required" | "bad_email";

/** The columns a contact row stores (address cleared = all null). */
export type ContactValues = {
  name: string;
  email: string | null;
} & ReturnType<typeof guestAddressColumns>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Tidies one contact: a name (spaces collapsed), an optional email
 * (lower-cased, checked), and an address that is all blank or a complete US
 * address. Any address change clears the verification columns.
 */
export function normalizeContact(input: ContactInput): { ok: true; value: ContactValues } | { ok: false; error: ContactProblem } {
  const name = (input.name ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!name) return { ok: false, error: "name_required" };
  const rawEmail = (input.email ?? "").trim().toLowerCase();
  if (rawEmail && !EMAIL.test(rawEmail)) return { ok: false, error: "bad_email" };
  const a = normalizeUsAddress(fromBody(input));
  if (!a.ok) return { ok: false, error: a.error };
  return { ok: true, value: { name, email: rawEmail || null, ...guestAddressColumns(a.address) } };
}

/** The dedupe key: case-insensitive name + ZIP (no ZIP = ""), as the unique index. */
export function contactKey(name: string, postalCode: string | null | undefined): string {
  return `${name.toLowerCase()}|${postalCode ?? ""}`;
}

/**
 * Validates and dedupes a batch against the host's existing contacts and
 * itself. Bad rows and duplicates are skipped with their index and reason,
 * never fatal for the rest.
 */
export function prepareContacts(
  inputs: readonly ContactInput[],
  existing: Iterable<{ name: string; postalCode: string | null }>,
): { rows: ContactValues[]; skipped: { index: number; reason: ContactProblem | "duplicate" }[] } {
  const seen = new Set<string>();
  for (const e of existing) seen.add(contactKey(e.name, e.postalCode));
  const rows: ContactValues[] = [];
  const skipped: { index: number; reason: ContactProblem | "duplicate" }[] = [];
  inputs.forEach((input, index) => {
    const r = normalizeContact(input);
    if (!r.ok) return skipped.push({ index, reason: r.error });
    const key = contactKey(r.value.name, r.value.postalCode);
    if (seen.has(key)) return skipped.push({ index, reason: "duplicate" });
    seen.add(key);
    rows.push(r.value);
  });
  return { rows, skipped };
}

type GuestRow = {
  name: string;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
};

/**
 * "Add guests from an event": only guests with a complete US address become
 * contacts (the point of the address book is mailing). Their email comes too.
 */
export function contactsFromGuests(rows: readonly GuestRow[]): ContactInput[] {
  const out: ContactInput[] = [];
  for (const g of rows) {
    const a = normalizeUsAddress({
      line1: g.addressLine1,
      line2: g.addressLine2,
      city: g.city,
      region: g.region,
      postalCode: g.postalCode,
      country: g.country,
    });
    if (!a.ok || !a.address) continue;
    out.push({
      name: g.name,
      email: g.email,
      addressLine1: a.address.line1,
      addressLine2: a.address.line2,
      city: a.address.city,
      region: a.address.region,
      postalCode: a.address.postalCode,
      country: a.address.country,
    });
  }
  return out;
}

/**
 * Which contacts can be mailed: the same split as guests (ready / missing /
 * undeliverable), optionally narrowed to the ids the host picked. Contacts
 * have no RSVP, so nobody is left out for declining.
 */
export function splitContacts(
  rows: readonly Omit<GuestAddressRow, "rsvpStatus">[],
  wanted?: readonly string[] | null,
): ReturnType<typeof splitGuestsByAddress> {
  const pick = wanted ? new Set(wanted) : null;
  return splitGuestsByAddress(rows.filter((r) => !pick || pick.has(r.id)));
}

/** print_order_items rows for a mail-to-each-contact order (address snapshots). */
export function contactOrderItems(orderId: string, ready: readonly ReadyGuest[]) {
  return ready.map((c) => ({
    orderId,
    contactId: c.id,
    guestId: null,
    name: c.name,
    line1: c.address.line1,
    line2: c.address.line2,
    city: c.address.city,
    region: c.address.region,
    postalCode: c.address.postalCode,
    country: c.address.country,
  }));
}

/** The host's view of a contact (their own data; never shown to anyone else). */
export function contactView(c: {
  id: string;
  name: string;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  addressVerifiedAt: Date | null;
  addressDeliverable: boolean | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    addressLine1: c.addressLine1,
    addressLine2: c.addressLine2,
    city: c.city,
    region: c.region,
    postalCode: c.postalCode,
    country: c.addressLine1 ? c.country : null,
    hasAddress: Boolean(c.addressLine1 && c.city && c.region && c.postalCode),
    addressVerifiedAt: c.addressVerifiedAt,
    addressDeliverable: c.addressDeliverable,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}
