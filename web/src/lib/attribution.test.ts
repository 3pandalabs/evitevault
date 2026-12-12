import { describe, expect, it } from "vitest";
import { nextStored, utmFromSearch } from "./attribution";

describe("sign-up attribution (first touch)", () => {
  it("reads utm tags from a query", () => {
    expect(utmFromSearch("?utm_source=facebook&utm_medium=paid&utm_campaign=holiday-2026")).toEqual({
      utm_source: "facebook",
      utm_medium: "paid",
      utm_campaign: "holiday-2026",
    });
    expect(utmFromSearch("?utm_medium=paid")).toBeNull();
    expect(utmFromSearch("")).toBeNull();
  });

  it("keeps the first touch for 30 days, then takes a new one", () => {
    const day = 86_400_000;
    const first = { utm: { utm_source: "facebook" }, at: 0 };
    expect(nextStored(first, { utm_source: "google" }, 10 * day)).toBe(first);
    expect(nextStored(first, { utm_source: "google" }, 31 * day)).toEqual({ utm: { utm_source: "google" }, at: 31 * day });
    expect(nextStored(first, null, 31 * day)).toBeNull();
    expect(nextStored(null, null, 0)).toBeNull();
  });
});
