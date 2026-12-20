import { afterEach, describe, expect, it, vi } from "vitest";
import { detectAndroidApp, freeOnlyAccount, isInAndroidApp, paymentsAllowed } from "./appPayments";

describe("detectAndroidApp", () => {
  it("detects the TWA launch referrer for our package only", () => {
    expect(detectAndroidApp({ referrer: "android-app://com.threepandalabs.rsvpvault/" })).toBe(true);
    expect(detectAndroidApp({ referrer: "android-app://com.threepandalabs.spendvault/" })).toBe(false);
  });
  it("detects ?source=twa", () => {
    expect(detectAndroidApp({ search: "?source=twa" })).toBe(true);
    expect(detectAndroidApp({ search: "source=twa" })).toBe(true);
    expect(detectAndroidApp({ search: "?tab=guests&source=twa" })).toBe(true);
  });
  it("ignores other source values", () => {
    expect(detectAndroidApp({ search: "?source=web" })).toBe(false);
    expect(detectAndroidApp({ search: "?source=TWA2" })).toBe(false);
    expect(detectAndroidApp({ remembered: "0" })).toBe(false);
  });
  it("remembers the session decision", () => {
    expect(detectAndroidApp({ remembered: "1" })).toBe(true);
  });
  it("uses standalone + Android as a fallback only", () => {
    expect(detectAndroidApp({ standalone: true, userAgent: "Mozilla/5.0 (Linux; Android 14)" })).toBe(true);
    expect(detectAndroidApp({ standalone: true, userAgent: "Mozilla/5.0 (iPhone)" })).toBe(false);
    expect(detectAndroidApp({ standalone: false, userAgent: "Mozilla/5.0 (Linux; Android 14)" })).toBe(false);
  });
  it("is false for a plain browser visit", () => {
    expect(detectAndroidApp({ referrer: "https://www.google.com/", search: "?utm_source=x" })).toBe(false);
  });
});

// isInAndroidApp reads the browser; vitest runs in node, so stub the globals.
function stubBrowser(opts: { search?: string; referrer?: string; storage?: Map<string, string> }) {
  const storage = opts.storage ?? new Map<string, string>();
  vi.stubGlobal("window", {
    location: { search: opts.search ?? "" },
    navigator: { userAgent: "Mozilla/5.0 (Linux; Android 14)" },
    matchMedia: () => ({ matches: false }),
    sessionStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
    },
  });
  vi.stubGlobal("document", { referrer: opts.referrer ?? "" });
  return storage;
}

describe("isInAndroidApp", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is false on the server", () => {
    expect(isInAndroidApp()).toBe(false);
  });

  it("remembers ?source=twa for the rest of the session", () => {
    const storage = stubBrowser({ search: "?source=twa" });
    expect(isInAndroidApp()).toBe(true);
    // Next page: in-app navigation drops the query and the referrer.
    stubBrowser({ search: "?tab=guests", storage });
    expect(isInAndroidApp()).toBe(true);
  });

  it("remembers the TWA launch referrer", () => {
    const storage = stubBrowser({ referrer: "android-app://com.threepandalabs.rsvpvault/" });
    expect(isInAndroidApp()).toBe(true);
    stubBrowser({ storage });
    expect(isInAndroidApp()).toBe(true);
  });

  it("stores nothing for a plain browser visit", () => {
    const storage = stubBrowser({ search: "?utm_source=x", referrer: "https://www.google.com/" });
    expect(isInAndroidApp()).toBe(false);
    expect(storage.size).toBe(0);
  });

  it("still detects when sessionStorage throws", () => {
    vi.stubGlobal("window", {
      location: { search: "?source=twa" },
      navigator: { userAgent: "x" },
      get sessionStorage(): Storage {
        throw new Error("blocked");
      },
    });
    vi.stubGlobal("document", { referrer: "" });
    expect(isInAndroidApp()).toBe(true);
  });
});

describe("paymentsAllowed (Android app + India free-only market)", () => {
  it("is false inside the Android app whatever the account says", () => {
    expect(paymentsAllowed(true, { features: { payments: true } })).toBe(false);
    expect(paymentsAllowed(true, undefined)).toBe(false);
  });
  it("is false on the website when the API says no payments (India)", () => {
    expect(paymentsAllowed(false, { features: { payments: false, market: "IN" } })).toBe(false);
  });
  it("is true on the website otherwise, including while /auth/me loads", () => {
    expect(paymentsAllowed(false, { features: { payments: true, market: "US" } })).toBe(true);
    expect(paymentsAllowed(false, { features: {} })).toBe(true);
    expect(paymentsAllowed(false, undefined)).toBe(true);
    expect(paymentsAllowed(false, null)).toBe(true);
  });
});

describe("freeOnlyAccount", () => {
  it("is India only", () => {
    expect(freeOnlyAccount({ features: { market: "IN" } })).toBe(true);
    expect(freeOnlyAccount({ market: "IN" })).toBe(true);
    expect(freeOnlyAccount({ features: { market: "US" } })).toBe(false);
    expect(freeOnlyAccount(undefined)).toBe(false);
  });
});
