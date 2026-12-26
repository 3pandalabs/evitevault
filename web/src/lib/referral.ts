// Ambassador referral codes (?ref=CODE on any page). The code is kept
// first-party, a cookie plus localStorage for 30 days, and sent with the
// sign-up (POST /auth/register); the API stores it on the account
// (api/src/lib/referrals). The FIRST code seen wins: a stored, unexpired code
// is never overwritten. The person signing up never gets a reward (Google Play
// bans incentivised installs); the code only credits whoever shared the link.
//
// The Android app (TWA) shares Chrome's storage for this origin, so a code
// saved while browsing in Chrome carries into the app, and ?ref= on the TWA
// start URL is read the same way (this runs on every page, /dashboard too).
//
// Pure parts tested in referral.test.ts; storage never throws.

export const REF_KEY = "rv-ref";
export const REF_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const DEVICE_KEY = "rv-device";
const CLICK_URL = "https://counts.3pandalabs.com/ref/click";
const HOST = "rsvpvault.3pandalabs.com";
const CODE_RE = /^[A-Z0-9]{3,16}$/;

export type StoredRef = { code: string; at: number };

/** A code as found in a link: uppercased, A-Z0-9, 3-16 long; else null. */
export function cleanCode(v: string | null | undefined): string | null {
  if (!v) return null;
  const c = v.trim().toUpperCase();
  return CODE_RE.test(c) ? c : null;
}

export function refFromSearch(search: string): string | null {
  return cleanCode(new URLSearchParams(search).get("ref"));
}

export function isFresh(s: StoredRef | null, now: number): s is StoredRef {
  return !!s && now - s.at < REF_KEEP_MS && now >= s.at - 60_000;
}

/** First code wins: keep an unexpired stored code; else take the link's code. */
export function nextRef(stored: StoredRef | null, found: string | null, now: number): StoredRef | null {
  if (isFresh(stored, now)) return stored;
  if (found) return { code: found, at: now };
  return null;
}

export function parseStored(raw: string | null | undefined): StoredRef | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { code?: unknown; at?: unknown };
    const code = typeof v.code === "string" ? cleanCode(v.code) : null;
    return code && typeof v.at === "number" ? { code, at: v.at } : null;
  } catch {
    return null;
  }
}

/** The cookie value format: CODE.timestamp (both safe in a cookie). */
export function parseCookie(cookie: string): StoredRef | null {
  const m = /(?:^|;\s*)rv_ref=([A-Za-z0-9]{3,16})\.(\d{10,16})(?:;|$)/.exec(cookie);
  if (!m) return null;
  const code = cleanCode(m[1]);
  return code ? { code, at: Number(m[2]) } : null;
}

/** The cookie text for a code; also set by the server in app/get/route.ts. */
export function refCookie(s: StoredRef, now: number, secure: boolean): string {
  const maxAge = Math.max(0, Math.floor((s.at + REF_KEEP_MS - now) / 1000));
  return `rv_ref=${s.code}.${s.at}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Older of the two stores wins (first touch), when both are fresh. */
export function pickStored(a: StoredRef | null, b: StoredRef | null, now: number): StoredRef | null {
  const fa = isFresh(a, now) ? a : null;
  const fb = isFresh(b, now) ? b : null;
  if (fa && fb) return fa.at <= fb.at ? fa : fb;
  return fa ?? fb;
}

/** Adds &referrer=ref%3DCODE to a Google Play link when a code is stored. */
export function withPlayReferrer(url: string, code: string | null): string {
  if (!code) return url;
  try {
    const u = new URL(url);
    if (u.hostname !== "play.google.com") return url;
    u.searchParams.set("referrer", `ref=${code}`);
    return u.toString();
  } catch {
    return url;
  }
}

// --- browser ---------------------------------------------------------------------

function readStored(now: number): StoredRef | null {
  let ls: StoredRef | null = null;
  let ck: StoredRef | null = null;
  try {
    ls = parseStored(window.localStorage.getItem(REF_KEY));
  } catch {
    /* storage blocked */
  }
  try {
    ck = parseCookie(document.cookie);
  } catch {
    /* cookies blocked */
  }
  return pickStored(ls, ck, now);
}

function writeStored(s: StoredRef): void {
  try {
    window.localStorage.setItem(REF_KEY, JSON.stringify(s));
  } catch {
    /* storage blocked: the cookie may still hold it */
  }
  try {
    document.cookie = refCookie(s, Date.now(), window.location.protocol === "https:");
  } catch {
    /* cookies blocked */
  }
}

/** One anonymous click count per visit per code (the counter stores no IP). */
function countClick(code: string): void {
  if (window.location.hostname !== HOST) return;
  try {
    const key = `rv-ref-click-${code}`;
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, "1");
  } catch {
    /* no sessionStorage: count anyway, once per page load */
  }
  try {
    // text/plain beacon: no preflight, fire-and-forget.
    const body = JSON.stringify({ app: "evitevault", code });
    if (!navigator.sendBeacon?.(CLICK_URL, body)) {
      void fetch(CLICK_URL, { method: "POST", body, mode: "no-cors", keepalive: true }).catch(() => {});
    }
  } catch {
    /* counting must never break a page */
  }
}

/** On every page load (AppSourceMarker): remember the first code, count the click. */
export function captureRef(): void {
  try {
    const now = Date.now();
    const found = refFromSearch(window.location.search);
    const stored = readStored(now);
    const next = nextRef(stored, found, now);
    // Written every time (same code, same date) so the cookie and
    // localStorage stay in step if one of them was cleared.
    if (next) writeStored(next);
    if (found) countClick(found);
  } catch {
    /* never breaks a page */
  }
}

/** The stored code for the sign-up body / Play links, or null. */
export function storedRef(): string | null {
  try {
    return readStored(Date.now())?.code ?? null;
  } catch {
    return null;
  }
}

/** A random first-party device id (localStorage), made once. Null if storage is blocked. */
export function deviceId(): string | null {
  try {
    let id = window.localStorage.getItem(DEVICE_KEY);
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      window.localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** Fields for POST /auth/register ({} when nothing is stored). */
export function signupRefFields(): { ref?: string; deviceId?: string } {
  const ref = storedRef();
  const dev = deviceId();
  return { ...(ref ? { ref } : {}), ...(dev ? { deviceId: dev } : {}) };
}
