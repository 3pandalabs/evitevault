// Pure helpers for the signed-in "party studio" (2026-11-28): the playful
// countdown on each event card, guest initials for the avatar stack, and the
// home hero's personality line. Kept free of React so they are unit tested.

const DAY = 86_400_000;

export type CountdownTone = "now" | "soon" | "near" | "far" | "past";

/** The calendar date of `t` in `tz` as a UTC midnight timestamp, so two of them subtract to whole days. */
function dayIndex(t: number, tz: string): number {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(t);
  } catch {
    parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(t);
  }
  const get = (k: string) => Number(parts.find((p) => p.type === k)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

function hourIn(t: number, tz: string): number {
  try {
    return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(t));
  } catch {
    return new Date(t).getHours();
  }
}

/**
 * "Tonight!", "Tomorrow!", "In 9 days", "In 3 weeks"... Counted in the
 * event's own time zone, so a party at 8pm in New York is "tonight" for the
 * host there whatever the server clock says.
 */
export function countdown(
  ev: { startsAt: string; endsAt: string | null; timezone: string },
  now: number,
): { text: string; tone: CountdownTone } {
  const start = new Date(ev.startsAt).getTime();
  const end = ev.endsAt ? new Date(ev.endsAt).getTime() : start + 3 * 3600_000;
  if (now > end) return { text: "That was fun", tone: "past" };
  if (now >= start) return { text: "Happening now!", tone: "now" };
  const days = Math.round((dayIndex(start, ev.timezone) - dayIndex(now, ev.timezone)) / DAY);
  if (days <= 0) return hourIn(start, ev.timezone) >= 17 ? { text: "Tonight!", tone: "now" } : { text: "Today!", tone: "now" };
  if (days === 1) return { text: "Tomorrow!", tone: "soon" };
  if (days <= 7) return { text: `In ${days} days`, tone: "near" };
  if (days < 14) return { text: `In ${days} days`, tone: "far" };
  if (days < 60) return { text: `In ${Math.round(days / 7)} weeks`, tone: "far" };
  return { text: `In ${Math.round(days / 30)} months`, tone: "far" };
}

/** "Meera Iyer" -> "MI", "priya" -> "P". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0][0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** A stable small integer from a string (picks a fallback colour per card). */
export function hashIndex(s: string, mod: number): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) % mod;
}

type HeroEvent = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  pending: number;
  newResponses: number;
};

export type HeroLine = {
  line: string;
  /** The event the line is about, for a "Go to it" button. */
  eventId?: string;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The home hero's personality line: about the freshest news first (new
 * replies), then the next party, then a draft waiting to go out, then a nudge.
 */
export function heroLine(
  { upcoming, drafts, pastCount, greetingsCount }: {
    upcoming: HeroEvent[];
    drafts: HeroEvent[];
    pastCount: number;
    greetingsCount: number;
  },
  now: number,
): HeroLine {
  const all = [...upcoming, ...drafts];
  const fresh = [...all].sort((a, b) => b.newResponses - a.newResponses)[0];
  if (fresh && fresh.newResponses > 0) {
    return {
      line: `Ooh, ${plural(fresh.newResponses, "new reply", "new replies")} just landed for ${fresh.title}!`,
      eventId: fresh.id,
    };
  }
  const next = [...upcoming].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())[0];
  if (next) {
    const c = countdown(next, now);
    if (c.tone === "now") return { line: `${next.title} is on: ${c.text.toLowerCase()} Get the balloons ready.`, eventId: next.id };
    if (c.tone === "soon") return { line: `${next.title} is tomorrow! Last call for replies.`, eventId: next.id };
    const waiting = next.pending > 0 ? ` ${plural(next.pending, "guest is", "guests are")} still to reply.` : " Everyone has replied.";
    return { line: `Next up: ${next.title}, ${c.text.toLowerCase()}.${waiting}`, eventId: next.id };
  }
  if (drafts[0]) {
    return { line: `${drafts[0].title} is still a draft. Publish it and let the RSVPs roll in.`, eventId: drafts[0].id };
  }
  if (pastCount > 0) return { line: "All quiet on the party front. Planning the next one?" };
  if (greetingsCount > 0) return { line: "Your cards look lovely. Fancy throwing a party next?" };
  return { line: "Your studio is ready. Let's make something worth celebrating." };
}
