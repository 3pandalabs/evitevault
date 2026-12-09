import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  BUSINESS_CARD_STYLE,
  GELATO_5X7_FILE_MM,
  LOB_6X9_ADDRESS_ZONE_IN,
  buildBusinessCardPdf,
  buildCardBackPdf5x7,
  buildCardPdf,
  buildPostcardBackPdf,
  buildPostcardFrontPdf,
  buildTwoSidedPdf,
  businessCardSizeIn,
  expectedPngSize,
  fitInBox,
  fitLine,
  logoKind,
  pngSize,
  postcardMessageBoxIn,
  printableText,
  rectsOverlap,
  wrapLines,
} from "./pdf.js";
import { PRINT_PRODUCTS } from "../theme.js";
import { BUSINESS_CARD_TEMPLATES } from "./businessCard.js";

// A real (tiny-to-encode) PNG: solid colour, 8-bit RGB, one zlib stream.
function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function solidPng(width: number, height: number): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + width * 3, 0xcc);
  row[0] = 0; // filter: none
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", new Uint8Array()),
    ]),
  );
}

test("expected PNG sizes match the web's PRINT_SIZES", () => {
  assert.deepEqual(expectedPngSize("print-5x7"), { width: 1575, height: 2175 });
  assert.deepEqual(expectedPngSize("print-6x9"), { width: 1875, height: 2775 });
  assert.deepEqual(expectedPngSize("print-6x9-landscape"), { width: 2775, height: 1875 });
});

test("pngSize reads IHDR and rejects non-PNG bytes", () => {
  assert.deepEqual(pngSize(solidPng(3, 2)), { width: 3, height: 2 });
  assert.throws(() => pngSize(new Uint8Array([1, 2, 3])), /print_png_invalid/);
});

const PAGE_PT: Record<string, [number, number]> = {
  "print-5x7": [378, 522], // 5.25 x 7.25in
  "print-6x9": [450, 666], // 6.25 x 9.25in
  "print-6x9-landscape": [666, 450],
};

for (const product of PRINT_PRODUCTS) {
  test(`buildCardPdf ${product}: one page at trim + bleed, parses back`, async () => {
    const { width, height } = expectedPngSize(product);
    const bytes = await buildCardPdf(solidPng(width, height), product);
    const doc = await PDFDocument.load(bytes);
    assert.equal(doc.getPageCount(), 1);
    const page = doc.getPage(0);
    const [w, h] = PAGE_PT[product];
    assert.equal(page.getWidth(), w);
    assert.equal(page.getHeight(), h);
    const trim = page.getTrimBox();
    assert.deepEqual(trim, { x: 9, y: 9, width: w - 18, height: h - 18 }); // 0.125in = 9pt
    assert.deepEqual(page.getBleedBox(), { x: 0, y: 0, width: w, height: h });
  });
}

test("buildCardPdf refuses a PNG of the wrong pixel size", async () => {
  await assert.rejects(buildCardPdf(solidPng(1080, 1350), "print-5x7"), /print_png_wrong_size/);
});

test("postcard front for Lob: always one landscape 9.25 x 6.25in page, no /Rotate, trim + bleed", async () => {
  for (const product of ["print-6x9", "print-6x9-landscape"] as const) {
    const { width, height } = expectedPngSize(product);
    const doc = await PDFDocument.load(await buildPostcardFrontPdf(solidPng(width, height), product));
    assert.equal(doc.getPageCount(), 1, product);
    const page = doc.getPage(0);
    assert.equal(page.getWidth(), 666, product);
    assert.equal(page.getHeight(), 450, product);
    assert.equal(page.getRotation().angle, 0, product);
    assert.deepEqual(page.getTrimBox(), { x: 9, y: 9, width: 648, height: 432 }, product);
  }
  await assert.rejects(buildPostcardFrontPdf(solidPng(1080, 1350), "print-6x9"), /print_png_wrong_size/);
  const { width, height } = expectedPngSize("print-5x7");
  await assert.rejects(buildPostcardFrontPdf(solidPng(width, height), "print-5x7"), /unsupported/);
});

test("postcard back: 9.25 x 6.25in landscape, parses back", async () => {
  for (const product of ["print-6x9", "print-6x9-landscape"] as const) {
    const bytes = await buildPostcardBackPdf({ message: "Can't wait to see you!\nLove, Ana", product });
    const doc = await PDFDocument.load(bytes);
    assert.equal(doc.getPageCount(), 1);
    assert.equal(doc.getPage(0).getWidth(), 666);
    assert.equal(doc.getPage(0).getHeight(), 450);
  }
});

test("postcard back: only for the 6x9 postcard", async () => {
  await assert.rejects(buildPostcardBackPdf({ message: "hi", product: "print-5x7" }), /unsupported/);
});

test("postcard back: survives a long message, emoji and non-Latin text", async () => {
  const message = `${"Join us for a night of music and food. ".repeat(40)} 🎉 नमस्ते Supercalifragilisticexpialidocious${"x".repeat(200)}`;
  const bytes = await buildPostcardBackPdf({ message, product: "print-6x9" });
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
  // Empty message: the mark alone.
  await buildPostcardBackPdf({ message: "   ", product: "print-6x9" });
});

test("the message box never touches Lob's address zone and stays in the safe area", () => {
  const box = postcardMessageBoxIn();
  assert.equal(rectsOverlap(box, LOB_6X9_ADDRESS_ZONE_IN), false);
  assert.ok(box.x >= 0.25 && box.y >= 0.25);
  assert.ok(box.x + box.width <= LOB_6X9_ADDRESS_ZONE_IN.x - 0.25 + 1e-9);
  assert.ok(box.y + box.height <= 6.25 - 0.25 + 1e-9);
});

test("Lob 6x9 address zone: 4 x 2.375in, 0.275in from the right, 0.25in from the bottom", () => {
  const z = LOB_6X9_ADDRESS_ZONE_IN;
  assert.equal(z.width, 4);
  assert.equal(z.height, 2.375);
  assert.ok(Math.abs(9.25 - (z.x + z.width) - 0.275) < 1e-9);
  assert.equal(z.y, 0.25);
});

test("printableText drops what Helvetica can't draw; wrapLines fits the width", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  assert.equal(printableText(font, "Party 🎉 time — café\r\nsee you"), "Party time — café\nsee you");
  const lines = wrapLines(font, "one two three four five six seven", 12, 60);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(font.widthOfTextAtSize(l, 12) <= 60);
});

test("5x7 card back: one portrait page at 5.25 x 7.25in, trim + bleed boxes", async () => {
  const bytes = await buildCardBackPdf5x7({ message: "Can't wait to see you!\nLove, Ana" });
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
  const page = doc.getPage(0);
  assert.equal(page.getWidth(), 378);
  assert.equal(page.getHeight(), 522);
  assert.deepEqual(page.getTrimBox(), { x: 9, y: 9, width: 360, height: 504 });
  // Long, emoji and empty messages still build.
  await buildCardBackPdf5x7({ message: `${"A long note for everyone. ".repeat(60)} 🎉 नमस्ते` });
  await buildCardBackPdf5x7({ message: "  " });
});

const MM_TO_PT = 72 / 25.4;

test("two-sided 5x7 for Gelato: 2 pages (front, back), cropped to 133.4 x 182.4mm, trim kept", async () => {
  const { width, height } = expectedPngSize("print-5x7");
  const front = await buildCardPdf(solidPng(width, height), "print-5x7");
  const back = await buildCardBackPdf5x7({ message: "See you there" });
  const doc = await PDFDocument.load(await buildTwoSidedPdf(front, back, { cropToMm: GELATO_5X7_FILE_MM }));
  assert.equal(doc.getPageCount(), 2);
  // Gelato's 133.4mm width is a hair over our 5.25in (378pt): capped at the page.
  const wantW = 378;
  const wantH = 182.4 * MM_TO_PT; // ~517.04pt, under our 522pt
  for (const page of doc.getPages()) {
    const mb = page.getMediaBox();
    assert.ok(Math.abs(mb.width - wantW) < 0.01, `width ${mb.width}`);
    assert.ok(Math.abs(mb.height - wantH) < 0.01, `height ${mb.height}`);
    assert.ok(Math.abs(mb.y - (522 - wantH) / 2) < 0.01);
    assert.deepEqual(page.getCropBox(), mb);
    // The 5 x 7in trim sits inside the cropped page, unchanged.
    const t = page.getTrimBox();
    assert.deepEqual(t, { x: 9, y: 9, width: 360, height: 504 });
    assert.ok(t.y >= mb.y && t.y + t.height <= mb.y + mb.height);
  }
});

test("two-sided without crop keeps both pages at full size; refuses multi-page inputs", async () => {
  const back = await buildCardBackPdf5x7({ message: "x" });
  const doc = await PDFDocument.load(await buildTwoSidedPdf(back, back));
  assert.equal(doc.getPageCount(), 2);
  for (const p of doc.getPages()) assert.deepEqual([p.getWidth(), p.getHeight()], [378, 522]);
  const two = await buildTwoSidedPdf(back, back);
  await assert.rejects(buildTwoSidedPdf(two, back), /print_pdf_not_single_page/);
});

// --- Business cards (admin only) --------------------------------------------

const CARD = {
  name: "Prachi Bhatnagar",
  title: "Co-founder",
  company: "3PandaLabs",
  email: "3pandas@3pandalabs.com",
  phone: "+1 (332) 316-8453",
  website: "3pandalabs.com",
  addressLine: "",
  template: "classic" as const,
};

test("business card: 2 pages (front, back) at 3.75 x 2.25in, 3.5 x 2in trim, for every template", async () => {
  assert.deepEqual(businessCardSizeIn(), { width: 3.75, height: 2.25 });
  for (const template of BUSINESS_CARD_TEMPLATES) {
    const doc = await PDFDocument.load(await buildBusinessCardPdf({ ...CARD, template }));
    assert.equal(doc.getPageCount(), 2, template);
    for (const page of doc.getPages()) {
      assert.equal(page.getWidth(), 270, template);
      assert.equal(page.getHeight(), 162, template);
      assert.deepEqual(page.getTrimBox(), { x: 9, y: 9, width: 252, height: 144 }, template);
      assert.deepEqual(page.getBleedBox(), { x: 0, y: 0, width: 270, height: 162 }, template);
      assert.equal(page.getRotation().angle, 0, template);
    }
  }
});

test("business card: a PNG logo is embedded on both templates' sides; bad logo bytes are refused", async () => {
  const withLogo = await PDFDocument.load(await buildBusinessCardPdf(CARD, solidPng(300, 120)));
  assert.equal(withLogo.getPageCount(), 2);
  const without = await buildBusinessCardPdf(CARD);
  assert.ok((await buildBusinessCardPdf(CARD, solidPng(300, 120))).length > without.length);
  await assert.rejects(buildBusinessCardPdf(CARD, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])), /business_card_logo_invalid/);
  // A PNG signature with a broken body is refused the same way.
  const broken = solidPng(10, 10).slice(0, 30);
  await assert.rejects(buildBusinessCardPdf(CARD, broken), /business_card_logo_invalid/);
});

test("business card: long, empty-optional and non-Latin fields still build", async () => {
  const doc = await PDFDocument.load(
    await buildBusinessCardPdf({
      ...CARD,
      name: "Bartholomew Maximilian Featherstonehaugh-Cholmondeley",
      title: "Chief Executive Officer and Head of Everything Else 🎉",
      company: "नमस्ते Extraordinarily Long Company Name Incorporated",
      phone: "",
      website: "",
      addressLine: "123 Very Long Street Name, Apartment 4567, Springfield, NY 10001",
      template: "minimal",
    }),
  );
  assert.equal(doc.getPageCount(), 2);
});

test("fitLine shrinks, then cuts with an ellipsis; logoKind and fitInBox", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const short = fitLine(font, "3pandalabs.com", 8, 5, 200);
  assert.deepEqual(short, { text: "3pandalabs.com", size: 8 });
  const shrunk = fitLine(font, "a".repeat(40), 10, 5, 120);
  assert.ok(shrunk.size < 10 && shrunk.size >= 5);
  assert.ok(font.widthOfTextAtSize(shrunk.text, shrunk.size) <= 120);
  const cut = fitLine(font, "word ".repeat(80), 10, 6, 100);
  assert.equal(cut.size, 6);
  assert.ok(cut.text.endsWith("…"));
  assert.ok(font.widthOfTextAtSize(cut.text, cut.size) <= 100);
  assert.equal(logoKind(solidPng(2, 2)), "png");
  assert.equal(logoKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0])), "jpg");
  assert.equal(logoKind(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0, 0, 0, 0, 0])), null);
  assert.deepEqual(fitInBox(300, 100, 60, 60), { width: 60, height: 20 });
  assert.deepEqual(fitInBox(100, 200, 60, 40), { width: 20, height: 40 });
  assert.deepEqual(fitInBox(0, 10, 60, 40), { width: 0, height: 0 });
});

test("business card colours: every template has valid hex colours for both sides", () => {
  for (const t of BUSINESS_CARD_TEMPLATES) {
    const s = BUSINESS_CARD_STYLE[t];
    for (const c of [...Object.values(s.front), ...Object.values(s.back)]) assert.match(c, /^#[0-9a-f]{6}$/);
  }
});
