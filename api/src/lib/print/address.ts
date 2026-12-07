// Postal addresses for printed cards (infra/plans/printed-cards.md, PR 1).
// Pure, tested in address.test.ts. US only for now: a country other than "US"
// is refused rather than stored half-checked.
//
// Privacy: these fields are host-only. They come back from the host guest
// routes and the host CSV export, never from a public route.

import { z } from "zod";

export type AddressFields = {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
};

export type UsAddress = {
  line1: string;
  line2: string | null;
  city: string;
  region: string;
  postalCode: string;
  country: "US";
};

export type AddressProblem =
  | "address_incomplete"
  | "invalid_state"
  | "invalid_zip"
  | "unsupported_country";

// 50 states, DC, the inhabited territories and the military "states" (USPS).
export const US_STATES: ReadonlySet<string> = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS",
  "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY",
  "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV",
  "WI", "WY", "DC", "PR", "GU", "VI", "AS", "MP", "AA", "AE", "AP",
]);

const ZIP = /^(\d{5})(?:-?(\d{4}))?$/;

function clean(v: string | null | undefined): string {
  return (v ?? "").replace(/\s+/g, " ").trim();
}

/** True when the caller sent no address at all (every field blank). */
export function isBlankAddress(a: AddressFields): boolean {
  return !clean(a.line1) && !clean(a.line2) && !clean(a.city) && !clean(a.region) && !clean(a.postalCode);
}

/**
 * Tidies a US address: trims and collapses spaces, upper-cases the state,
 * writes a 9-digit ZIP as 12345-6789, defaults the country to US.
 * All fields blank = `address: null` (no address / clear it).
 * A partial or malformed address is an error, never stored half-filled.
 */
export function normalizeUsAddress(
  a: AddressFields,
): { ok: true; address: UsAddress | null } | { ok: false; error: AddressProblem } {
  if (isBlankAddress(a)) return { ok: true, address: null };
  const country = clean(a.country).toUpperCase() || "US";
  if (country !== "US" && country !== "USA") return { ok: false, error: "unsupported_country" };

  const line1 = clean(a.line1);
  const city = clean(a.city);
  const region = clean(a.region).toUpperCase();
  const postal = clean(a.postalCode).replace(/\s/g, "");
  if (!line1 || !city || !region || !postal) return { ok: false, error: "address_incomplete" };
  if (!US_STATES.has(region)) return { ok: false, error: "invalid_state" };
  const m = ZIP.exec(postal);
  if (!m) return { ok: false, error: "invalid_zip" };

  return {
    ok: true,
    address: {
      line1,
      line2: clean(a.line2) || null,
      city,
      region,
      postalCode: m[2] ? `${m[1]}-${m[2]}` : m[1],
      country: "US",
    },
  };
}

/** Whether a stored address has everything a mail piece needs. */
export function isCompleteAddress(a: AddressFields | null | undefined): boolean {
  if (!a) return false;
  const r = normalizeUsAddress(a);
  return r.ok && r.address !== null;
}

/** Guest row columns for a normalized address (null clears them all). */
export function guestAddressColumns(address: UsAddress | null) {
  return {
    addressLine1: address?.line1 ?? null,
    addressLine2: address?.line2 ?? null,
    city: address?.city ?? null,
    region: address?.region ?? null,
    postalCode: address?.postalCode ?? null,
    country: address?.country ?? null,
    // Any change invalidates an earlier deliverability check.
    addressVerifiedAt: null,
    addressDeliverable: null,
  };
}

// Request shape shared by the host and guest routes. Format checks only; the
// completeness rule is normalizeUsAddress, so its error is specific.
export const addressFieldsSchema = {
  addressLine1: z.string().max(200).nullish(),
  addressLine2: z.string().max(200).nullish(),
  city: z.string().max(100).nullish(),
  region: z
    .string()
    .max(2)
    .regex(/^([A-Za-z]{2})?$/, "2-letter state")
    .nullish(),
  postalCode: z
    .string()
    .max(10)
    .regex(/^(\d{5}(-?\d{4})?)?$/, "5 or 9 digit ZIP")
    .nullish(),
  country: z
    .string()
    .max(3)
    .regex(/^(US|USA)?$/i, "US only")
    .nullish(),
};

export type AddressBody = {
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
};

export const ADDRESS_KEYS = ["addressLine1", "addressLine2", "city", "region", "postalCode", "country"] as const;

/** Whether a request mentions any address field (a PATCH that should touch it). */
export function mentionsAddress(body: AddressBody): boolean {
  return ADDRESS_KEYS.some((k) => body[k] !== undefined);
}

export function fromBody(body: AddressBody): AddressFields {
  return {
    line1: body.addressLine1,
    line2: body.addressLine2,
    city: body.city,
    region: body.region,
    postalCode: body.postalCode,
    country: body.country,
  };
}
