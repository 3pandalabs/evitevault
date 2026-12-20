import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { timeZoneAbbr } from "./tzAbbr";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// The event's own timezone, not the viewer's. An invitation that says "7pm"
// must say 7pm to everyone — a guest in another country seeing their local
// equivalent is how people miss events. The .ics download is where the
// conversion correctly happens.
export function formatEventDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  }).format(new Date(iso));
}

// en-US, not the en-GB used for dates above, purely for the clock format: both
// support hour12, but en-GB renders lowercase "7:00 pm" where en-US gives the
// uppercase "7:00 PM" an invitation wants. Dates stay en-GB for day-before-month.
export function formatEventTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone,
  }).format(new Date(iso));
}

/**
 * "IST", "EST" / "EDT", "BST": the abbreviation guests recognise, never a raw
 * "GMT+5:30" offset. See lib/tzAbbr for the table and fallbacks.
 */
export function formatTimeZoneLabel(iso: string, timeZone: string): string {
  return timeZoneAbbr(new Date(iso), timeZone);
}

/**
 * "2 Aug, 7:14 PM" — a compact stamp for something that *happened*, such as an
 * RSVP arriving, as opposed to the event's own date.
 *
 * Rendered in the event's timezone for the same reason every other time on the
 * page is: a host reading "replied at 7:14 PM" next to "starts at 7:00 PM"
 * should be reading off one clock, not two. The year is omitted — these are
 * always recent relative to the event they belong to.
 */
export function formatTimestamp(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone,
  })
    .format(new Date(iso))
    // en-GB gives "2 Aug at 7:14 pm"; the comma reads better in a table cell
    // and the uppercase meridiem matches formatEventTime.
    .replace(" at ", ", ")
    .replace(/\b(am|pm)\b/, (m) => m.toUpperCase());
}

export function formatRelative(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  const days = Math.round(diffMs / 86_400_000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (Math.abs(days) < 1) {
    return rtf.format(Math.round(diffMs / 3_600_000), "hour");
  }
  return rtf.format(days, "day");
}
