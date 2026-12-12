// Sign-up attribution (first touch): the utm_* tags of the link that brought
// this browser to the site, kept 30 days in localStorage and sent with the
// sign-up (POST /auth/register); the API cleans and stores them
// (api/src/lib/attribution.ts). Pure parts tested; storage never throws.

export type Utm = { utm_source: string; utm_medium?: string; utm_campaign?: string };

const KEY = "rv-utm";
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** The tags in a URL's query, or null without a utm_source. */
export function utmFromSearch(search: string): Utm | null {
  const q = new URLSearchParams(search);
  const source = q.get("utm_source")?.trim();
  if (!source) return null;
  const out: Utm = { utm_source: source.slice(0, 64) };
  const medium = q.get("utm_medium")?.trim();
  const campaign = q.get("utm_campaign")?.trim();
  if (medium) out.utm_medium = medium.slice(0, 64);
  if (campaign) out.utm_campaign = campaign.slice(0, 64);
  return out;
}

/** First touch wins: keep what is stored unless it is older than 30 days. */
export function nextStored(stored: { utm: Utm; at: number } | null, found: Utm | null, now: number): { utm: Utm; at: number } | null {
  if (stored && now - stored.at < KEEP_MS) return stored;
  if (found) return { utm: found, at: now };
  return stored && now - stored.at < KEEP_MS ? stored : null;
}

function read(): { utm: Utm; at: number } | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { utm?: Utm; at?: number };
    return v?.utm?.utm_source && typeof v.at === "number" ? { utm: v.utm, at: v.at } : null;
  } catch {
    return null;
  }
}

/** On every page load: remember the tags of the first tagged visit. */
export function captureUtm(): void {
  try {
    const stored = read();
    const next = nextStored(stored, utmFromSearch(window.location.search), Date.now());
    if (next && next !== stored) window.localStorage.setItem(KEY, JSON.stringify(next));
    if (!next && stored) window.localStorage.removeItem(KEY);
  } catch {
    // private mode: no attribution, nothing breaks
  }
}

/** The stored tags for the sign-up body ({} when none). */
export function storedUtm(): Partial<Utm> {
  const s = read();
  return s && Date.now() - s.at < KEEP_MS ? s.utm : {};
}
