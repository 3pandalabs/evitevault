// Android app: payments on the website only (org decision 2026-11-26, same
// rule as SpendVault / AdVault web/src/lib/appPayments.ts). The Android app
// is a Bubblewrap TWA wrapping this site (android/), and Google Play's rules
// make an in-app Stripe payment, or a link out to one, need Google's external
// offers program. So inside the app, paid things show NO button, price or
// link: printed cards render nothing; paid upgrades (upgrade-card.tsx) and
// paid video invites (video-invite.tsx) show APP_PAYMENTS_MESSAGE instead.
// Guests' cash gifts on the public invite page are not touched: the guest is
// not the app's user and pays the host, not us.
//
// The TWA start URL is /dashboard?source=twa (android/twa-manifest.json,
// app/build.gradle launchUrl) from the next Play release; AppSourceMarker in
// the root layout runs isInAndroidApp() on every first page so the answer is
// remembered for the session even on pages with no paid surface.
//
// Pure helpers take their inputs so vitest can test them without a browser;
// the browser wrappers read window/document.

import { useSyncExternalStore } from "react";

export const ANDROID_APP_PACKAGE = "com.threepandalabs.rsvpvault";
const REFERRER_PREFIX = `android-app://${ANDROID_APP_PACKAGE}`;
const STORAGE_KEY = "rsvpvault.inAndroidApp";

/** Plain text on purpose: no link, no web address (that counts as steering too). */
export const APP_PAYMENTS_MESSAGE = "Purchases aren't available in the app.";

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
 *  3. ?source=twa (the TWA start URL carries it from the next Play release)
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

// India free-only market (API lib/market, /auth/me `features.payments` and
// `features.market`). The API is the gate; these only decide what to draw.

/** The slice of /auth/me these helpers read. */
export type PaymentsMe = { market?: string; features?: { payments?: boolean; market?: string } } | null | undefined;

/**
 * May a purchase show here? Not inside the Android app (unchanged), and not
 * when the API says no payments (`features.payments === false`: a free-only
 * market such as India). Unknown / still loading = allowed: the API still
 * refuses anything this account can't buy.
 */
export function paymentsAllowed(inApp: boolean, me: PaymentsMe): boolean {
  return !inApp && me?.features?.payments !== false;
}

/** React hook form of paymentsAllowed. */
export function usePaymentsAllowed(me: PaymentsMe): boolean {
  return paymentsAllowed(useInAndroidApp(), me);
}

/**
 * Is this account in a free-only market (India)? Hides the free but
 * US-only money surfaces too: Venmo / Cash App / PayPal chip-in, Quick
 * share "send money" and the mailing-address ask.
 */
export function freeOnlyAccount(me: PaymentsMe): boolean {
  return (me?.features?.market ?? me?.market) === "IN";
}
