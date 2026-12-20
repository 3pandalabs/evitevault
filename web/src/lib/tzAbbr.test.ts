import { describe, expect, it } from "vitest";
import { timeZoneAbbr } from "./tzAbbr";

const winter = new Date("2027-01-15T18:00:00Z");
const summer = new Date("2027-07-15T18:00:00Z");

describe("timeZoneAbbr", () => {
  it("India is IST, never GMT+5:30", () => {
    expect(timeZoneAbbr(winter, "Asia/Kolkata")).toBe("IST");
    expect(timeZoneAbbr(summer, "Asia/Calcutta")).toBe("IST");
  });
  it("US zones switch EST/EDT, PST/PDT", () => {
    expect(timeZoneAbbr(winter, "America/New_York")).toBe("EST");
    expect(timeZoneAbbr(summer, "America/New_York")).toBe("EDT");
    expect(timeZoneAbbr(summer, "America/Los_Angeles")).toBe("PDT");
    expect(timeZoneAbbr(winter, "America/Chicago")).toBe("CST");
  });
  it("UK and Europe use GMT/BST and CET/CEST", () => {
    expect(timeZoneAbbr(winter, "Europe/London")).toBe("GMT");
    expect(timeZoneAbbr(summer, "Europe/London")).toBe("BST");
    expect(timeZoneAbbr(summer, "Europe/Paris")).toBe("CEST");
  });
  it("southern hemisphere daylight is in January", () => {
    expect(timeZoneAbbr(winter, "Australia/Sydney")).toBe("AEDT");
    expect(timeZoneAbbr(summer, "Australia/Sydney")).toBe("AEST");
  });
  it("unknown zones fall back to the long name, not a GMT offset", () => {
    const label = timeZoneAbbr(winter, "Asia/Tashkent");
    expect(label).not.toMatch(/^GMT[+-]/);
  });
});
