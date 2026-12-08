import { describe, expect, it } from "vitest";
import type { Template } from "./api/host";
import { ARRIVE_BY_TEXT, greetingCardParts, seasonBannerText, toggleSelection } from "./printOrder";

const template = {
  id: "t1",
  key: "k",
  name: "Snow",
  description: null,
  category: "holiday",
  animated: false,
  theme: {
    palette: { bg: "#eef", surface: "#fff", text: "#111", muted: "#666", accent: "#123456", accentText: "#fff" },
    fonts: { heading: "lora", body: "inter" },
    layout: "classic",
    art: "snow",
  },
} as Template;

describe("greetingCardParts", () => {
  it("resolves like the recipient view: overrides over the template, no QR, no eyebrow, From line", () => {
    const p = greetingCardParts(
      { title: "Happy New Year", message: "Love", hostDisplayName: "The Iyers", themeOverrides: { palette: { accent: "#ff0000" }, art: "confetti" } },
      template,
    );
    expect(p.palette.accent).toBe("#ff0000");
    expect(p.palette.bg).toBe("#eef");
    expect(p.art).toBe("confetti");
    expect(p.fonts).toEqual({ heading: "lora", body: "inter" });
    expect(p.design.showQr).toBe(false);
    expect(p.design.eyebrow).toBe("");
    expect(p.content).toMatchObject({ title: "Happy New Year", message: "Love", hostName: "The Iyers", hostPrefix: "From", url: "" });
  });

  it("falls back to quiet neutrals without a template", () => {
    const p = greetingCardParts({ title: "Hi", message: null, hostDisplayName: null }, null);
    expect(p.art).toBe("plain");
    expect(p.palette.accent).toBe("#b45309");
    expect(p.fonts.heading).toBe("playfair");
  });
});

describe("seasonBannerText", () => {
  it("uses the computed dates", () => {
    expect(seasonBannerText({ label: "Happy New Year", orderBy: "2026-12-21", arriveBy: "2027-01-01" })).toBe(
      "Mail Happy New Year cards: order by Dec 21 to arrive by Jan 1 (estimate).",
    );
  });
});

describe("toggleSelection", () => {
  it("adds and removes ids without touching the others", () => {
    const s = toggleSelection(new Set(["a"]), ["b", "c"], true);
    expect([...s].sort()).toEqual(["a", "b", "c"]);
    expect([...toggleSelection(s, ["a", "c"], false)]).toEqual(["b"]);
  });
  it("has text for every arrive-by block", () => {
    expect(ARRIVE_BY_TEXT.arrives_too_late).toMatch(/arrive/);
  });
});
