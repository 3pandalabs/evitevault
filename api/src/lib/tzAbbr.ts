// Timezone abbreviations ("IST", "EST", "EDT", "BST") for event times.
//
// Intl's `timeZoneName: "short"` only gives a real abbreviation for US zones;
// everywhere else it falls back to a raw offset ("GMT+5:30"), which guests
// don't recognise. So: a small table for the zones our hosts actually use,
// then Intl's en-US short name when it is a real abbreviation, then the plain
// English long name ("Gulf Standard Time") — never a bare GMT± offset.
// Kept in step with web/src/lib/tzAbbr.ts (same table, same rules).

// [standard, daylight]; one entry = no daylight saving.
const ABBR: Record<string, [string, string?]> = {
  "Asia/Kolkata": ["IST"],
  "Asia/Calcutta": ["IST"],
  "Europe/London": ["GMT", "BST"],
  "Europe/Dublin": ["GMT", "IST"],
  "Europe/Lisbon": ["WET", "WEST"],
  "Europe/Amsterdam": ["CET", "CEST"],
  "Europe/Berlin": ["CET", "CEST"],
  "Europe/Brussels": ["CET", "CEST"],
  "Europe/Copenhagen": ["CET", "CEST"],
  "Europe/Madrid": ["CET", "CEST"],
  "Europe/Oslo": ["CET", "CEST"],
  "Europe/Paris": ["CET", "CEST"],
  "Europe/Prague": ["CET", "CEST"],
  "Europe/Rome": ["CET", "CEST"],
  "Europe/Stockholm": ["CET", "CEST"],
  "Europe/Vienna": ["CET", "CEST"],
  "Europe/Warsaw": ["CET", "CEST"],
  "Europe/Zurich": ["CET", "CEST"],
  "Europe/Athens": ["EET", "EEST"],
  "Europe/Bucharest": ["EET", "EEST"],
  "Europe/Helsinki": ["EET", "EEST"],
  "Europe/Kiev": ["EET", "EEST"],
  "Europe/Kyiv": ["EET", "EEST"],
  "Asia/Dubai": ["GST"],
  "Asia/Muscat": ["GST"],
  "Asia/Qatar": ["AST"],
  "Asia/Riyadh": ["AST"],
  "Asia/Karachi": ["PKT"],
  "Asia/Kathmandu": ["NPT"],
  "Asia/Katmandu": ["NPT"],
  "Asia/Singapore": ["SGT"],
  "Asia/Kuala_Lumpur": ["MYT"],
  "Asia/Hong_Kong": ["HKT"],
  "Asia/Tokyo": ["JST"],
  "Asia/Seoul": ["KST"],
  "Australia/Sydney": ["AEST", "AEDT"],
  "Australia/Melbourne": ["AEST", "AEDT"],
  "Australia/Canberra": ["AEST", "AEDT"],
  "Australia/Hobart": ["AEST", "AEDT"],
  "Australia/Brisbane": ["AEST"],
  "Australia/Adelaide": ["ACST", "ACDT"],
  "Australia/Darwin": ["ACST"],
  "Australia/Perth": ["AWST"],
  "Pacific/Auckland": ["NZST", "NZDT"],
  "Africa/Johannesburg": ["SAST"],
  "Africa/Lagos": ["WAT"],
  "Africa/Nairobi": ["EAT"],
  "America/St_Johns": ["NST", "NDT"],
  "America/Halifax": ["AST", "ADT"],
};

function part(at: Date, timeZone: string, locale: string, style: "short" | "long"): string | undefined {
  try {
    return new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: style })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value;
  } catch {
    return undefined;
  }
}

/** "IST", "EST" / "EDT", "BST", "AEDT" — the zone's abbreviation at `at`. */
export function timeZoneAbbr(at: Date, timeZone: string): string {
  const long = part(at, timeZone, "en-GB", "long");
  const entry = ABBR[timeZone];
  if (entry) {
    const daylight = !!long && /summer|daylight/i.test(long);
    return (daylight && entry[1]) || entry[0];
  }
  // US/Canada zones: en-US short is already "EST", "PDT", "AKST", "HST".
  const short = part(at, timeZone, "en-US", "short");
  if (short && /^[A-Z]{2,5}$/.test(short)) return short;
  if (timeZone === "UTC" || timeZone === "Etc/UTC") return "UTC";
  return long ?? short ?? timeZone;
}
