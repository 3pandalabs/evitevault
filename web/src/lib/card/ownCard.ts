// "Upload your own card" (2026-12-19).
//
// Many hosts already have a finished card (Canva, a designer, a photo of a
// printed one). Their artwork IS the card: we never crop or redraw it. We only
// add what makes it a working digital invitation: a QR code to the RSVP page,
// a "Scan or tap to RSVP" line and, if the host wants, the date, time and
// place. Three layouts:
//
//   - "strip"  (default): a clean white strip BELOW the artwork, so nothing
//              covers the design;
//   - "badge": a compact QR badge in a corner the host picks, on a white
//              rounded backing so it scans on any artwork;
//   - "none":  the artwork alone (the RSVP buttons are on the web page anyway).
//
// Every layout keeps the small "Made with RsvpVault / by 3PandaLabs" corner
// mark the designed cards carry (render.ts CARD_BRAND).
//
// The geometry is pure (unit tested in ownCard.test.ts); only the draw and
// blob functions at the bottom touch a canvas. Their output is uploaded as the
// event's ordinary card image, so the link preview, share and download paths
// downstream are the same as for a designed card.

import { fontStack, fontStackFor } from "../fontStacks";
import { CARD_BRAND, CARD_BRAND_BY } from "./render";

export const OWN_CARD_LAYOUTS = ["strip", "badge", "none"] as const;
export type OwnCardLayout = (typeof OWN_CARD_LAYOUTS)[number];
export const OWN_CARD_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export type OwnCardCorner = (typeof OWN_CARD_CORNERS)[number];

export const OWN_CARD_LAYOUT_LABELS: Record<OwnCardLayout, string> = {
  strip: "Details strip below",
  badge: "QR badge in a corner",
  none: "Image only",
};
export const OWN_CARD_CORNER_LABELS: Record<OwnCardCorner, string> = {
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

/** How the composite is made. Stored with the original's key in themeOverrides.ownCard. */
export type OwnCardSettings = {
  layout: OwnCardLayout;
  corner: OwnCardCorner;
  showDate: boolean;
  showTime: boolean;
  showPlace: boolean;
};

/** What the event stores (api/src/lib/theme.ts ownCardSchema). */
export type StoredOwnCard = OwnCardSettings & { key: string; width: number; height: number };

export const DEFAULT_OWN_CARD_SETTINGS: OwnCardSettings = {
  layout: "strip",
  corner: "bottom-right",
  showDate: true,
  showTime: true,
  showPlace: true,
};

// --- upload limits ---------------------------------------------------------

/** Largest file the picker accepts, before any downscaling. */
export const OWN_CARD_MAX_BYTES = 15 * 1024 * 1024;
/** The original is stored at most this many pixels on its long edge. */
export const OWN_CARD_MAX_EDGE = 4096;
/** Below this on the short edge the QR and text would be drawn from mush. */
export const OWN_CARD_MIN_EDGE = 300;
/** Widest/tallest shape accepted (4:1 either way): past it, it's a banner, not a card. */
export const OWN_CARD_MAX_ASPECT = 4;

/** Types the API can store (api/src/plugins/r2.ts ALLOWED_IMAGE_TYPES, minus AVIF for simplicity). */
export const OWN_CARD_STORED_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function isHeic(file: { type: string; name: string }): boolean {
  return /^image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** A reason the picked image can't be used as a card, or null. */
export function ownCardImageProblem(width: number, height: number): string | null {
  if (!(width > 0 && height > 0)) return "That image couldn't be read.";
  if (Math.min(width, height) < OWN_CARD_MIN_EDGE) {
    return `That image is too small (${width}×${height}). Use one at least ${OWN_CARD_MIN_EDGE} pixels on each side.`;
  }
  const aspect = width / height;
  if (aspect > OWN_CARD_MAX_ASPECT || aspect < 1 / OWN_CARD_MAX_ASPECT) {
    return "That image is very long and thin. Use a card shaped image (portrait, square or landscape).";
  }
  return null;
}

/** Size to store the original at: unchanged, or scaled down so the long edge is OWN_CARD_MAX_EDGE. */
export function downscaledSize(width: number, height: number, maxEdge = OWN_CARD_MAX_EDGE): { width: number; height: number; scaled: boolean } {
  const long = Math.max(width, height);
  if (long <= maxEdge) return { width, height, scaled: false };
  const k = maxEdge / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), scaled: true };
}

// --- composite geometry ----------------------------------------------------

export type Rect = { x: number; y: number; w: number; h: number };

/** The composite is drawn this wide (artwork scaled to it, aspect kept). */
export const COMPOSITE_MIN_WIDTH = 1080;
export const COMPOSITE_MAX_WIDTH = 2160;

/** Composite width and the artwork's drawn height. The artwork is never cropped. */
export function compositeArtSize(artWidth: number, artHeight: number): { width: number; artHeight: number } {
  const width = Math.min(COMPOSITE_MAX_WIDTH, Math.max(COMPOSITE_MIN_WIDTH, Math.round(artWidth)));
  return { width, artHeight: Math.round((width * artHeight) / artWidth) };
}

/**
 * The scale unit: 1 on a 1080px short side. Taken from the SHORT side so a
 * landscape card doesn't get a strip as tall as the art, and a tall portrait
 * card doesn't get a QR the size of a stamp.
 */
export function compositeUnit(width: number, artHeight: number): number {
  return Math.min(width, artHeight) / 1080;
}

/** The detail lines the strip prints under its heading, in order, skipping the ones switched off or empty. */
export function stripDetailLines(
  settings: Pick<OwnCardSettings, "showDate" | "showTime" | "showPlace">,
  details: { dateLine: string; timeLine: string; place: string | null },
): string[] {
  const out: string[] = [];
  if (settings.showDate && details.dateLine) out.push(details.dateLine);
  if (settings.showTime && details.timeLine) out.push(details.timeLine);
  if (settings.showPlace && details.place?.trim()) out.push(details.place.trim());
  return out;
}

export type StripLayout = {
  /** Top of the strip = bottom of the artwork. */
  y: number;
  height: number;
  pad: number;
  qr: Rect;
  text: { x: number; top: number; maxWidth: number; heading: number; detail: number; url: number; gap: number };
  brand: { x: number; baseline: number; size: number };
};

const STRIP = { pad: 44, qr: 210, heading: 40, detail: 30, url: 22, gap: 12, brand: 15, brandRow: 34 };

export function stripTextHeight(u: number, detailLines: number): number {
  return u * (STRIP.heading * 1.3 + detailLines * STRIP.detail * 1.4 + STRIP.gap + STRIP.url * 1.4);
}

/** The strip below the artwork: QR on the left, the heading, details and link beside it, brand mark bottom right. */
export function stripLayout(width: number, artHeight: number, detailLines: number): StripLayout {
  const u = compositeUnit(width, artHeight);
  const pad = STRIP.pad * u;
  const qrSize = STRIP.qr * u;
  const textH = stripTextHeight(u, detailLines);
  const content = Math.max(qrSize, textH);
  const brandRow = STRIP.brandRow * u;
  const height = Math.round(pad * 2 + content + brandRow);
  const textX = pad * 2 + qrSize;
  return {
    y: artHeight,
    height,
    pad,
    qr: { x: pad, y: artHeight + pad + (content - qrSize) / 2, w: qrSize, h: qrSize },
    text: {
      x: textX,
      top: artHeight + pad + (content - textH) / 2,
      maxWidth: width - textX - pad,
      heading: STRIP.heading * u,
      detail: STRIP.detail * u,
      url: STRIP.url * u,
      gap: STRIP.gap * u,
    },
    brand: { x: width - pad, baseline: artHeight + height - pad * 0.55, size: STRIP.brand * u },
  };
}

export type BadgeLayout = {
  badge: Rect;
  radius: number;
  qr: Rect;
  label: { x: number; baseline: number; size: number };
};

/** A compact QR badge on a white rounded backing, inset from the chosen corner of the artwork. */
export function badgeLayout(width: number, artHeight: number, corner: OwnCardCorner): BadgeLayout {
  const m = Math.min(width, artHeight);
  const qr = m * 0.16;
  const p = qr * 0.09;
  const label = qr * 0.115;
  const w = qr + p * 2;
  const h = qr + p * 2 + label * 1.5;
  const margin = m * 0.035;
  const x = corner.endsWith("left") ? margin : width - margin - w;
  const y = corner.startsWith("top") ? margin : artHeight - margin - h;
  return {
    badge: { x, y, w, h },
    radius: qr * 0.08,
    qr: { x: x + p, y: y + p, w: qr, h: qr },
    label: { x: x + w / 2, baseline: y + p + qr + label * 1.15, size: label },
  };
}

export type BrandOnArt = { side: "left" | "right"; x: number; baseline: number; size: number };

/**
 * The brand mark when it sits on the artwork (badge and image-only layouts):
 * bottom right, or bottom left when the badge already holds that corner.
 */
export function brandOnArt(width: number, artHeight: number, settings: Pick<OwnCardSettings, "layout" | "corner">): BrandOnArt {
  const m = Math.min(width, artHeight);
  const side: "left" | "right" = settings.layout === "badge" && settings.corner === "bottom-right" ? "left" : "right";
  const inset = m * 0.035;
  return {
    side,
    x: side === "left" ? inset : width - inset,
    baseline: artHeight - inset,
    size: m * 0.0135,
  };
}

/** Full composite canvas size for the settings. */
export function compositeSize(
  artWidth: number,
  artHeight: number,
  settings: OwnCardSettings,
  detailLines: number,
): { width: number; height: number; artHeight: number } {
  const { width, artHeight: drawnArt } = compositeArtSize(artWidth, artHeight);
  const strip = settings.layout === "strip" ? stripLayout(width, drawnArt, detailLines).height : 0;
  return { width, height: drawnArt + strip, artHeight: drawnArt };
}

// --- drawing (browser only) -------------------------------------------------

export type OwnCardInput = {
  art: CanvasImageSource;
  artWidth: number;
  artHeight: number;
  settings: OwnCardSettings;
  qr: CanvasImageSource | null;
  details: { dateLine: string; timeLine: string; place: string | null };
  url: string;
};

const INK = "#1f2937";
const MUTED = "#6b7280";

function roundRect(ctx: CanvasRenderingContext2D, { x, y, w, h }: Rect, r: number) {
  const c = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.arcTo(x + w, y, x + w, y + c, c);
  ctx.lineTo(x + w, y + h - c);
  ctx.arcTo(x + w, y + h, x + w - c, y + h, c);
  ctx.lineTo(x + c, y + h);
  ctx.arcTo(x, y + h, x, y + h - c, c);
  ctx.lineTo(x, y + c);
  ctx.arcTo(x, y, x + c, y, c);
  ctx.closePath();
}

/** Draws the composite into `canvas` at `scale` (composite px to canvas px). */
export function drawOwnCard(canvas: HTMLCanvasElement, input: OwnCardInput, scale = 1): void {
  const { settings, details } = input;
  const lines = settings.layout === "strip" ? stripDetailLines(settings, details) : [];
  const size = compositeSize(input.artWidth, input.artHeight, settings, lines.length);
  const { width: W, artHeight: AH } = size;
  canvas.width = Math.max(1, Math.round(W * scale));
  canvas.height = Math.max(1, Math.round(size.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingQuality = "high";

  // White under everything: a transparent PNG becomes a card on white, and
  // the JPEG export has no alpha to keep anyway.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, size.height);
  ctx.drawImage(input.art, 0, 0, W, AH);

  const body = fontStack("inter");
  ctx.textBaseline = "alphabetic";

  if (settings.layout === "strip") {
    const s = stripLayout(W, AH, lines.length);
    // Hairline between art and strip, so a white-edged card doesn't melt into it.
    ctx.fillStyle = "#e4e4e7";
    ctx.fillRect(0, s.y, W, Math.max(1, s.pad * 0.03));
    if (input.qr) ctx.drawImage(input.qr, s.qr.x, s.qr.y, s.qr.w, s.qr.h);

    const t = s.text;
    let y = t.top;
    ctx.textAlign = "left";
    ctx.fillStyle = INK;
    ctx.font = `600 ${t.heading}px ${body}`;
    ctx.fillText("Scan or tap to RSVP", t.x, y + t.heading * 0.95, t.maxWidth);
    y += t.heading * 1.3;
    for (const line of lines) {
      ctx.font = `400 ${t.detail}px ${fontStackFor("inter", line)}`;
      ctx.fillText(line, t.x, y + t.detail * 1.0, t.maxWidth);
      y += t.detail * 1.4;
    }
    y += t.gap;
    ctx.fillStyle = MUTED;
    ctx.font = `500 ${t.url}px ${body}`;
    ctx.fillText(input.url, t.x, y + t.url * 1.0, t.maxWidth);

    drawBrand(ctx, body, s.brand.x, s.brand.baseline, s.brand.size, "right", MUTED, W);
    return;
  }

  if (settings.layout === "badge" && input.qr) {
    const b = badgeLayout(W, AH, settings.corner);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.18)";
    ctx.shadowBlur = b.radius * 1.5;
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, b.badge, b.radius);
    ctx.fill();
    ctx.restore();
    ctx.drawImage(input.qr, b.qr.x, b.qr.y, b.qr.w, b.qr.h);
    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    ctx.font = `600 ${b.label.size}px ${body}`;
    ctx.fillText("Scan to RSVP", b.label.x, b.label.baseline, b.qr.w);
  }

  // Brand mark on the art: a faint white pill keeps it legible on any artwork.
  const br = brandOnArt(W, AH, settings);
  ctx.font = `400 ${br.size}px ${body}`;
  const textW = Math.min(ctx.measureText(CARD_BRAND).width, W * 0.3);
  const padX = br.size * 0.6;
  const pill: Rect = {
    x: br.side === "left" ? br.x - padX : br.x - textW - padX,
    y: br.baseline - br.size * 2.35 - br.size * 0.35,
    w: textW + padX * 2,
    h: br.size * 2.35 + br.size * 0.7,
  };
  ctx.fillStyle = "rgba(255,255,255,0.72)";
  roundRect(ctx, pill, br.size * 0.6);
  ctx.fill();
  drawBrand(ctx, body, br.x, br.baseline, br.size, br.side, INK, W);
}

function drawBrand(
  ctx: CanvasRenderingContext2D,
  font: string,
  x: number,
  baseline: number,
  size: number,
  side: "left" | "right",
  color: string,
  W: number,
) {
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = color;
  ctx.textAlign = side;
  ctx.font = `400 ${size}px ${font}`;
  ctx.fillText(CARD_BRAND, x, baseline - size * 1.25, W * 0.3);
  ctx.font = `400 ${size * 0.85}px ${font}`;
  ctx.fillText(CARD_BRAND_BY, x, baseline, W * 0.3);
  ctx.restore();
}

/** The composite as a JPEG (the artwork is a picture; WhatsApp recompresses anyway). */
export async function renderOwnCardToBlob(input: OwnCardInput): Promise<{ blob: Blob; contentType: "image/jpeg" }> {
  const canvas = document.createElement("canvas");
  drawOwnCard(canvas, input, 1);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error("card_export_failed");
  return { blob, contentType: "image/jpeg" };
}

/**
 * Prepares a picked file for storage: decoded (so HEIC works where the browser
 * can open it), checked, and re-encoded as JPEG only when it has to be (an
 * unsupported type, or larger than OWN_CARD_MAX_EDGE). Otherwise the file is
 * kept byte for byte.
 */
export async function prepareOwnCardFile(
  file: File,
  decode: (src: string) => Promise<HTMLImageElement>,
): Promise<{ blob: Blob; contentType: string; width: number; height: number; previewUrl: string }> {
  if (file.size > OWN_CARD_MAX_BYTES) {
    throw new Error("That file is over 15 MB. Export a smaller copy and try again.");
  }
  const heic = isHeic(file);
  if (!heic && !/^image\//.test(file.type)) {
    throw new Error("Use a JPG, PNG or WebP image.");
  }
  const url = URL.createObjectURL(file);
  let img: HTMLImageElement;
  try {
    img = await decode(url);
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(
      heic
        ? "This browser can't open HEIC photos. On iPhone, share the photo as JPG (or set Camera > Formats > Most Compatible) and upload that."
        : "That image couldn't be opened. Try a JPG, PNG or WebP.",
    );
  }
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const problem = ownCardImageProblem(w, h);
  if (problem) {
    URL.revokeObjectURL(url);
    throw new Error(problem);
  }

  const target = downscaledSize(w, h);
  if (!target.scaled && OWN_CARD_STORED_TYPES.includes(file.type)) {
    return { blob: file, contentType: file.type, width: w, height: h, previewUrl: url };
  }

  const canvas = document.createElement("canvas");
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("That image couldn't be processed.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, target.width, target.height);
  URL.revokeObjectURL(url);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error("That image couldn't be processed.");
  return {
    blob,
    contentType: "image/jpeg",
    width: target.width,
    height: target.height,
    previewUrl: URL.createObjectURL(blob),
  };
}
