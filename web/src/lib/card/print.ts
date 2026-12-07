// Print geometry and the print-ready PNG.
//
// A printed card is the same design drawn by the same renderer (render.ts
// drawCard) onto a bigger canvas: 300 DPI, with 0.125in of bleed on every edge
// that the printer trims off, and a further 0.125in safety margin inside the
// trim that the layout keeps clear. The PNG made here is what the browser
// uploads; the API wraps it into a PDF at exact trim + bleed size
// (api/src/lib/print/pdf.ts, which mirrors PRINT_TRIM_IN below).
//
// Everything except renderPrintPng is pure arithmetic, so it is unit tested.

import { drawCardToCanvas, type CardInput } from "./render";
import {
  PRINT_BLEED_IN,
  PRINT_DPI,
  PRINT_SAFETY_IN,
  PRINT_SIZES,
  type PrintProduct,
} from "./spec";

export type { PrintProduct } from "./spec";

export type PxRect = { x: number; y: number; w: number; h: number };

/** The finished (trimmed) size of each product, in inches, width x height. */
export const PRINT_TRIM_IN: Record<PrintProduct, { width: number; height: number }> = {
  "print-5x7": { width: 5, height: 7 },
  "print-6x9": { width: 6, height: 9 },
  "print-6x9-landscape": { width: 9, height: 6 },
};

export const PRINT_PRODUCT_LABELS: Record<PrintProduct, string> = {
  "print-5x7": "5 x 7 in card",
  "print-6x9": "6 x 9 in postcard (portrait)",
  "print-6x9-landscape": "6 x 9 in postcard (landscape)",
};

export function inchesToPx(inches: number, dpi = PRINT_DPI): number {
  return Math.round(inches * dpi);
}

export function pxToInches(px: number, dpi = PRINT_DPI): number {
  return px / dpi;
}

/** PDF points are 1/72 in. */
export function inchesToPoints(inches: number): number {
  return inches * 72;
}

export type PrintGeometry = {
  /** The whole file: trim + bleed on every edge. Always at (0,0). */
  bleed: PxRect;
  /** Where the printer cuts. */
  trim: PxRect;
  /** Where text, frames and the QR code stay. */
  safe: PxRect;
  dpi: number;
};

/** Bleed, trim and safe rectangles of a product, in pixels at 300 DPI. */
export function printGeometry(product: PrintProduct): PrintGeometry {
  const trimIn = PRINT_TRIM_IN[product];
  // Not rounded: 0.125in is 37.5px, and the cut line really is on the half
  // pixel. Rounding it would make the trim 1499 or 1501px instead of 5in.
  const bleedPx = PRINT_BLEED_IN * PRINT_DPI;
  const safePx = inchesToPx(PRINT_BLEED_IN + PRINT_SAFETY_IN);
  const width = inchesToPx(trimIn.width + PRINT_BLEED_IN * 2);
  const height = inchesToPx(trimIn.height + PRINT_BLEED_IN * 2);
  return {
    bleed: { x: 0, y: 0, w: width, h: height },
    trim: { x: bleedPx, y: bleedPx, w: width - bleedPx * 2, h: height - bleedPx * 2 },
    safe: { x: safePx, y: safePx, w: width - safePx * 2, h: height - safePx * 2 },
    dpi: PRINT_DPI,
  };
}

/** The same rectangle as a fraction of the file (0..1), for CSS overlays. */
export function rectAsFraction(r: PxRect, outer: PxRect): { left: number; top: number; width: number; height: number } {
  return {
    left: (r.x - outer.x) / outer.w,
    top: (r.y - outer.y) / outer.h,
    width: r.w / outer.w,
    height: r.h / outer.h,
  };
}

/**
 * Draws the card at print size into a canvas (created when not given).
 * Animated designs get their still frame: the print path never passes
 * `transparentBg`, so the card is drawn exactly as the flattened export is —
 * opaque background, banner art — with no motion layer.
 */
export function drawPrintCanvas(
  card: CardInput,
  product: PrintProduct,
  canvas: HTMLCanvasElement = document.createElement("canvas"),
): HTMLCanvasElement {
  drawCardToCanvas(canvas, card, 1, { size: PRINT_SIZES[product] });
  return canvas;
}

/** The print-ready PNG (trim + bleed, 300 DPI). Browser only. */
export async function renderPrintPng(card: CardInput, product: PrintProduct): Promise<Blob> {
  const canvas = drawPrintCanvas(card, product);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("print_export_failed");
  return blob;
}
