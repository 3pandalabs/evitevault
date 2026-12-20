// "Send money too" on Quick greeting: the sender pays the recipient DIRECTLY in
// Venmo / Cash App / PayPal. We only build a prefilled link to the recipient's
// public handle — RsvpVault never touches, holds or sees the money (unlike the
// Stripe cash-gift flow, which stays event-only). Handle rules mirror the API's
// chip-in links (api/src/lib/features/links.ts).

export type MoneyApp = "venmo" | "cashapp" | "paypal";

// `home` opens the app / site's send screen for the "pay their phone or email"
// path (no handle needed: the app itself invites a recipient who isn't on it).
export const MONEY_APPS: { id: MoneyApp; label: string; placeholder: string; home: string }[] = [
  { id: "venmo", label: "Venmo", placeholder: "@their-venmo", home: "https://venmo.com/" },
  { id: "cashapp", label: "Cash App", placeholder: "$theircashtag", home: "https://cash.app/" },
  { id: "paypal", label: "PayPal", placeholder: "paypal.me/them", home: "https://www.paypal.com/myaccount/transfer/homepage/pay" },
];

/** A phone number (10-15 digits) or an email address, tidied; null if neither. */
export function parseContact(raw: string): string | null {
  const s = raw.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return s.toLowerCase();
  const digits = s.replace(/[^\d+]/g, "");
  const n = digits.replace(/\D/g, "").length;
  return n >= 10 && n <= 15 && /^\+?\d+$/.test(digits) ? digits : null;
}

/** Shagun-style amounts (ending in 1) first; any whole amount 1–2000 works. */
export const MONEY_AMOUNTS = [11, 21, 51, 101];

const RE: Record<MoneyApp, RegExp> = {
  venmo: /^[A-Za-z0-9_-]{5,30}$/,
  cashapp: /^[A-Za-z][A-Za-z0-9_]{0,20}$/,
  paypal: /^[A-Za-z0-9]{1,20}$/,
};

/** "@meera", "$meera", "venmo.com/u/meera", "paypal.me/meera" -> bare handle, or null. */
export function normaliseHandle(app: MoneyApp, raw: string | null | undefined): string | null {
  let s = (raw ?? "").trim();
  if (!s) return null;
  s = s.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  if (app === "venmo") s = s.replace(/^venmo\.com\/(u\/)?/i, "").replace(/^@/, "");
  if (app === "cashapp") s = s.replace(/^cash\.app\//i, "").replace(/^\$/, "");
  if (app === "paypal") s = s.replace(/^paypal\.me\//i, "");
  s = s.replace(/\/$/, "");
  return RE[app].test(s) ? s : null;
}

/** A whole-dollar amount 1–2000, or null. */
export function parseAmount(raw: string | number): number | null {
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[$,\s]/g, ""));
  return Number.isInteger(n) && n >= 1 && n <= 2000 ? n : null;
}

/** The prefilled pay link (opens the app on a phone, the website elsewhere), or null if invalid. */
export function payLink(app: MoneyApp, rawHandle: string, rawAmount: string | number, note: string): string | null {
  const h = normaliseHandle(app, rawHandle);
  const amount = parseAmount(rawAmount);
  if (!h || amount === null) return null;
  const n = note.trim().slice(0, 60);
  if (app === "venmo") {
    const q = new URLSearchParams({ txn: "pay", amount: String(amount) });
    if (n) q.set("note", n);
    return `https://venmo.com/${encodeURIComponent(h)}?${q.toString()}`;
  }
  if (app === "cashapp") return `https://cash.app/$${encodeURIComponent(h)}/${amount}`;
  return `https://paypal.me/${encodeURIComponent(h)}/${amount}USD`;
}
