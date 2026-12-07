// Mailing addresses for printed cards. Mirrors api/src/lib/print/address.ts
// (the API is the real check); the browser uses it to tidy CSV imports and to
// say what is wrong before saving. US only. Tested in mailingAddress.test.ts.

export type AddressInput = {
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
};

export type UsAddress = {
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  region: string;
  postalCode: string;
  country: "US";
};

export type AddressProblem = "address_incomplete" | "invalid_state" | "invalid_zip" | "unsupported_country";

const STATES: Record<string, string> = {
  AL: "alabama", AK: "alaska", AZ: "arizona", AR: "arkansas", CA: "california", CO: "colorado",
  CT: "connecticut", DE: "delaware", FL: "florida", GA: "georgia", HI: "hawaii", ID: "idaho",
  IL: "illinois", IN: "indiana", IA: "iowa", KS: "kansas", KY: "kentucky", LA: "louisiana",
  ME: "maine", MD: "maryland", MA: "massachusetts", MI: "michigan", MN: "minnesota",
  MS: "mississippi", MO: "missouri", MT: "montana", NE: "nebraska", NV: "nevada",
  NH: "new hampshire", NJ: "new jersey", NM: "new mexico", NY: "new york", NC: "north carolina",
  ND: "north dakota", OH: "ohio", OK: "oklahoma", OR: "oregon", PA: "pennsylvania",
  RI: "rhode island", SC: "south carolina", SD: "south dakota", TN: "tennessee", TX: "texas",
  UT: "utah", VT: "vermont", VA: "virginia", WA: "washington", WV: "west virginia",
  WI: "wisconsin", WY: "wyoming", DC: "district of columbia", PR: "puerto rico", GU: "guam",
  VI: "virgin islands", AS: "american samoa", MP: "northern mariana islands",
  AA: "armed forces americas", AE: "armed forces europe", AP: "armed forces pacific",
};
const BY_NAME = new Map(Object.entries(STATES).map(([code, name]) => [name, code]));

export const US_STATE_CODES = Object.keys(STATES);

const US_NAMES = new Set(["", "us", "usa", "u s", "u s a", "united states", "united states of america", "america"]);

const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();

/** "CA", "ca" or "California" → "CA"; anything else → null. */
export function stateCode(v: string | null | undefined): string | null {
  const s = clean(v);
  if (/^[A-Za-z]{2}$/.test(s) && STATES[s.toUpperCase()]) return s.toUpperCase();
  return BY_NAME.get(s.toLowerCase().replace(/\./g, "")) ?? null;
}

export function isBlankAddress(a: AddressInput): boolean {
  return !clean(a.addressLine1) && !clean(a.addressLine2) && !clean(a.city) && !clean(a.region) && !clean(a.postalCode);
}

/** All blank → null; complete → tidied; otherwise the problem. Same rules as the API. */
export function normalizeUsAddress(
  a: AddressInput,
): { ok: true; address: UsAddress | null } | { ok: false; error: AddressProblem } {
  if (isBlankAddress(a)) return { ok: true, address: null };
  const country = clean(a.country).toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (!US_NAMES.has(country)) return { ok: false, error: "unsupported_country" };
  const line1 = clean(a.addressLine1);
  const city = clean(a.city);
  const rawRegion = clean(a.region);
  const zip = clean(a.postalCode).replace(/\s/g, "");
  if (!line1 || !city || !rawRegion || !zip) return { ok: false, error: "address_incomplete" };
  const region = stateCode(rawRegion);
  if (!region) return { ok: false, error: "invalid_state" };
  const m = /^(\d{5})(?:-?(\d{4}))?$/.exec(zip);
  if (!m) return { ok: false, error: "invalid_zip" };
  return {
    ok: true,
    address: {
      addressLine1: line1,
      addressLine2: clean(a.addressLine2) || null,
      city,
      region,
      postalCode: m[2] ? `${m[1]}-${m[2]}` : m[1],
      country: "US",
    },
  };
}

export const ADDRESS_PROBLEM_TEXT: Record<AddressProblem | "name_required", string> = {
  address_incomplete: "Fill in street, city, state and ZIP, or leave them all empty.",
  invalid_state: "Use the 2-letter state code, like NY.",
  invalid_zip: "ZIP should be 5 digits (or ZIP+4).",
  unsupported_country: "Only US addresses for now.",
  name_required: "Add the name to mail it to.",
};

/** One line for a list: "1 Main St, Springfield, IL 62701". */
export function formatAddress(a: AddressInput): string {
  return [clean(a.addressLine1), clean(a.addressLine2), clean(a.city), [clean(a.region), clean(a.postalCode)].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
}
