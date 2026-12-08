// Holiday cards: the host's address book in the browser. Pure helpers for
// /dashboard/contacts and the "Mail as printed cards" picker. Tested in
// contacts.test.ts. The API (api/src/lib/print/contacts.ts) is the real check.

import type { Contact, ContactInput } from "./api/host";
import type { ImportRow } from "./guestImport";

/** CSV rows (lib/guestImport buildImport, Google Contacts understood) as contacts to add. */
export function importRowsToContacts(rows: readonly ImportRow[]): ContactInput[] {
  return rows.map((r) => ({
    name: r.name,
    email: r.email,
    ...(r.addressLine1
      ? {
          addressLine1: r.addressLine1,
          addressLine2: r.addressLine2 ?? null,
          city: r.city ?? null,
          region: r.region ?? null,
          postalCode: r.postalCode ?? null,
          country: "US",
        }
      : {}),
  }));
}

/** Case-insensitive search over name, email, city, state and ZIP. */
export function searchContacts<T extends Pick<Contact, "name" | "email" | "city" | "region" | "postalCode">>(list: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...list];
  return list.filter((c) => [c.name, c.email, c.city, c.region, c.postalCode].some((v) => (v ?? "").toLowerCase().includes(q)));
}

export const CONTACT_ERROR_TEXT: Record<string, string> = {
  name_required: "Add a name.",
  bad_email: "That email doesn't look right.",
  address_incomplete: "Fill in street, city, state and ZIP, or leave them all empty.",
  invalid_state: "Use the 2-letter state code, like NY.",
  invalid_zip: "ZIP should be 5 digits (or ZIP+4).",
  unsupported_country: "Only US addresses for now.",
  duplicate: "You already have someone with that name at that ZIP.",
  conflict: "You already have someone with that name at that ZIP.",
  contact_limit: "Your address book is full.",
};

/** "Added 12, skipped 3 (already in your contacts or incomplete)." */
export function addedSummary(r: { added: number; skipped: number; overLimit: number }): string {
  const parts = [`Added ${r.added} contact${r.added === 1 ? "" : "s"}`];
  if (r.skipped) parts.push(`skipped ${r.skipped} (already in your contacts or incomplete)`);
  if (r.overLimit) parts.push(`${r.overLimit} over the address book limit`);
  return `${parts.join(", ")}.`;
}
