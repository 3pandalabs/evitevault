// Business cards (admin only): pure helpers for the order page
// (app/dashboard/print/business-cards/page.tsx). The API builds the real PDF
// (api/src/lib/print/pdf.ts buildBusinessCardPdf); the preview here mirrors
// its words (businessCardLines) and colours (BUSINESS_CARD_STYLE), so keep the
// two in step. Tested in businessCard.test.ts.

import type { BusinessCardFields, BusinessCardTemplate, BusinessCardUploadType, BusinessCardUploadWarning } from "./api/host";

export const TEMPLATE_LABEL: Record<BusinessCardTemplate, string> = {
  classic: "Classic",
  bold: "Bold",
  minimal: "Minimal",
};

/** Same hex values as BUSINESS_CARD_STYLE in the API's pdf.ts. */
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

const one = (v: string) => v.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();

/** The words on each side, as the API prints them: blanks left off, website without its scheme. */
export function businessCardLines(c: BusinessCardFields): {
  front: { name: string; title: string; company: string; contacts: string[] };
  back: { company: string; website: string };
} {
  const website = one(c.website)
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  return {
    front: {
      name: one(c.name),
      title: one(c.title),
      company: one(c.company),
      contacts: [one(c.email).toLowerCase(), one(c.phone), website, one(c.addressLine)].filter(Boolean),
    },
    back: { company: one(c.company), website },
  };
}

/** What a problem code from the API means, in words. */
export const BUSINESS_CARD_ERROR_TEXT: Record<string, string> = {
  name_required: "Add a name.",
  company_required: "Add a company name.",
  bad_email: "That email address doesn't look right.",
  bad_phone: "That phone number doesn't look right.",
  bad_website: "That website doesn't look right (for example 3pandalabs.com).",
  too_long: "One of the lines is too long for a business card.",
  bad_template: "Pick a design.",
  bad_quantity: "Pick one of the quantities offered.",
  logo_invalid: "The logo must be a PNG or JPEG image.",
  logo_too_large: "The logo is too big (5 MB at most).",
  quote_failed: "Couldn't get a price from the printer. Check the address and try again.",
  address_incomplete: "That shipping address is incomplete.",
  ship_address_required: "Add the address to ship the cards to.",
  invalid_state: "Use a 2-letter US state code.",
  invalid_zip: "Use a 5 or 9 digit ZIP code.",
  print_unavailable: "Business cards can't be ordered right now.",
  checkout_failed: "Couldn't open checkout. Please try again.",
  upload_required: "Upload the front of your card.",
  upload_invalid: "That file couldn't be read. Use a PNG, JPEG or PDF.",
  upload_wrong_type: "That file isn't a PNG, JPEG or PDF.",
  upload_too_large: "That file is too big (10 MB at most).",
  pdf_pages: "A front PDF can have 1 page, or 2 (front, then back). A back PDF must have 1 page.",
  back_with_pdf: "Your front PDF already has a back (page 2): remove the separate back.",
  upload_failed: "Couldn't upload the file. Please try again.",
};

/** The one line about bleed, shown next to the uploads. */
export const BLEED_HINT = "Keep text 1/8 in from the edges: the outer edge is trimmed off.";

/** Upload cap, as the API's (the API checks it again). */
export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Where the trim line sits on the 3.75 x 2.25in bleed preview, in percent of
 * its width and height (1/8 in of bleed on every side).
 */
export const TRIM_INSET_PERCENT = { x: (0.125 / 3.75) * 100, y: (0.125 / 2.25) * 100 } as const;

/**
 * A w x h source scaled to COVER a boxW x boxH box, centred (it may overflow
 * on one axis), the way the API puts an uploaded side on the bleed page
 * (api/src/lib/print/pdf.ts coverRect). The preview draws PDF pages with it.
 */
export function coverRect(w: number, h: number, boxW: number, boxH: number): { x: number; y: number; width: number; height: number; scale: number } {
  const scale = Math.max(boxW / w, boxH / h);
  const width = w * scale;
  const height = h * scale;
  return { x: (boxW - width) / 2, y: (boxH - height) / 2, width, height, scale };
}

/**
 * Canvas pixel size for a preview box of cssW x cssH: sharp on high-dpi
 * screens, capped at 2x so a phone doesn't paint a huge bitmap.
 */
export function previewCanvasSize(cssW: number, cssH: number, devicePixelRatio: number): { width: number; height: number } {
  const k = Math.min(Math.max(devicePixelRatio || 1, 1), 2);
  return { width: Math.max(1, Math.round(cssW * k)), height: Math.max(1, Math.round(cssH * k)) };
}

/** What the preview box says when a PDF page can't be drawn. */
export function pdfPreviewErrorText(page: number, pages: number | null): string {
  if (pages !== null && page > pages) return `This PDF has no page ${page}.`;
  return `Couldn't draw page ${page} of this PDF here. The upload itself worked: the printer gets the file as uploaded.`;
}

/** The upload type from a file's type or name; null = not accepted for that side. */
export function uploadTypeOf(file: { type: string; name: string }, side: "front" | "back"): BusinessCardUploadType | null {
  const name = file.name.toLowerCase();
  const t =
    file.type === "image/png" || name.endsWith(".png")
      ? "image/png"
      : file.type === "image/jpeg" || /\.jpe?g$/.test(name)
        ? "image/jpeg"
        : file.type === "application/pdf" || name.endsWith(".pdf")
          ? "application/pdf"
          : null;
  void side; // both sides take PNG, JPEG or PDF (a back PDF must be 1 page: the API checks)
  return t;
}

/** A clear sentence for an upload warning. */
export function uploadWarningText(w: BusinessCardUploadWarning): string {
  switch (w.code) {
    case "vertical":
      return "This looks vertical, but the card prints horizontal (3.5 x 2 in): most of it will be cut off. Rotate it first.";
    case "aspect":
      return `This isn't 3.5 x 2 in in shape, so about ${w.croppedPercent}% of it is cut off to fill the card.`;
    case "low_resolution":
      return `This would print at about ${w.dpi} dpi, under 250: it may look blurry. Use a larger image if you have one.`;
    case "no_bleed":
      return "This PDF is exactly trim size with no bleed, so it is enlarged about 7% to fill the edges: anything near the edge may be cut.";
  }
}

/** "6 to 7 business days" style text for a shipping option. */
export function shippingDaysText(minDays: number, maxDays: number): string {
  if (minDays === maxDays) return `${maxDays} business day${maxDays === 1 ? "" : "s"}`;
  return `${minDays} to ${maxDays} business days`;
}

/** Whether a ship-to address has every required field (the API does the real check). */
export function shipToComplete(a: { name: string; addressLine1: string; city: string; region: string; postalCode: string }): boolean {
  return Boolean(a.name.trim() && a.addressLine1.trim() && a.city.trim() && /^[A-Za-z]{2}$/.test(a.region.trim()) && /^\d{5}(-?\d{4})?$/.test(a.postalCode.trim()));
}
