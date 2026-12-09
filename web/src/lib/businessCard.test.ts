import { describe, expect, it } from "vitest";
import {
  BUSINESS_CARD_STYLE,
  businessCardLines,
  coverRect,
  pdfPreviewErrorText,
  previewCanvasSize,
  shippingDaysText,
  shipToComplete,
  TRIM_INSET_PERCENT,
  uploadTypeOf,
  uploadWarningText,
} from "./businessCard";

const card = {
  name: " Prachi  Bhatnagar ",
  title: "Co-founder",
  company: "3PandaLabs",
  email: "3Pandas@3pandalabs.com",
  phone: "",
  website: "https://3pandalabs.com/",
  addressLine: "",
  template: "classic" as const,
};

describe("business card preview", () => {
  it("lays out the same lines as the API: blanks off, website cleaned", () => {
    expect(businessCardLines(card)).toEqual({
      front: { name: "Prachi Bhatnagar", title: "Co-founder", company: "3PandaLabs", contacts: ["3pandas@3pandalabs.com", "3pandalabs.com"] },
      back: { company: "3PandaLabs", website: "3pandalabs.com" },
    });
  });

  it("has a style for every template", () => {
    for (const t of ["classic", "bold", "minimal"] as const) {
      expect(BUSINESS_CARD_STYLE[t].front.bg).toMatch(/^#[0-9a-f]{6}$/);
      expect(BUSINESS_CARD_STYLE[t].back.bg).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("shipping days and address completeness", () => {
    expect(shippingDaysText(6, 7)).toBe("6 to 7 business days");
    expect(shippingDaysText(1, 1)).toBe("1 business day");
    const a = { name: "Prachi", addressLine1: "1 Main St", city: "New York", region: "NY", postalCode: "10001" };
    expect(shipToComplete(a)).toBe(true);
    expect(shipToComplete({ ...a, region: "New York" })).toBe(false);
    expect(shipToComplete({ ...a, postalCode: "1000" })).toBe(false);
    expect(shipToComplete({ ...a, city: " " })).toBe(false);
  });
});

describe("upload my own", () => {
  it("accepts PNG, JPEG and PDF fronts; backs are images only", () => {
    expect(uploadTypeOf({ type: "image/png", name: "a.png" }, "front")).toBe("image/png");
    expect(uploadTypeOf({ type: "", name: "card.JPG" }, "front")).toBe("image/jpeg");
    expect(uploadTypeOf({ type: "application/pdf", name: "card.pdf" }, "front")).toBe("application/pdf");
    expect(uploadTypeOf({ type: "application/pdf", name: "card.pdf" }, "back")).toBe("application/pdf");
    expect(uploadTypeOf({ type: "image/gif", name: "a.gif" }, "front")).toBeNull();
  });

  it("puts the trim line 1/8 in inside the 3.75 x 2.25 in bleed box", () => {
    expect(TRIM_INSET_PERCENT.x).toBeCloseTo(3.333, 2);
    expect(TRIM_INSET_PERCENT.y).toBeCloseTo(5.556, 2);
  });

  it("says each warning plainly", () => {
    expect(uploadWarningText({ code: "low_resolution", dpi: 177 })).toContain("177 dpi");
    expect(uploadWarningText({ code: "aspect", ratio: 1, croppedPercent: 40 })).toContain("40%");
    expect(uploadWarningText({ code: "vertical" })).toContain("vertical");
    expect(uploadWarningText({ code: "no_bleed" })).toContain("no bleed");
  });
});

describe("PDF page preview", () => {
  it("covers the bleed box, centred, like the API's coverRect", () => {
    // A 270 x 162 pt page (3.75 x 2.25 in) fills a 5:3 box exactly.
    expect(coverRect(270, 162, 500, 300)).toEqual({ x: 0, y: 0, width: 500, height: 300, scale: 500 / 270 });
    // A trim-size page (252 x 144) is wider than 5:3: height fills, sides overflow equally.
    const r = coverRect(252, 144, 500, 300);
    expect(r.height).toBeCloseTo(300);
    expect(r.width).toBeCloseTo(525);
    expect(r.x).toBeCloseTo(-12.5);
    expect(r.y).toBeCloseTo(0);
    // A portrait page: width fills, top and bottom overflow equally.
    const p = coverRect(162, 270, 500, 300);
    expect(p.width).toBeCloseTo(500);
    expect(p.y).toBeCloseTo((300 - p.height) / 2);
    expect(p.y).toBeLessThan(0);
  });

  it("sizes the canvas for the screen, between 1x and 2x", () => {
    expect(previewCanvasSize(448, 268.8, 1)).toEqual({ width: 448, height: 269 });
    expect(previewCanvasSize(448, 268.8, 1.5)).toEqual({ width: 672, height: 403 });
    expect(previewCanvasSize(448, 268.8, 3)).toEqual({ width: 896, height: 538 });
    expect(previewCanvasSize(448, 268.8, 0)).toEqual({ width: 448, height: 269 });
    expect(previewCanvasSize(0, 0, 2)).toEqual({ width: 1, height: 1 });
  });

  it("says what went wrong when a page can't be drawn", () => {
    expect(pdfPreviewErrorText(2, 1)).toBe("This PDF has no page 2.");
    expect(pdfPreviewErrorText(1, null)).toMatch(/^Couldn't draw page 1 of this PDF here\. The upload itself worked/);
    expect(pdfPreviewErrorText(2, 2)).toMatch(/^Couldn't draw page 2/);
  });
});
