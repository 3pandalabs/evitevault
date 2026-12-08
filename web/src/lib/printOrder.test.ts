import { describe, expect, it } from "vitest";
import { deliveryWindowText, dollars, printArtSize, printCardParts, shortDay } from "./printOrder";
import type { Template } from "./api/host";
import { resolveCardDesign } from "./card/spec";

const template = {
  id: "t1",
  key: "k",
  name: "Garden",
  description: null,
  category: "party",
  animated: false,
  theme: {
    palette: { bg: "#fff", surface: "#fff", text: "#111", muted: "#666", accent: "#123456", accentText: "#fff" },
    fonts: { heading: "lora", body: "inter" },
    layout: "classic",
    art: "garden",
  },
} as Template;

const event = {
  slug: "abc",
  title: "Ana's 30th",
  startsAt: "2027-01-09T19:00:00Z",
  endsAt: null,
  timezone: "America/New_York",
  locationName: "The Loft",
  description: "  Dinner and dancing ",
  hostDisplayName: "Ana",
  themeOverrides: { palette: { accent: "#ff0000" }, art: "confetti" },
};

describe("printCardParts", () => {
  it("resolves the card like the designer: overrides over the template", () => {
    const p = printCardParts(event, template, "https://rsvpvault.3pandalabs.com");
    expect(p.palette.accent).toBe("#ff0000");
    expect(p.palette.text).toBe("#ff0000");
    expect(p.art).toBe("confetti");
    expect(p.fonts).toEqual({ heading: "lora", body: "inter" });
    expect(p.content.message).toBe("Dinner and dancing");
    expect(p.content.url).toBe("https://rsvpvault.3pandalabs.com/e/abc");
    expect(p.qrUrl).toBe(p.content.url);
  });
  it("falls back when there is no template", () => {
    const p = printCardParts({ ...event, themeOverrides: null }, null, "https://x");
    expect(p.art).toBe("plain");
    expect(p.fonts.heading).toBe("playfair");
  });
});

describe("printArtSize", () => {
  it("scales the screen raster up to the print width", () => {
    const design = resolveCardDesign(undefined, { ratio: "4:5" });
    expect(printArtSize({ width: 1080, height: 400 }, design, "print-6x9")).toEqual({ width: 1875, height: 694 });
  });
});

describe("formatting", () => {
  it("money and days", () => {
    expect(dollars(2490)).toBe("$24.90");
    expect(shortDay("2026-12-14")).toBe("Dec 14");
    expect(deliveryWindowText("2026-12-14", "2026-12-16")).toBe("Arrives Dec 14 to Dec 16");
    expect(deliveryWindowText("2026-12-14", "2026-12-14")).toBe("Arrives around Dec 14");
  });
});
