import { describe, expect, it } from "vitest";
import { marketFromTimeZone } from "./timeZoneMarket";

describe("marketFromTimeZone", () => {
  it("India for Indian time, both spellings", () => {
    expect(marketFromTimeZone("Asia/Kolkata")).toBe("IN");
    expect(marketFromTimeZone("Asia/Calcutta")).toBe("IN");
  });
  it("US for anything else or nothing", () => {
    expect(marketFromTimeZone("America/New_York")).toBe("US");
    expect(marketFromTimeZone("Asia/Dubai")).toBe("US");
    expect(marketFromTimeZone(undefined)).toBe("US");
  });
});
