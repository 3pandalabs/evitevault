import { describe, expect, it } from "vitest";
import {
  PRINT_TRIM_IN,
  inchesToPoints,
  inchesToPx,
  printGeometry,
  pxToInches,
  rectAsFraction,
} from "./print";
import { CARD_SIZES, PRINT_SIZES, nearestCardRatio, type PrintProduct } from "./spec";
import { BRAND_INSET_X, BRAND_INSET_Y, BRAND_SIZE } from "./render";

const PRODUCTS = Object.keys(PRINT_SIZES) as PrintProduct[];

describe("unit conversions", () => {
  it("converts at 300 DPI and 72 points per inch", () => {
    expect(inchesToPx(1)).toBe(300);
    expect(inchesToPx(0.125)).toBe(38); // 37.5 rounds up
    expect(inchesToPx(5.25)).toBe(1575);
    expect(pxToInches(2175)).toBe(7.25);
    expect(inchesToPoints(6.25)).toBe(450);
  });
});

describe("print sizes", () => {
  it("are the agreed pixel sizes (trim + 0.125in bleed, 300 DPI)", () => {
    expect(PRINT_SIZES["print-5x7"]).toMatchObject({ width: 1575, height: 2175 });
    expect(PRINT_SIZES["print-6x9"]).toMatchObject({ width: 1875, height: 2775 });
    expect(PRINT_SIZES["print-6x9-landscape"]).toMatchObject({ width: 2775, height: 1875 });
  });

  it.each(PRODUCTS)("%s: CARD_SIZES entry matches the geometry", (product) => {
    const g = printGeometry(product);
    const size = CARD_SIZES[product];
    expect(size.width).toBe(g.bleed.w);
    expect(size.height).toBe(g.bleed.h);
    // The renderer's inset is exactly the safe rect's offset.
    expect(size.safeInset).toBe(g.safe.x);
    expect(size.safeInset).toBe(75);
  });

  it("leaves the social sizes untouched, with no inset", () => {
    expect(CARD_SIZES["4:5"]).toEqual({ width: 1080, height: 1350 });
    expect(CARD_SIZES["1:1"]).toEqual({ width: 1080, height: 1080 });
    expect(CARD_SIZES["9:16"]).toEqual({ width: 1080, height: 1920 });
  });
});

describe("printGeometry", () => {
  it.each(PRODUCTS)("%s: trim is the finished size and nests bleed > trim > safe", (product) => {
    const { bleed, trim, safe } = printGeometry(product);
    const trimIn = PRINT_TRIM_IN[product];
    // Trim is exactly the product's own size.
    expect(pxToInches(trim.w)).toBe(trimIn.width);
    expect(pxToInches(trim.h)).toBe(trimIn.height);
    // Centred on every edge.
    expect(trim.x * 2 + trim.w).toBe(bleed.w);
    expect(trim.y * 2 + trim.h).toBe(bleed.h);
    expect(safe.x * 2 + safe.w).toBe(bleed.w);
    expect(safe.y * 2 + safe.h).toBe(bleed.h);
    // Safe sits inside the trim by the 0.125in safety margin.
    expect(safe.x).toBeGreaterThan(trim.x);
    expect(safe.x - trim.x).toBe(37.5);
  });

  it("5x7: 1575x2175 file, 1500x2100 trim, 1425x2025 safe", () => {
    const g = printGeometry("print-5x7");
    expect(g.bleed).toEqual({ x: 0, y: 0, w: 1575, h: 2175 });
    // The cut line is on the half pixel: 0.125in at 300 DPI is 37.5px.
    expect(g.trim).toEqual({ x: 37.5, y: 37.5, w: 1500, h: 2100 });
    expect(g.safe).toEqual({ x: 75, y: 75, w: 1425, h: 2025 });
  });
});

describe("rectAsFraction", () => {
  it("expresses the safe rect as fractions of the file", () => {
    const g = printGeometry("print-5x7");
    const f = rectAsFraction(g.safe, g.bleed);
    expect(f.left).toBeCloseTo(75 / 1575, 6);
    expect(f.top).toBeCloseTo(75 / 2175, 6);
    expect(f.width).toBeCloseTo(1425 / 1575, 6);
  });
});

describe("nearestCardRatio", () => {
  it("keeps the screen sizes on their own ratio", () => {
    expect(nearestCardRatio(1080, 1350)).toBe("4:5");
    expect(nearestCardRatio(1080, 1080)).toBe("1:1");
    expect(nearestCardRatio(1080, 1920)).toBe("9:16");
  });

  it("lays the print safe areas out on the closest ratio", () => {
    // 5x7 safe area 1425x2025 (0.70) is nearer 4:5 (0.8); the 6x9 portrait
    // safe area 1725x2625 (0.66) is nearer 9:16 (0.56) by ratio of aspects.
    expect(nearestCardRatio(1425, 2025)).toBe("4:5");
    expect(nearestCardRatio(1725, 2625)).toBe("9:16");
    // Landscape postcard: wider than square, so the square layout.
    expect(nearestCardRatio(2625, 1725)).toBe("1:1");
  });
});

describe("the small brand mark in the corner", () => {
  it("sits inside the print safe area on every print size", () => {
    for (const product of PRODUCTS) {
      const g = printGeometry(product);
      // Baseline above the safe bottom edge with room for descenders; the text's side edge inside the safe side edge.
      const fromBottom = g.bleed.h * BRAND_INSET_Y - g.bleed.h * BRAND_SIZE * 0.25;
      const fromSide = g.bleed.w * BRAND_INSET_X;
      expect(fromBottom, product).toBeGreaterThanOrEqual(g.safe.y);
      expect(fromSide, product).toBeGreaterThanOrEqual(g.safe.x);
    }
  });
});
