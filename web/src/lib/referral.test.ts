import { describe, expect, it } from "vitest";
import {
  cleanCode,
  isFresh,
  nextRef,
  parseCookie,
  parseStored,
  pickStored,
  REF_KEEP_MS,
  refFromSearch,
  withPlayReferrer,
} from "./referral";
import { NUDGE_COPY } from "./nudge";

const DAY = 86_400_000;

describe("referral code capture", () => {
  it("validates after uppercasing", () => {
    expect(cleanCode("abc123")).toBe("ABC123");
    expect(cleanCode(" Priya7 ")).toBe("PRIYA7");
    expect(cleanCode("ab")).toBeNull();
    expect(cleanCode("A".repeat(16))).toBe("A".repeat(16));
    expect(cleanCode("A".repeat(17))).toBeNull();
    expect(cleanCode("AB-12")).toBeNull();
    expect(cleanCode("<script>")).toBeNull();
    expect(cleanCode(null)).toBeNull();
    expect(refFromSearch("?ref=delhi01&utm_source=x")).toBe("DELHI01");
    expect(refFromSearch("?source=twa&ref=abc")).toBe("ABC"); // TWA start URL
    expect(refFromSearch("?ref=a b")).toBeNull();
    expect(refFromSearch("")).toBeNull();
  });

  it("first code wins while it is fresh", () => {
    const first = { code: "FIRST", at: 0 };
    expect(nextRef(first, "SECOND", 10 * DAY)).toBe(first);
    expect(nextRef(first, null, 10 * DAY)).toBe(first);
    expect(nextRef(null, "SECOND", 5)).toEqual({ code: "SECOND", at: 5 });
    expect(nextRef(null, null, 5)).toBeNull();
  });

  it("expires after 30 days, then a new code may be stored", () => {
    const first = { code: "FIRST", at: 0 };
    expect(isFresh(first, REF_KEEP_MS - 1)).toBe(true);
    expect(isFresh(first, REF_KEEP_MS)).toBe(false);
    expect(nextRef(first, "SECOND", 31 * DAY)).toEqual({ code: "SECOND", at: 31 * DAY });
    expect(nextRef(first, null, 31 * DAY)).toBeNull();
  });

  it("reads localStorage and cookie forms, rejects junk", () => {
    expect(parseStored(JSON.stringify({ code: "abc", at: 7 }))).toEqual({ code: "ABC", at: 7 });
    expect(parseStored(JSON.stringify({ code: "a-b", at: 7 }))).toBeNull();
    expect(parseStored("{not json")).toBeNull();
    expect(parseStored(null)).toBeNull();
    expect(parseCookie("x=1; rv_ref=ABC12.1766000000000; y=2")).toEqual({ code: "ABC12", at: 1766000000000 });
    expect(parseCookie("rv_ref=AB.1766000000000")).toBeNull();
    expect(parseCookie("other=1")).toBeNull();
  });

  it("the older of cookie and localStorage wins when both are fresh", () => {
    const a = { code: "OLDER", at: 1 * DAY };
    const b = { code: "NEWER", at: 2 * DAY };
    expect(pickStored(a, b, 3 * DAY)).toBe(a);
    expect(pickStored(b, a, 3 * DAY)).toBe(a);
    expect(pickStored(null, b, 3 * DAY)).toBe(b);
    expect(pickStored(a, b, 31 * DAY + 1)).toBe(b); // a expired
  });

  it("adds the Play install referrer only to Play links with a code", () => {
    const play = "https://play.google.com/store/apps/details?id=com.threepandalabs.rsvpvault";
    expect(withPlayReferrer(play, "ABC")).toBe(`${play}&referrer=ref%3DABC`);
    expect(withPlayReferrer(play, null)).toBe(play);
    expect(withPlayReferrer("https://example.com/", "ABC")).toBe("https://example.com/");
  });
});

describe("nudge copy", () => {
  it("never says one tap or mentions money gifts", () => {
    for (const c of Object.values(NUDGE_COPY)) {
      const all = `${c.text} ${c.cta} ${c.dismiss}`.toLowerCase();
      expect(all).not.toMatch(/one tap|one-tap|cash|gift card|gift/);
    }
    expect(NUDGE_COPY.en.text).toBe("Planning your next party? Make a new invite. Guests don't need any app.");
  });
});
