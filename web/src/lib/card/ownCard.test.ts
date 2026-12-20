import { describe, expect, it } from "vitest";
import {
  COMPOSITE_MAX_WIDTH,
  COMPOSITE_MIN_WIDTH,
  DEFAULT_OWN_CARD_SETTINGS,
  OWN_CARD_CORNERS,
  OWN_CARD_MAX_EDGE,
  badgeLayout,
  brandOnArt,
  compositeArtSize,
  compositeSize,
  compositeUnit,
  downscaledSize,
  isHeic,
  ownCardImageProblem,
  stripDetailLines,
  stripLayout,
  stripTextHeight,
} from "./ownCard";

// Portrait 5x7, square, landscape 7x5, plus a tall phone screenshot.
const SHAPES: Record<string, [number, number]> = {
  portrait5x7: [1500, 2100],
  square: [2000, 2000],
  landscape: [2100, 1500],
  tallPhone: [1170, 2532],
  smallPortrait: [600, 840],
};

const inside = (inner: { x: number; y: number; w: number; h: number }, w: number, h: number) =>
  inner.x >= 0 && inner.y >= 0 && inner.x + inner.w <= w + 1e-6 && inner.y + inner.h <= h + 1e-6;

describe("compositeArtSize", () => {
  it("keeps the artwork's aspect ratio and never crops", () => {
    for (const [w, h] of Object.values(SHAPES)) {
      const s = compositeArtSize(w, h);
      expect(Math.abs(s.width / s.artHeight - w / h)).toBeLessThan(0.002);
    }
  });

  it("clamps the width between the min and max", () => {
    expect(compositeArtSize(600, 840).width).toBe(COMPOSITE_MIN_WIDTH);
    expect(compositeArtSize(4000, 4000).width).toBe(COMPOSITE_MAX_WIDTH);
    expect(compositeArtSize(1500, 2100).width).toBe(1500);
  });
});

describe("stripLayout", () => {
  it("sits directly below the artwork and fits the QR and text inside it", () => {
    for (const [w, h] of Object.values(SHAPES)) {
      const { width, artHeight } = compositeArtSize(w, h);
      for (const n of [0, 1, 2, 3]) {
        const s = stripLayout(width, artHeight, n);
        expect(s.y).toBe(artHeight);
        // QR is inside the strip.
        expect(s.qr.y).toBeGreaterThanOrEqual(s.y);
        expect(s.qr.y + s.qr.h).toBeLessThanOrEqual(s.y + s.height);
        expect(s.qr.w).toBe(s.qr.h);
        // Text block is inside the strip and right of the QR.
        const u = compositeUnit(width, artHeight);
        expect(s.text.top + stripTextHeight(u, n)).toBeLessThanOrEqual(s.y + s.height);
        expect(s.text.x).toBeGreaterThan(s.qr.x + s.qr.w);
        expect(s.text.maxWidth).toBeGreaterThan(0);
        // Brand mark inside the strip, bottom right.
        expect(s.brand.baseline).toBeLessThanOrEqual(s.y + s.height);
        expect(s.brand.x).toBeLessThanOrEqual(width);
      }
    }
  });

  it("grows with the number of detail lines once the text outgrows the QR", () => {
    const heights = [0, 1, 2, 3, 6].map((n) => stripLayout(1080, 1512, n).height);
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeGreaterThanOrEqual(heights[i - 1]);
    expect(heights[4]).toBeGreaterThan(heights[0]);
  });

  it("scales from the short side, so a landscape card's strip stays modest", () => {
    const portrait = compositeArtSize(...SHAPES.portrait5x7);
    const landscape = compositeArtSize(...SHAPES.landscape);
    const p = stripLayout(portrait.width, portrait.artHeight, 3);
    const l = stripLayout(landscape.width, landscape.artHeight, 3);
    expect(p.height / portrait.artHeight).toBeLessThan(0.3);
    expect(l.height / landscape.artHeight).toBeLessThan(0.4);
    // QR is a usable size: at least ~15% of the short side.
    expect(p.qr.w / Math.min(portrait.width, portrait.artHeight)).toBeGreaterThan(0.15);
  });
});

describe("badgeLayout", () => {
  it("places the badge in each corner, fully on the artwork", () => {
    for (const [w, h] of Object.values(SHAPES)) {
      const { width, artHeight } = compositeArtSize(w, h);
      for (const corner of OWN_CARD_CORNERS) {
        const b = badgeLayout(width, artHeight, corner);
        expect(inside(b.badge, width, artHeight)).toBe(true);
        expect(inside(b.qr, width, artHeight)).toBe(true);
        const cx = b.badge.x + b.badge.w / 2;
        const cy = b.badge.y + b.badge.h / 2;
        expect(cx < width / 2).toBe(corner.endsWith("left"));
        expect(cy < artHeight / 2).toBe(corner.startsWith("top"));
        // QR inside its backing, square.
        expect(b.qr.x).toBeGreaterThan(b.badge.x);
        expect(b.qr.y + b.qr.h).toBeLessThan(b.badge.y + b.badge.h);
        expect(b.qr.w).toBe(b.qr.h);
      }
    }
  });

  it("is the same size whatever the corner", () => {
    const sizes = OWN_CARD_CORNERS.map((c) => badgeLayout(1080, 1512, c).badge.w);
    expect(new Set(sizes).size).toBe(1);
  });
});

describe("brandOnArt", () => {
  it("moves left only when the badge holds the bottom-right corner", () => {
    expect(brandOnArt(1080, 1512, { layout: "badge", corner: "bottom-right" }).side).toBe("left");
    expect(brandOnArt(1080, 1512, { layout: "badge", corner: "bottom-left" }).side).toBe("right");
    expect(brandOnArt(1080, 1512, { layout: "badge", corner: "top-right" }).side).toBe("right");
    expect(brandOnArt(1080, 1512, { layout: "none", corner: "bottom-right" }).side).toBe("right");
  });

  it("stays small", () => {
    const b = brandOnArt(2160, 3024, { layout: "none", corner: "bottom-right" });
    expect(b.size / 2160).toBeLessThan(0.02);
  });
});

describe("compositeSize", () => {
  it("adds the strip height only for the strip layout", () => {
    const strip = compositeSize(1500, 2100, DEFAULT_OWN_CARD_SETTINGS, 3);
    const badge = compositeSize(1500, 2100, { ...DEFAULT_OWN_CARD_SETTINGS, layout: "badge" }, 3);
    const none = compositeSize(1500, 2100, { ...DEFAULT_OWN_CARD_SETTINGS, layout: "none" }, 3);
    expect(badge.height).toBe(badge.artHeight);
    expect(none.height).toBe(none.artHeight);
    expect(strip.height).toBe(strip.artHeight + stripLayout(strip.width, strip.artHeight, 3).height);
  });
});

describe("stripDetailLines", () => {
  const details = { dateLine: "Saturday, 3 January 2027", timeLine: "6:00 PM", place: " The Barn " };
  it("respects each toggle and drops empty values", () => {
    expect(stripDetailLines(DEFAULT_OWN_CARD_SETTINGS, details)).toEqual([
      "Saturday, 3 January 2027",
      "6:00 PM",
      "The Barn",
    ]);
    expect(stripDetailLines({ showDate: false, showTime: true, showPlace: false }, details)).toEqual(["6:00 PM"]);
    expect(stripDetailLines(DEFAULT_OWN_CARD_SETTINGS, { ...details, place: null })).toHaveLength(2);
  });
});

describe("upload checks", () => {
  it("downscales only past the max edge, keeping the aspect", () => {
    expect(downscaledSize(3000, 4000).scaled).toBe(false);
    const d = downscaledSize(6000, 8000);
    expect(d.scaled).toBe(true);
    expect(Math.max(d.width, d.height)).toBe(OWN_CARD_MAX_EDGE);
    expect(Math.abs(d.width / d.height - 0.75)).toBeLessThan(0.001);
  });

  it("rejects tiny and banner-shaped images", () => {
    expect(ownCardImageProblem(1500, 2100)).toBeNull();
    expect(ownCardImageProblem(200, 300)).toMatch(/too small/);
    expect(ownCardImageProblem(5000, 1000)).toMatch(/long and thin/);
    expect(ownCardImageProblem(0, 0)).toMatch(/couldn't be read/);
  });

  it("recognises HEIC by type or extension", () => {
    expect(isHeic({ type: "image/heic", name: "a" })).toBe(true);
    expect(isHeic({ type: "", name: "IMG_1.HEIC" })).toBe(true);
    expect(isHeic({ type: "image/jpeg", name: "a.jpg" })).toBe(false);
  });
});
