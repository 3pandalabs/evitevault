// Android app: payments on the website only (org decision 2026-11-26, same
// rule as SpendVault / AdVault web/src/lib/appPayments.ts). The Android app
// is a Bubblewrap TWA wrapping this site (android/), and Google Play's rules
// make an in-app Stripe payment, or a link out to one, need Google's external
// offers program. So inside the app, paid things (printed cards) show NO
// button, price or link: just APP_PAYMENTS_MESSAGE.
//
// Pure helpers take their inputs so vitest can test them without a browser;
// the browser wrappers read window/document.

import { useSyncExternalStore } from "react";

export const ANDROID_APP_PACKAGE = "com.threepandalabs.rsvpvault";
const REFERRER_PREFIX = `android-app://${ANDROID_APP_PACKAGE}`;
const STORAGE_KEY = "rsvpvault.inAndroidApp";

/** Plain text on purpose: no link, no web address (that counts as steering too). */
export const APP_PAYMENTS_MESSAGE = "Ordering isn't available in the app.";

export type AppSignals = {
  referrer?: string | null;
  search?: string | null;
  standalone?: boolean;
  userAgent?: string | null;
  /** What this session already decided ("1" = in the app). */
  remembered?: string | null;
};

/**
 * Is this page running inside the RsvpVault Android app?
 *  1. a previous page in this session already said so
 *  2. document.referrer starts with android-app://com.threepandalabs.rsvpvault
 *     (what a TWA sends on launch; lost on in-app navigation, hence 1.)
 *  3. ?source=twa (if the TWA start URL ever carries it)
 *  4. fallback: display-mode standalone AND an Android user agent (an
 *     installed PWA on Android is treated the same: no payments there either)
 */
export function detectAndroidApp(s: AppSignals): boolean {
  if (s.remembered === "1") return true;
  if ((s.referrer ?? "").startsWith(REFERRER_PREFIX)) return true;
  try {
    if (new URLSearchParams(s.search ?? "").get("source") === "twa") return true;
  } catch {
    // malformed query: not a signal
  }
  return Boolean(s.standalone) && /android/i.test(s.userAgent ?? "");
}

function readRemembered(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Reads the signals and remembers a "yes" for the rest of the session. */
export function isInAndroidApp(): boolean {
  if (typeof window === "undefined") return false;
  let standalone = false;
  try {
    standalone = window.matchMedia?.("(display-mode: standalone)").matches ?? false;
  } catch {
    // no matchMedia
  }
  const inApp = detectAndroidApp({
    referrer: typeof document !== "undefined" ? document.referrer : null,
    search: window.location.search,
    standalone,
    userAgent: window.navigator?.userAgent ?? null,
    remembered: readRemembered(),
  });
  if (inApp) {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // private mode / blocked storage: detection still works per page
    }
  }
  return inApp;
}

const noSubscribe = () => () => undefined;

/** React hook: true inside the Android app. Always false on the server. */
export function useInAndroidApp(): boolean {
  return useSyncExternalStore(noSubscribe, isInAndroidApp, () => false);
}
