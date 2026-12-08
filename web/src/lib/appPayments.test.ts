import { describe, expect, it } from "vitest";
import { detectAndroidApp } from "./appPayments";

describe("detectAndroidApp", () => {
  it("detects the TWA launch referrer for our package only", () => {
    expect(detectAndroidApp({ referrer: "android-app://com.threepandalabs.rsvpvault/" })).toBe(true);
    expect(detectAndroidApp({ referrer: "android-app://com.threepandalabs.spendvault/" })).toBe(false);
  });
  it("detects ?source=twa", () => {
    expect(detectAndroidApp({ search: "?source=twa" })).toBe(true);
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
