// Print-ready PDFs (printed cards plan, PR 2).
//
// The browser renders the card front at print size (web/src/lib/card/print.ts:
// 300 DPI, 0.125in bleed) and uploads the PNG; this wraps it into a one-page
// PDF at exact trim + bleed size, and builds the 6x9 postcard back, the 5x7
// card back and the two-sided (front + back) 5x7 file for Gelato. pdf-lib is
// pure JS (no native deps), so it runs in the API container as is.
//
// PDF units are points: 1in = 72pt. Origin is bottom-left.

import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont } from "pdf-lib";
import {
  PRINT_BLEED_IN,
  PRINT_DPI,
  PRINT_SAFE_INSET_IN,
  PRINT_TRIM_IN,
  type PrintProduct,
} from "../theme.js";

export const PT_PER_IN = 72;

export type InRect = { x: number; y: number; width: number; height: number };

/** The full file size of a product (trim + bleed), in inches. */
export function bleedSizeIn(product: PrintProduct): { width: number; height: number } {
  const t = PRINT_TRIM_IN[product];
  return { width: t.width + PRINT_BLEED_IN * 2, height: t.height + PRINT_BLEED_IN * 2 };
}

/** The pixel size the front PNG must be: the web's PRINT_SIZES. */
export function expectedPngSize(product: PrintProduct): { width: number; height: number } {
  const s = bleedSizeIn(product);
  return { width: Math.round(s.width * PRINT_DPI), height: Math.round(s.height * PRINT_DPI) };
}

/** Width and height from a PNG's IHDR chunk, without decoding it. */
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.length < 24 || sig.some((b, i) => png[i] !== b)) throw new Error("print_png_invalid");
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function setPrintBoxes(page: ReturnType<PDFDocument["addPage"]>, sizeIn: { width: number; height: number }) {
  const b = PRINT_BLEED_IN * PT_PER_IN;
  const w = sizeIn.width * PT_PER_IN;
  const h = sizeIn.height * PT_PER_IN;
  page.setBleedBox(0, 0, w, h);
  page.setTrimBox(b, b, w - b * 2, h - b * 2);
}

/**
 * One page at exact trim + bleed (5x7 card: 378 x 522pt; 6x9 postcard:
 * 450 x 666pt portrait or 666 x 450pt landscape), the PNG filling it edge to
 * edge, with TrimBox/BleedBox set for the printer. Refuses a PNG of any other
 * pixel size: a stretched or letterboxed front is a reprint at our cost.
 */
export async function buildCardPdf(png: Uint8Array, product: PrintProduct): Promise<Uint8Array> {
  const want = expectedPngSize(product);
  const got = pngSize(png);
  if (got.width !== want.width || got.height !== want.height) throw new Error("print_png_wrong_size");

  const sizeIn = bleedSizeIn(product);
  const doc = await PDFDocument.create();
  doc.setTitle("RsvpVault card");
  doc.setProducer("RsvpVault");
  const page = doc.addPage([sizeIn.width * PT_PER_IN, sizeIn.height * PT_PER_IN]);
  const image = await doc.embedPng(png);
  page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  setPrintBoxes(page, sizeIn);
  return doc.save();
}

/**
 * The 6x9 postcard FRONT for Lob, always landscape (666 x 450pt). Lob
 * renders only landscape 6x9 pages: a portrait page fails after create with
 * "We cannot render rotated pages. Page 1 is rotated" (live TEST-key check,
 * 2026-12-07), and a /Rotate entry is refused the same way. So a portrait
 * design ("print-6x9") is drawn turned 90 degrees clockwise on a landscape
 * page (the top of the design at the right edge); a landscape design is
 * buildCardPdf as is. Same PNG size check as buildCardPdf.
 */
export async function buildPostcardFrontPdf(png: Uint8Array, product: PrintProduct): Promise<Uint8Array> {
  if (product === "print-6x9-landscape") return buildCardPdf(png, product);
  if (product !== "print-6x9") throw new Error("print_front_unsupported_product");
  const want = expectedPngSize(product);
  const got = pngSize(png);
  if (got.width !== want.width || got.height !== want.height) throw new Error("print_png_wrong_size");

  const sizeIn = bleedSizeIn("print-6x9-landscape");
  const doc = await PDFDocument.create();
  doc.setTitle("RsvpVault postcard");
  doc.setProducer("RsvpVault");
  const page = doc.addPage([sizeIn.width * PT_PER_IN, sizeIn.height * PT_PER_IN]);
  const image = await doc.embedPng(png);
  // Rotating -90deg about (x, y) maps the image's (w, h) box to
  // [x, x + h] x [y - w, y]: with y = page height it fills the page exactly.
  page.drawImage(image, {
    x: 0,
    y: page.getHeight(),
    width: page.getHeight(),
    height: page.getWidth(),
    rotate: degrees(-90),
  });
  setPrintBoxes(page, sizeIn);
  return doc.save();
}

// ---------------------------------------------------------------------------
// 6x9 postcard back
// ---------------------------------------------------------------------------

/**
 * Lob's ink-free address zone on a 6x9 postcard back, in inches, measured on
 * the 9.25 x 6.25in file (bleed included), origin bottom-left: 4 x 2.375in,
 * 0.275in from the right edge and 0.25in from the bottom edge. From Lob's
 * postcard design specs (help.lob.com, "All other postcard sizes", checked
 * 2026-12-07). Lob prints the address, postage and barcode here; anything we
 * draw in it is covered or gets the piece rejected.
 */
export const LOB_6X9_ADDRESS_ZONE_IN: InRect = {
  x: 9.25 - 0.275 - 4,
  y: 0.25,
  width: 4,
  height: 2.375,
};

export const BACK_MESSAGE_MAX_CHARS = 500;
const MESSAGE_MAX_PT = 16;
const MESSAGE_MIN_PT = 9;
const MARK_TEXT = "Made with RsvpVault";

/** Keeps only characters the font can draw (the standard fonts are WinAnsi). */
export function printableText(font: PDFFont, text: string): string {
  const supported = new Set(font.getCharacterSet());
  let out = "";
  for (const ch of text.replace(/\r\n?/g, "\n")) {
    const cp = ch.codePointAt(0)!;
    if (ch === "\n" || supported.has(cp)) out += ch;
  }
  return out.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/** Greedy word wrap; honours the host's own line breaks. */
export function wrapLines(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ").filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      // A single word wider than the column is broken by character.
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

type PtRect = { x: number; y: number; width: number; height: number };

/**
 * The message wrapped to a box: shrinks from 16pt to 9pt to fit, then cuts
 * with an ellipsis if it still does not.
 */
export function fitLines(font: PDFFont, text: string, boxPt: PtRect): { lines: string[]; size: number; lineH: number } {
  let size = MESSAGE_MAX_PT;
  let lines = wrapLines(font, text, size, boxPt.width);
  while (size > MESSAGE_MIN_PT && lines.length * size * 1.35 > boxPt.height) {
    size -= 1;
    lines = wrapLines(font, text, size, boxPt.width);
  }
  const lineH = size * 1.35;
  const maxLines = Math.max(1, Math.floor(boxPt.height / lineH));
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    let last = lines[maxLines - 1];
    while (last.length > 1 && font.widthOfTextAtSize(`${last}…`, size) > boxPt.width) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.trimEnd()}…`;
  }
  return { lines, size, lineH };
}

/**
 * Where the host's message goes on the back, in inches: inside the safe area,
 * left of the address zone with a 0.25in gutter, and above the mark line.
 */
export function postcardMessageBoxIn(): InRect {
  const zone = LOB_6X9_ADDRESS_ZONE_IN;
  const left = PRINT_SAFE_INSET_IN;
  const right = zone.x - 0.25;
  const bottom = PRINT_SAFE_INSET_IN + 0.3; // the mark sits below
  const top = 6.25 - PRINT_SAFE_INSET_IN;
  return { x: left, y: bottom, width: right - left, height: top - bottom };
}

export function rectsOverlap(a: InRect, b: InRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * The 6x9 postcard back: always landscape (9.25 x 6.25in with bleed; the
 * address zone is defined on that orientation whatever the front's), host
 * message on the left, the address zone left blank, "Made with RsvpVault"
 * small at the bottom left. The message shrinks from 16pt to 9pt to fit, and
 * is cut with an ellipsis if it still does not.
 */
export async function buildPostcardBackPdf({
  message,
  product,
}: {
  message: string;
  product: PrintProduct;
}): Promise<Uint8Array> {
  if (product !== "print-6x9" && product !== "print-6x9-landscape") {
    throw new Error("print_back_unsupported_product");
  }
  const sizeIn = bleedSizeIn("print-6x9-landscape");
  const doc = await PDFDocument.create();
  doc.setTitle("RsvpVault postcard back");
  doc.setProducer("RsvpVault");
  const page = doc.addPage([sizeIn.width * PT_PER_IN, sizeIn.height * PT_PER_IN]);
  setPrintBoxes(page, sizeIn);

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const box = postcardMessageBoxIn();
  const boxPt = {
    x: box.x * PT_PER_IN,
    y: box.y * PT_PER_IN,
    width: box.width * PT_PER_IN,
    height: box.height * PT_PER_IN,
  };

  const text = printableText(font, message.slice(0, BACK_MESSAGE_MAX_CHARS));
  if (text) {
    const { lines, size, lineH } = fitLines(font, text, boxPt);
    let y = boxPt.y + boxPt.height - size;
    for (const line of lines) {
      page.drawText(line, { x: boxPt.x, y, size, font, color: rgb(0.13, 0.13, 0.15) });
      y -= lineH;
    }
  }

  page.drawText(MARK_TEXT, {
    x: PRINT_SAFE_INSET_IN * PT_PER_IN,
    y: PRINT_SAFE_INSET_IN * PT_PER_IN,
    size: 7,
    font,
    color: rgb(0.45, 0.45, 0.5),
  });

  return doc.save();
}

// ---------------------------------------------------------------------------
// 5x7 card back + the two-sided file (Gelato, ship to host)
// ---------------------------------------------------------------------------

/**
 * Gelato's file size for the 5R pack-of-10 card (product dimensions, checked
 * 2026-12-07): 133.4 x 182.4 mm including bleed. Our 5x7 file is 5.25 x 7.25in
 * = 133.35 x 184.15 mm (trim 5 x 7in = 127 x 177.8 mm, Gelato's 5R trim is
 * 127 x 178 mm). The width matches; Gelato's file is 1.75 mm shorter, i.e.
 * ~2.3 mm of bleed top and bottom instead of our 3.175 mm. buildTwoSidedPdf
 * crops the MediaBox to this size, centred, so the trim is untouched.
 */
export const GELATO_5X7_FILE_MM = { width: 133.4, height: 182.4 } as const;
export const MM_PER_IN = 25.4;

/**
 * The back of the 5x7 card (portrait, 5.25 x 7.25in with bleed): the host's
 * message centred in the safe area, "Made with RsvpVault" small at the bottom
 * centre. Same shrink-to-fit rules as the postcard back.
 */
export async function buildCardBackPdf5x7({ message }: { message: string }): Promise<Uint8Array> {
  const sizeIn = bleedSizeIn("print-5x7");
  const doc = await PDFDocument.create();
  doc.setTitle("RsvpVault card back");
  doc.setProducer("RsvpVault");
  const page = doc.addPage([sizeIn.width * PT_PER_IN, sizeIn.height * PT_PER_IN]);
  setPrintBoxes(page, sizeIn);
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Safe area, with room at the bottom for the mark (and side margins so the
  // text sits like a printed note, not edge to edge).
  const inset = (PRINT_SAFE_INSET_IN + 0.25) * PT_PER_IN;
  const markH = 0.4 * PT_PER_IN;
  const boxPt: PtRect = {
    x: inset,
    y: PRINT_SAFE_INSET_IN * PT_PER_IN + markH,
    width: page.getWidth() - inset * 2,
    height: page.getHeight() - PRINT_SAFE_INSET_IN * PT_PER_IN * 2 - markH - 0.25 * PT_PER_IN,
  };

  const text = printableText(font, message.slice(0, BACK_MESSAGE_MAX_CHARS));
  if (text) {
    const { lines, size, lineH } = fitLines(font, text, boxPt);
    // Vertically centred in the box; each line centred horizontally.
    const blockH = (lines.length - 1) * lineH + size;
    let y = boxPt.y + (boxPt.height + blockH) / 2 - size;
    for (const line of lines) {
      const w = font.widthOfTextAtSize(line, size);
      page.drawText(line, { x: boxPt.x + (boxPt.width - w) / 2, y, size, font, color: rgb(0.13, 0.13, 0.15) });
      y -= lineH;
    }
  }

  const markSize = 7;
  const markW = font.widthOfTextAtSize(MARK_TEXT, markSize);
  page.drawText(MARK_TEXT, {
    x: (page.getWidth() - markW) / 2,
    y: PRINT_SAFE_INSET_IN * PT_PER_IN,
    size: markSize,
    font,
    color: rgb(0.45, 0.45, 0.5),
  });
  return doc.save();
}

/**
 * One 2-page PDF from two one-page PDFs: page 1 the front, page 2 the back
 * (Gelato takes a two-sided product as one multi-page file). With `cropToMm`
 * each page's MediaBox/CropBox/BleedBox is cut to that size, centred (never
 * larger than the page); the TrimBox stays where it was.
 */
export async function buildTwoSidedPdf(
  front: Uint8Array,
  back: Uint8Array,
  opts: { cropToMm?: { width: number; height: number } } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("RsvpVault card (front, back)");
  doc.setProducer("RsvpVault");
  for (const bytes of [front, back]) {
    const src = await PDFDocument.load(bytes);
    if (src.getPageCount() !== 1) throw new Error("print_pdf_not_single_page");
    const [page] = await doc.copyPages(src, [0]);
    doc.addPage(page);
    if (opts.cropToMm) {
      const pw = page.getWidth();
      const ph = page.getHeight();
      const w = Math.min(pw, (opts.cropToMm.width / MM_PER_IN) * PT_PER_IN);
      const h = Math.min(ph, (opts.cropToMm.height / MM_PER_IN) * PT_PER_IN);
      const x = (pw - w) / 2;
      const y = (ph - h) / 2;
      page.setMediaBox(x, y, w, h);
      page.setCropBox(x, y, w, h);
      page.setBleedBox(x, y, w, h);
    }
  }
  return doc.save();
}
