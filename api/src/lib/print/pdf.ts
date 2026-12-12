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
import { BUSINESS_CARD_TRIM_IN, businessCardLines, type BusinessCard, type BusinessCardTemplate } from "./businessCard.js";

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
const MARK_TEXT = "Made with RsvpVault by 3PandaLabs";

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
    size: 6,
    font,
    color: rgb(0.6, 0.6, 0.64),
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
 * message centred in the safe area, "Made with RsvpVault" small in the bottom-right corner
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

  // Small, in the bottom-right corner (inside the safe area).
  const markSize = 6;
  const markW = font.widthOfTextAtSize(MARK_TEXT, markSize);
  page.drawText(MARK_TEXT, {
    x: page.getWidth() - PRINT_SAFE_INSET_IN * PT_PER_IN - markW,
    y: PRINT_SAFE_INSET_IN * PT_PER_IN,
    size: markSize,
    font,
    color: rgb(0.6, 0.6, 0.64),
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

// ---------------------------------------------------------------------------
// Business cards (admin only, businessCard.ts): 3.5 x 2in, two-sided, Gelato
// ---------------------------------------------------------------------------

/**
 * The business card file: 3.75 x 2.25in (the US 3.5 x 2in trim + 0.125in
 * bleed), TrimBox at the trim. Gelato's BX product is 88.91 x 50.81mm trim
 * (catalog business-cards, 2026-12-09); its bleed for this product is NOT
 * published in the catalog API, so we use our usual 0.125in (3.175mm).
 */
export function businessCardSizeIn(): { width: number; height: number } {
  return { width: BUSINESS_CARD_TRIM_IN.width + PRINT_BLEED_IN * 2, height: BUSINESS_CARD_TRIM_IN.height + PRINT_BLEED_IN * 2 };
}

/** Text and ink stay this far inside the TRIM (inches): cutting can drift ~1/16in. */
export const BUSINESS_CARD_SAFE_IN = 0.125;

/** The colours of each template (0..1 RGB). The web preview uses the same hex values. */
export const BUSINESS_CARD_STYLE: Record<
  BusinessCardTemplate,
  { front: { bg: string; ink: string; muted: string; accent: string }; back: { bg: string; ink: string; muted: string } }
> = {
  classic: {
    front: { bg: "#ffffff", ink: "#18181b", muted: "#52525b", accent: "#6d28d9" },
    back: { bg: "#6d28d9", ink: "#ffffff", muted: "#ede9fe" },
  },
  bold: {
    front: { bg: "#ffffff", ink: "#18181b", muted: "#52525b", accent: "#6d28d9" },
    back: { bg: "#18181b", ink: "#ffffff", muted: "#c4b5fd" },
  },
  minimal: {
    front: { bg: "#faf7f2", ink: "#1c1917", muted: "#57534e", accent: "#a8a29e" },
    back: { bg: "#faf7f2", ink: "#1c1917", muted: "#57534e" },
  },
};

function hex(c: string) {
  const n = parseInt(c.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * One line at the largest size from maxSize down to minSize that fits
 * maxWidth; still too wide at minSize = cut with an ellipsis. Text the font
 * can't draw is dropped first.
 */
export function fitLine(font: PDFFont, raw: string, maxSize: number, minSize: number, maxWidth: number): { text: string; size: number } {
  let text = printableText(font, raw).replace(/\n/g, " ");
  let size = maxSize;
  while (size > minSize && font.widthOfTextAtSize(text, size) > maxWidth) size -= 0.5;
  if (font.widthOfTextAtSize(text, size) > maxWidth) {
    while (text.length > 1 && font.widthOfTextAtSize(`${text}…`, size) > maxWidth) text = text.slice(0, -1);
    text = `${text.trimEnd()}…`;
  }
  return { text, size };
}

/** The logo's image type from its first bytes (PNG or JPEG only; pdf-lib embeds nothing else). */
export function logoKind(bytes: Uint8Array): "png" | "jpg" | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  return null;
}

/** A w x h image scaled to fit inside a box, keeping its shape. */
export function fitInBox(w: number, h: number, boxW: number, boxH: number): { width: number; height: number } {
  if (w <= 0 || h <= 0) return { width: 0, height: 0 };
  const k = Math.min(boxW / w, boxH / h);
  return { width: w * k, height: h * k };
}

/**
 * The two-sided business card for Gelato: ONE 2-page PDF, page 1 the front
 * (the person: name, title, contact lines), page 2 the back (the brand: logo
 * or company name, website). Text is vector (standard PDF fonts, Latin
 * only); the optional logo is a PNG or JPEG. Template colours in
 * BUSINESS_CARD_STYLE. Throws business_card_logo_invalid for other bytes.
 */
export async function buildBusinessCardPdf(card: BusinessCard, logo?: Uint8Array | null): Promise<Uint8Array> {
  const sizeIn = businessCardSizeIn();
  const doc = await PDFDocument.create();
  doc.setTitle(`${card.company} business card (front, back)`);
  doc.setProducer("RsvpVault");
  const style = BUSINESS_CARD_STYLE[card.template];
  const lines = businessCardLines(card);
  const minimal = card.template === "minimal";
  const fonts = {
    head: await doc.embedFont(minimal ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold),
    sub: await doc.embedFont(minimal ? StandardFonts.TimesRomanItalic : StandardFonts.Helvetica),
    body: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
  let image: Awaited<ReturnType<PDFDocument["embedPng"]>> | null = null;
  if (logo && logo.length) {
    const kind = logoKind(logo);
    if (!kind) throw new Error("business_card_logo_invalid");
    try {
      image = kind === "png" ? await doc.embedPng(logo) : await doc.embedJpg(logo);
    } catch {
      throw new Error("business_card_logo_invalid");
    }
  }

  const W = sizeIn.width * PT_PER_IN;
  const H = sizeIn.height * PT_PER_IN;
  const inset = (PRINT_BLEED_IN + BUSINESS_CARD_SAFE_IN) * PT_PER_IN; // 18pt from the file edge
  const box = { x0: inset, y0: inset, x1: W - inset, y1: H - inset };
  const page = (bg: string) => {
    const p = doc.addPage([W, H]);
    // Full bleed: the background runs to the file edge, past the trim.
    p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: hex(bg) });
    setPrintBoxes(p, sizeIn);
    return p;
  };
  const centred = (p: ReturnType<typeof page>, font: PDFFont, raw: string, max: number, min: number, y: number, color: string, width = box.x1 - box.x0) => {
    const t = fitLine(font, raw, max, min, width);
    if (!t.text) return;
    p.drawText(t.text, { x: (W - font.widthOfTextAtSize(t.text, t.size)) / 2, y, size: t.size, font, color: hex(color) });
  };

  // --- Front: the person ---------------------------------------------------
  const f = style.front;
  const front = page(f.bg);
  if (minimal) {
    // Centred: name, title, a short rule, then the contact lines.
    const contacts = lines.front.contacts;
    const blockH = 16 + (lines.front.title ? 11 : 0) + 10 + contacts.length * 9.5;
    let y = (H + blockH) / 2 - 14;
    centred(front, fonts.head, lines.front.name, 15, 9, y, f.ink);
    if (lines.front.title) {
      y -= 12;
      centred(front, fonts.sub, lines.front.title, 8.5, 6, y, f.muted);
    }
    y -= 9;
    front.drawLine({ start: { x: W / 2 - 18, y }, end: { x: W / 2 + 18, y }, thickness: 0.6, color: hex(f.accent) });
    for (const c of contacts) {
      y -= 10;
      centred(front, fonts.body, c, 7, 5.5, y, f.muted);
    }
  } else {
    const bold = card.template === "bold";
    let x0 = box.x0;
    if (bold) {
      // A full-bleed accent bar down the left edge.
      const bar = (PRINT_BLEED_IN + 0.3) * PT_PER_IN;
      front.drawRectangle({ x: 0, y: 0, width: bar, height: H, color: hex(f.accent) });
      x0 = bar + 0.18 * PT_PER_IN;
    }
    const width = box.x1 - x0;
    // Top: the logo (or the company name) at the left.
    if (image && !bold) {
      const s = fitInBox(image.width, image.height, 1.1 * PT_PER_IN, 0.3 * PT_PER_IN);
      front.drawImage(image, { x: x0, y: box.y1 - s.height, width: s.width, height: s.height });
    } else {
      const t = fitLine(fonts.bold, lines.front.company, 8.5, 6, width);
      front.drawText(t.text, { x: x0, y: box.y1 - t.size, size: t.size, font: fonts.bold, color: hex(f.accent) });
    }
    // Middle: name and title.
    const name = fitLine(fonts.head, lines.front.name, bold ? 15 : 13.5, 8, width);
    let y = box.y1 - 0.62 * PT_PER_IN;
    front.drawText(name.text, { x: x0, y, size: name.size, font: fonts.head, color: hex(bold ? f.accent : f.ink) });
    if (lines.front.title) {
      const t = fitLine(fonts.sub, lines.front.title, 8, 6, width);
      y -= t.size + 3;
      front.drawText(t.text, { x: x0, y, size: t.size, font: fonts.sub, color: hex(f.muted) });
    }
    if (!bold) {
      y -= 7;
      front.drawLine({ start: { x: x0, y }, end: { x: x0 + 0.4 * PT_PER_IN, y }, thickness: 1, color: hex(f.accent) });
    }
    // Bottom: the contact lines, upwards from the safe edge.
    const contacts = [...lines.front.contacts].reverse();
    let cy = box.y0;
    for (const c of contacts) {
      const t = fitLine(fonts.body, c, 7, 5.5, width);
      front.drawText(t.text, { x: x0, y: cy, size: t.size, font: fonts.body, color: hex(f.ink) });
      cy += 9.5;
    }
  }

  // --- Back: the brand -----------------------------------------------------
  const b = style.back;
  const back = page(b.bg);
  const hasSite = Boolean(lines.back.website);
  const midY = H / 2 + (hasSite ? 6 : 0);
  if (image) {
    const s = fitInBox(image.width, image.height, 1.6 * PT_PER_IN, 0.6 * PT_PER_IN);
    const pad = minimal ? 0 : 6;
    if (!minimal) {
      // A white plate behind the logo: logos are made for light backgrounds.
      back.drawRectangle({ x: (W - s.width) / 2 - pad, y: midY - s.height / 2 - pad, width: s.width + pad * 2, height: s.height + pad * 2, color: rgb(1, 1, 1) });
    }
    back.drawImage(image, { x: (W - s.width) / 2, y: midY - s.height / 2, width: s.width, height: s.height });
  } else {
    centred(back, fonts.head, lines.back.company, minimal ? 18 : 17, 9, midY - 6, b.ink);
  }
  if (hasSite) centred(back, fonts.body, lines.back.website, 7.5, 5.5, box.y0 + 4, b.muted);

  return doc.save();
}

// ---------------------------------------------------------------------------
// Business cards, "Upload my own": the admin's own front/back (PNG/JPEG) or a
// 1-2 page PDF, each side cover-scaled onto the bleed page, centred.
// ---------------------------------------------------------------------------

/** What uploaded bytes are, by their first bytes (never by name or header). */
export function uploadKind(bytes: Uint8Array): "png" | "jpg" | "pdf" | null {
  const k = logoKind(bytes);
  if (k) return k;
  // %PDF- (some writers put junk first; the spec allows it within 1 KB).
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  return head.includes("%PDF-") ? "pdf" : null;
}

/** Pixel size of a JPEG from its SOF marker, without decoding. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  if (logoKind(bytes) !== "jpg") throw new Error("print_jpeg_invalid");
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1];
    // Standalone markers carry no length.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) {
      i += marker === 0xff ? 1 : 2;
      continue;
    }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    // SOF0..SOF15 except DHT (C4), JPG (C8), DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
    }
    i += 2 + len;
  }
  throw new Error("print_jpeg_invalid");
}

/** A w x h source scaled to COVER a box, centred (it may overflow on one axis). */
export function coverRect(w: number, h: number, boxW: number, boxH: number): { x: number; y: number; width: number; height: number } {
  const k = Math.max(boxW / w, boxH / h);
  const width = w * k;
  const height = h * k;
  return { x: (boxW - width) / 2, y: (boxH - height) / 2, width, height };
}

export type UploadInspection =
  | { kind: "png" | "jpg"; widthPx: number; heightPx: number }
  | { kind: "pdf"; pages: { widthPt: number; heightPt: number }[] };

/** What an uploaded file is and how big. Throws business_card_upload_invalid for anything else. */
export async function inspectBusinessCardUpload(bytes: Uint8Array): Promise<UploadInspection> {
  const kind = uploadKind(bytes);
  try {
    if (kind === "png") {
      const s = pngSize(bytes);
      return { kind, widthPx: s.width, heightPx: s.height };
    }
    if (kind === "jpg") {
      const s = jpegSize(bytes);
      return { kind, widthPx: s.width, heightPx: s.height };
    }
    if (kind === "pdf") {
      const doc = await PDFDocument.load(bytes);
      return { kind, pages: doc.getPages().map((p) => ({ widthPt: p.getWidth(), heightPt: p.getHeight() })) };
    }
  } catch {
    // fall through
  }
  throw new Error("business_card_upload_invalid");
}

/**
 * The 2-page print file from an uploaded card. `front` is a PNG/JPEG or a PDF
 * of 1 or 2 pages (page 2 = the back). `back` is optional and may be a
 * PNG/JPEG or a 1-page PDF; it is refused with a 2-page front (that PDF
 * already carries its back). Every side is cover-scaled onto the
 * 3.75 x 2.25in bleed page, centred, over white; a missing back is a plain
 * white page (Gelato's 2-sided product takes 2 pages). Throws
 * business_card_upload_invalid (unreadable, encrypted, wrong type),
 * business_card_pdf_pages (front not 1-2 pages, back PDF not 1 page) or
 * business_card_back_with_pdf (a back with a 2-page front).
 */
export async function buildUploadedBusinessCardPdf(files: { front: Uint8Array; back?: Uint8Array | null }): Promise<Uint8Array> {
  const sizeIn = businessCardSizeIn();
  const W = sizeIn.width * PT_PER_IN;
  const H = sizeIn.height * PT_PER_IN;
  const doc = await PDFDocument.create();
  doc.setTitle("Business card (front, back)");
  doc.setProducer("RsvpVault");
  const blank = () => {
    const p = doc.addPage([W, H]);
    p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(1, 1, 1) });
    setPrintBoxes(p, sizeIn);
    return p;
  };
  const loadPdf = async (bytes: Uint8Array) => {
    try {
      const src = await PDFDocument.load(bytes);
      return { src, pages: src.getPageCount() };
    } catch {
      throw new Error("business_card_upload_invalid");
    }
  };
  // One side from page `i` of a PDF. An empty page (no content stream) prints
  // as the blank page it is; pdf-lib would only fail on it at save time.
  const drawPdfPage = async (src: PDFDocument, i: number) => {
    const page = blank();
    if (!src.getPage(i).node.Contents()) return;
    let embedded: Awaited<ReturnType<PDFDocument["embedPdf"]>>[number];
    try {
      [embedded] = await doc.embedPdf(src, [i]);
    } catch {
      throw new Error("business_card_upload_invalid");
    }
    page.drawPage(embedded, coverRect(embedded.width, embedded.height, W, H));
  };
  const drawImage = async (bytes: Uint8Array) => {
    const page = blank();
    const k = uploadKind(bytes);
    let img: Awaited<ReturnType<PDFDocument["embedPng"]>> | null = null;
    try {
      if (k === "png") img = await doc.embedPng(bytes);
      else if (k === "jpg") img = await doc.embedJpg(bytes);
    } catch {
      // fall through
    }
    if (!img) throw new Error("business_card_upload_invalid");
    page.drawImage(img, coverRect(img.width, img.height, W, H));
  };
  const back = files.back && files.back.length ? files.back : null;

  // Front.
  let frontPages = 1;
  if (uploadKind(files.front) === "pdf") {
    const { src, pages } = await loadPdf(files.front);
    frontPages = pages;
    if (frontPages < 1 || frontPages > 2) throw new Error("business_card_pdf_pages");
    if (frontPages === 2 && back) throw new Error("business_card_back_with_pdf");
    for (let i = 0; i < frontPages; i++) await drawPdfPage(src, i);
  } else {
    await drawImage(files.front);
  }

  // Back (unless the front PDF already brought page 2).
  if (frontPages === 1) {
    if (!back) blank();
    else if (uploadKind(back) === "pdf") {
      const { src, pages } = await loadPdf(back);
      if (pages !== 1) throw new Error("business_card_pdf_pages");
      await drawPdfPage(src, 0);
    } else await drawImage(back);
  }

  try {
    return await doc.save();
  } catch {
    // Embedding runs at save: a page pdf-lib can't copy is an unusable upload.
    throw new Error("business_card_upload_invalid");
  }
}
