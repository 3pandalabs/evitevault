import { describe, expect, it } from "vitest";
import { initialLook, lookChanged, lookToOverrides, resetLook, switchLook, type TemplateTheme } from "./designSwitch";

const garden: TemplateTheme = {
  palette: { bg: "#f0fdf4", surface: "#ffffff", text: "#14532d", muted: "#4b5563", accent: "#15803d", accentText: "#ffffff" },
  fonts: { heading: "playfair", body: "inter" },
  layout: "classic",
  art: "botanical",
  card: { frame: "arch", eyebrow: "You're invited" },
};

const neon: TemplateTheme = {
  palette: { bg: "#0f172a", surface: "#1e293b", text: "#f8fafc", muted: "#cbd5e1", accent: "#e879f9", accentText: "#111827" },
  fonts: { heading: "bebas-neue", body: "poppins" },
  layout: "bold",
  art: "confetti",
  card: { frame: "circle", align: "left", eyebrow: "Let's party", overlay: 0.6 },
};

describe("initialLook", () => {
  it("starts from the design when nothing is stored", () => {
    const look = initialLook(garden, {});
    expect(look.art).toBe("botanical");
    expect(look.accent).toBe("#15803d");
    expect(look.fonts).toEqual({ heading: "playfair", body: "inter" });
    expect(look.design.frame).toBe("arch");
    expect(look.animatedBg).toBeUndefined();
  });

  it("layers stored overrides and keeps keys it has no control for", () => {
    const look = initialLook(garden, {
      art: "stars",
      fonts: { heading: "lora", bodyScale: 1.2 },
      palette: { accent: "#123456", text: "#123456", bg: "#000000" },
      card: { ratio: "1:1" },
      animatedBg: null,
      motion: "sparkle" as never,
      ownCard: { key: "k", width: 1, height: 1, layout: "strip", corner: "bottom-right", showDate: true, showTime: true, showPlace: true },
    });
    expect(look.art).toBe("stars");
    expect(look.fonts).toEqual({ heading: "lora", body: "inter", bodyScale: 1.2 });
    expect(look.accent).toBe("#123456");
    expect(look.palette).toEqual({ bg: "#000000" });
    expect(look.design.ratio).toBe("1:1");
    expect(look.animatedBg).toBeNull();
    expect(look.rest).toEqual({ motion: "sparkle" });
  });
});

describe("switchLook", () => {
  const edited = () => {
    const look = initialLook(garden, {
      fonts: { headingScale: 1.3, bodyScale: 0.8 },
      palette: { accent: "#ff0000", bg: "#000000" },
      card: {
        ratio: "9:16",
        frame: "rounded",
        eyebrow: "Join us for Mia's 5th",
        photo: { zoom: 2, offsetX: 0.2, offsetY: -0.1 },
        showQr: false,
        showMessage: false,
        inks: { title: "#ff00ff" },
        shapeFill: "#00ff00",
      },
      art: "stars",
      animatedBg: { category: "birthday", slug: "panda-1" },
      motion: "sparkle" as never,
      layout: "classic",
    });
    return look;
  };

  it("keeps the host's text, photo, size and switches", () => {
    const next = switchLook(edited(), garden, neon);
    expect(next.design.eyebrow).toBe("Join us for Mia's 5th");
    expect(next.design.photo).toEqual({ zoom: 2, offsetX: 0.2, offsetY: -0.1 });
    expect(next.design.ratio).toBe("9:16");
    expect(next.design.showQr).toBe(false);
    expect(next.design.showMessage).toBe(false);
    expect(next.fonts.headingScale).toBe(1.3);
    expect(next.fonts.bodyScale).toBe(0.8);
  });

  it("resets what the new design defines", () => {
    const next = switchLook(edited(), garden, neon);
    expect(next.design.frame).toBe("circle");
    expect(next.design.align).toBe("left");
    expect(next.design.overlay).toBe(0.6);
    expect(next.design.inks).toEqual({});
    expect(next.design.shapeFill).toBeUndefined();
    expect(next.fonts.heading).toBe("bebas-neue");
    expect(next.fonts.body).toBe("poppins");
    expect(next.accent).toBe("#e879f9");
    expect(next.palette).toEqual({});
    expect(next.art).toBe("confetti");
    expect(next.animatedBg).toBeUndefined();
    expect(next.rest).toEqual({});
  });

  it("an untouched label follows the new design", () => {
    const look = initialLook(garden, { card: { ratio: "1:1" } });
    const next = switchLook(look, garden, neon);
    expect(next.design.eyebrow).toBe("Let's party");
    expect(next.design.ratio).toBe("1:1");
  });

  it("works without a design on either side", () => {
    const next = switchLook(initialLook(undefined, {}), undefined, neon);
    expect(next.design.frame).toBe("circle");
    const back = switchLook(next, neon, undefined);
    expect(back.art).toBe("plain");
    expect(back.design.eyebrow).toBe("You're invited");
  });

  it("does not save scale fields for 100% sizes", () => {
    const look = initialLook(garden, {});
    const next = switchLook(look, garden, neon);
    expect(next.fonts).toEqual({ heading: "bebas-neue", body: "poppins" });
  });
});

describe("saving", () => {
  it("stores the look and never the own card", () => {
    const look = initialLook(garden, {
      ownCard: { key: "k", width: 1, height: 1, layout: "strip", corner: "bottom-right", showDate: true, showTime: true, showPlace: true },
      animatedBg: { category: "birthday", slug: "panda-2" },
    });
    const o = lookToOverrides(look);
    expect(o.ownCard).toBeUndefined();
    expect(o.animatedBg).toEqual({ category: "birthday", slug: "panda-2" });
    expect(o.palette).toEqual({ accent: "#15803d", text: "#15803d" });
    expect(o.fonts).toEqual({ heading: "playfair", body: "inter" });
    expect(o.art).toBe("botanical");
  });

  it("leaves animatedBg out when it is the design's own", () => {
    expect(lookToOverrides(initialLook(garden, {}))).not.toHaveProperty("animatedBg");
  });

  it("round-trips: a saved look reopens unchanged", () => {
    const look = switchLook(initialLook(garden, { card: { eyebrow: "Hi" } }), garden, neon);
    const reopened = initialLook(neon, lookToOverrides(look));
    expect(lookChanged(reopened, look)).toBe(false);
  });

  it("notices a change", () => {
    const look = initialLook(garden, {});
    expect(lookChanged(look, { ...look, accent: "#000000" })).toBe(true);
    expect(lookChanged(look, { ...look, animatedBg: null })).toBe(true);
  });

  it("reset keeps the animated background and drops tweaks", () => {
    const look = initialLook(garden, { art: "stars", animatedBg: null, card: { ratio: "1:1" } });
    const reset = resetLook(look, garden);
    expect(reset.art).toBe("botanical");
    expect(reset.design.ratio).toBe("4:5");
    expect(reset.animatedBg).toBeNull();
  });
});
