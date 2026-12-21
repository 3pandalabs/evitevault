// The card renderer.
//
// One function draws the card, and both the live preview and the exported file
// call it. That is the whole point: a preview produced by a different code path
// than the export is a preview that lies, and the host only finds out after
// they have sent the image to two hundred people.
//
// It is deliberately Canvas 2D rather than html2canvas over a DOM preview:
//
//   - html2canvas reimplements a CSS engine, and this app's Tailwind v4 styles
//     are full of oklch()/color-mix(), which it cannot parse — it throws rather
//     than degrading;
//   - fonts loaded through document.fonts are available to ctx.font for free,
//     where an SVG-in-<img> rasterisation silently substitutes a fallback
//     unless every woff2 is inlined as base64;
//   - it removes a dependency from a bundle that ships to Cloudflare Workers.
//
// Nothing here touches the DOM or reads element sizes, so the same call
// produces a 380px preview and a 2160px export with identical layout.

import { fontStack, fontStackFor } from "../fontStacks";
import { graphemes, hasDevanagari } from "../hindi/script";
import {
  CARD_SIZES,
  clampFontScale,
  nearestCardRatio,
  type CardContent,
  type CardDesign,
  type CardPalette,
  type CardRatio,
  type CardSize,
} from "./spec";

export type CardFonts = {
  heading: string;
  body: string;
  /**
   * Host's "Heading size" / "Body size" (themeOverrides.fonts), a multiple of
   * the design's own size, 0.7–1.5. Absent = 1. Only the title and the detail
   * lines scale; the brand mark and the QR/link footer never do.
   */
  headingScale?: number;
  bodyScale?: number;
};

export type CardAssets = {
  /** The host's uploaded photo, already decoded. Null until they add one. */
  photo: CanvasImageSource | null;
  /** The template's SVG cover artwork, rasterised. Fills the hero when there is no photo. */
  art: CanvasImageSource | null;
  /**
   * The invitation's QR code, pre-rendered with a transparent background so the
   * card can paint its own quiet zone. Generated outside the renderer because a
   * QR is a pure function of the URL and `qrcode` already does it well.
   */
  qr: CanvasImageSource | null;
};

export type DrawCardOptions = {
  transparentBg?: boolean;
  heroArt?: boolean;
  darkInk?: boolean;
  /**
   * A diagonal "PREVIEW" mark across the whole card, for the signed-out
   * "try before you sign up" editor (/try). On-screen preview only: an
   * anonymous visitor never gets an export at all (Download, Share and Send
   * open the sign-up modal), and signed-in exports never pass this, so they
   * keep only the small corner brand mark.
   */
  watermark?: boolean;
  /**
   * Draw onto a canvas of this size instead of the design's own ratio — the
   * print sizes (spec.ts PRINT_SIZES). The background, a full-art frieze and
   * a full-bleed photo cover the whole canvas, bleed included; everything
   * laid out (hero frame, text, QR, footer) is drawn inside the `safeInset`
   * margin, with the hero proportions of the nearest screen ratio. Absent =
   * the design's own CARD_SIZES entry, drawn exactly as before.
   */
  size?: CardSize;
};

export type CardInput = {
  design: CardDesign;
  palette: CardPalette;
  fonts: CardFonts;
  content: CardContent;
  assets: CardAssets;
};

type Rect = { x: number; y: number; w: number; h: number };

/**
 * Draws one card, filling the context's card-unit coordinate space. The caller
 * is responsible for sizing the canvas and applying the scale transform — see
 * `drawCardToCanvas`.
 */
export function drawCard(
  ctx: CanvasRenderingContext2D,
  cardInput: CardInput,
  opts?: DrawCardOptions,
) {
  const size = opts?.size ?? CARD_SIZES[cardInput.design.ratio];
  // FW x FH is the whole canvas (bleed included for print); W x H is the box
  // the layout runs in, `inset` in from every edge. For the screen sizes the
  // inset is 0 and the two are the same, so the drawing is unchanged.
  const inset = size.safeInset ?? 0;
  const FW = size.width;
  const FH = size.height;
  const W = FW - inset * 2;
  const H = FH - inset * 2;
  // A print canvas has its own aspect: lay it out with the nearest stored
  // ratio's hero proportions (heroRect reads design.ratio for that only).
  const input: CardInput = opts?.size
    ? { ...cardInput, design: { ...cardInput.design, ratio: nearestCardRatio(W, H) } }
    : cardInput;
  const { design, palette } = input;

  ctx.clearRect(0, 0, FW, FH);
  // The one deliberate exception to "preview and export are identical": a live
  // preview sitting over an animated backdrop (AnimatedBackdrop) skips the
  // flat fill so the card's empty background shows the video through instead
  // of palette.bg — the exported/emailed file (renderCardToBlob) never passes
  // this, and always gets the normal opaque fill, since a flattened PNG/GIF
  // can't contain a playing video and must look right on its own.
  if (!opts?.transparentBg) {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, FW, FH);
  }

  const fullBleed = design.frame === "full";
  // On an animated backdrop the video IS the artwork: painting the template's
  // art banner (or the frieze) on top just covers the thing the host picked an
  // animated design for. The hero is skipped entirely — no frame, no art — and
  // the text centres over the whole card instead, unless the host uploaded a
  // photo, which is their own content and keeps its frame — or explicitly
  // picked a cover artwork (opts.heroArt), which is equally their own choice:
  // it draws inside the frame over the video rather than silently not
  // appearing. The export never passes transparentBg, so the flattened file
  // keeps the normal banner.
  const heroless = Boolean(opts?.transparentBg) && !input.assets.photo && !opts?.heroArt;
  // Frame "none" is the host's own version of heroless, on any background:
  // no frame, no artwork, no photo — just the words. The form refuses a
  // photo with it, so skipping the hero can never hide one.
  const noHero = heroless || design.frame === "none";
  // Chosen artwork over a live video keeps to its frame: the frieze across the
  // whole card (and the opaque text panel it needs) would bury the animation.
  const artOverVideo = Boolean(opts?.transparentBg) && Boolean(opts?.heroArt) && !input.assets.photo;
  // "full" art placement: the cover pattern becomes the whole card's backdrop
  // instead of being confined inside the frame — meaningless for frame "full",
  // which is already a full-bleed photo/scrim.
  const fullArt = design.artPlacement === "full" && !fullBleed && !artOverVideo;
  let hero = heroRect(design, W, H);

  // "match": shrink the frame to the photo's own aspect so the whole photo
  // shows with no crop and no bands. Only the bordered rectangular frames —
  // a circle or a full-bleed card has no spare box to shrink into.
  if (
    design.photoFit === "match" &&
    input.assets.photo &&
    (design.frame === "arch" || design.frame === "rounded")
  ) {
    hero = fitRectToAspect(hero, input.assets.photo);
  }

  // Paint the pattern across the whole card before anything else, so it shows
  // through the margins around the frame (and, for "circle", beside it) rather
  // than being clipped to the frame's own shape. drawHero skips redrawing it
  // inside the frame's clip once this is done.
  if (fullArt && input.assets.art && !noHero) {
    drawArtFrieze(ctx, input.assets.art, FW, FH);
  }

  // From here on, card units are the layout box: (0,0) is the safe area's
  // top-left corner. Restored at the end.
  ctx.save();
  ctx.translate(inset, inset);
  // A full-bleed photo runs to the canvas edge (into the bleed), not just to
  // the safe area: a white band at the trim is exactly what bleed prevents.
  if (fullBleed && inset > 0) hero = { x: -inset, y: -inset, w: FW, h: FH };

  if (!noHero) drawHero(ctx, input, hero, W, H, artOverVideo);

  // A solid panel under the text (and the footer below it) keeps the frieze
  // pattern from fighting with reading contrast: it stays visible around the
  // frame, the words sit on a clean card body. The animated backdrop is
  // deliberately NOT included here — it should show as the card's full
  // background, top to bottom, not just behind the hero — so a transparent
  // background instead gets light-coloured text with a shadow (below), the
  // same treatment "Full photo" already uses for text over a busy image.
  if (fullArt && !fullBleed && !noHero) {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(-inset, hero.y + hero.h, FW, H + inset - (hero.y + hero.h));
  }

  // Text sits below the hero, or over the lower half of a full-bleed photo —
  // or, with no hero at all (animated backdrop, no photo), centred over the
  // whole card: the video is the composition, the words sit on it.
  // The footer measures itself first so the stack is centred in what is
  // actually left, not in the space a card without a QR code would have had.
  const footerH = footerHeight(input, W, H);
  const top = fullBleed ? H * 0.44 : noHero ? H * 0.1 : hero.y + hero.h + H * 0.045;
  // Over a bright clip (opts.darkInk) white text washes out: keep the
  // palette's own dark ink and give it a white glow instead.
  const glow = Boolean(opts?.transparentBg && opts?.darkInk && !fullBleed);
  const lightInk = Boolean(opts?.transparentBg) && !glow;
  drawTextStack(ctx, input, { top, bottom: H - footerH, W, H }, lightInk, glow);
  drawFooter(ctx, input, W, H, lightInk);
  ctx.restore();
  if (opts?.watermark) drawPreviewWatermark(ctx, FW, FH);
}

/** Text of the signed-out preview mark (drawPreviewWatermark). */
export const PREVIEW_WATERMARK = "PREVIEW";

/**
 * The signed-out preview mark: the word repeated along the card's diagonal,
 * white with a dark outline so it reads on any palette or photo. Deliberately
 * large and hard to crop around; it is only ever drawn on screen.
 */
function drawPreviewWatermark(ctx: CanvasRenderingContext2D, W: number, H: number) {
  ctx.save();
  const angle = -Math.atan2(H, W);
  const diag = Math.hypot(W, H);
  const size = W * 0.13;
  ctx.translate(W / 2, H / 2);
  ctx.rotate(angle);
  ctx.font = `800 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  setTracking(ctx, size * 0.12);
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.06;
  ctx.strokeStyle = "rgba(24,24,27,0.35)";
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  // Three bands: the main one through the centre and one each side, so no
  // corner of the card is left clean.
  for (const dy of [-size * 2.6, 0, size * 2.6]) {
    ctx.strokeText(PREVIEW_WATERMARK, 0, dy, diag * 0.9);
    ctx.fillText(PREVIEW_WATERMARK, 0, dy, diag * 0.9);
  }
  setTracking(ctx, 0);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Hero
// ---------------------------------------------------------------------------

/**
 * How far the photo can travel inside its frame, in card units, at the current
 * zoom. The editor turns a drag in CSS pixels into a change in `offsetX/Y` with
 * this: zero overflow on an axis means the photo already fits and dragging that
 * way does nothing, which is exactly what should happen.
 */
export function photoOverflow(
  design: CardDesign,
  img: { width: number; height: number },
): { x: number; y: number } {
  const { width: W, height: H } = CARD_SIZES[design.ratio];
  const r = heroRect(design, W, H);
  if (!img.width || !img.height) return { x: 0, y: 0 };

  const scale = Math.max(r.w / img.width, r.h / img.height) * design.photo.zoom;
  return {
    x: Math.max(0, img.width * scale - r.w),
    y: Math.max(0, img.height * scale - r.h),
  };
}

/**
 * The size to rasterise the cover artwork at, for the "hero" placement
 * (confined inside the arch/circle/rounded frame — see drawHero's contain-fit
 * for the "full photo" frame exception).
 *
 * Rasterises at the artwork's OWN 800:300 aspect (coverArt's fixed viewBox),
 * not the hero box's — sizing the bitmap to the frame's own shape baked the
 * frame's crop into the PNG before the canvas draw ever ran, so the later
 * contain-fit in drawHero had nothing left to un-crop; the SVG's own
 * `preserveAspectRatio="slice"` had already cut the motif down to whatever
 * shape it was rasterised at. Letting the SVG keep its native proportions and
 * doing the fit (contain, not cover) at draw time is what actually shows the
 * whole motif. Sized to the hero box's larger dimension so neither axis gets
 * upscaled after the contain-fit shrinks it back down.
 */
export function heroArtSize(design: CardDesign): { width: number; height: number } {
  const { width: W, height: H } = CARD_SIZES[design.ratio];
  const r = heroRect(design, W, H);
  const width = Math.max(r.w, r.h / ART_VIEWBOX_RATIO);
  return { width: Math.round(width), height: Math.round(width * ART_VIEWBOX_RATIO) };
}

// The cover artwork's own viewBox (lib/coverArt.tsx: `viewBox="0 0 800 300"`,
// fixed across every motif). "full" placement rasterises one band at this
// aspect, full card width, and repeats it down the card — see drawArtFrieze.
const ART_VIEWBOX_RATIO = 300 / 800;

/**
 * The size to rasterise the cover artwork at for the current design: the
 * hero's own box normally (see heroArtSize), or one full-width band at the
 * artwork's own aspect when `artPlacement` is "full".
 *
 * Rasterising a single band and tiling it (drawArtFrieze), rather than
 * stretching the same 800×300 banner to cover the whole portrait card, is
 * the point: `preserveAspectRatio="slice"` on a 1080×1350 card scales the
 * banner up by ~4.5× to cover the height, so a one-off composition (a ring
 * motif, a turkey, a Bauhaus block — most of these aren't seamless tiles)
 * rendered as a tiny, unrecognisably zoomed-in sliver instead of the design.
 */
export function artRasterSize(design: CardDesign): { width: number; height: number } {
  if (design.artPlacement === "full" && design.frame !== "full") {
    const { width: W } = CARD_SIZES[design.ratio];
    return { width: W, height: Math.round(W * ART_VIEWBOX_RATIO) };
  }
  return heroArtSize(design);
}

/** Repeats a full-width art band down the card as a continuous frieze. */
function drawArtFrieze(ctx: CanvasRenderingContext2D, img: CanvasImageSource, W: number, H: number) {
  const bandH = Math.round(W * ART_VIEWBOX_RATIO);
  for (let y = 0; y < H; y += bandH) {
    ctx.drawImage(img, 0, y, W, bandH);
  }
}

function heroRect(design: CardDesign, W: number, H: number): Rect {
  if (design.frame === "full") return { x: 0, y: 0, w: W, h: H };

  const margin = W * 0.075;
  const h = H * HERO_HEIGHT[design.ratio];

  if (design.frame === "circle") {
    // Bounded by the hero's height budget, not just the card's width — a circle
    // sized purely off the width is 821 units tall on a 4:5 card and leaves the
    // text a third of the room the other frames get.
    const d = Math.min(W - margin * 3.2, h);
    return { x: (W - d) / 2, y: margin * 1.2, w: d, h: d };
  }
  // Arch and rounded share a rect; only the corner radii differ.
  return { x: margin, y: margin, w: W - margin * 2, h };
}

// The hero's share of the card. Was a flat 50%, which is what left the text
// stack overflowing into the footer on 4:5 — the most common ratio and the
// default. Every value here is "what is left over after the type fits", not a
// composition preference.
const HERO_HEIGHT: Record<CardRatio, number> = {
  "4:5": 0.44,
  "1:1": 0.4,
  "9:16": 0.38,
};

function drawHero(
  ctx: CanvasRenderingContext2D,
  input: CardInput,
  r: Rect,
  W: number,
  H: number,
  // Over an animated backdrop the frieze never runs (see artOverVideo in
  // drawCard), so the art must draw inside the frame even on "full" placement.
  forceHeroArt = false,
) {
  const { design, palette, assets } = input;
  const fullArt = design.artPlacement === "full" && design.frame !== "full" && !forceHeroArt;

  ctx.save();
  heroPath(ctx, design, r);
  ctx.clip();

  if (assets.photo) {
    // For "match", `r` has already been shrunk to the photo's aspect by the
    // caller, so cover fills it exactly — no crop, no bands. For "cover" it
    // fills and crops as before.
    drawCovered(ctx, assets.photo, r, design.photo);
  } else if (fullArt) {
    // The full-card backdrop drawn in drawCard already shows through this
    // clip at the right scale and position — drawing the art again here,
    // from a differently-sized bitmap, would double it up misaligned.
  } else if (assets.art) {
    // Cover-fit: the pattern fills the chosen shape edge to edge. Containing
    // it instead left the art as a letterboxed band across the shape (its own
    // background showing above and below) — on an animated backdrop that reads
    // as a stray white banner over the video. The motifs are composed centred
    // and full-height precisely so a centre crop works (see lib/coverArt), and
    // the bitmap is rasterised against the hero's own box (heroArtSize), so
    // the crop only trims the sides.
    drawCovered(ctx, assets.art, r, { zoom: 1, offsetX: 0, offsetY: 0 });
  } else {
    ctx.fillStyle = palette.accent;
    ctx.globalAlpha = 0.18;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1;
  }

  // A photo is arbitrary: it can be a white wall or a night sky, and the text
  // has to stay legible on both. On a full-bleed card the scrim is the only
  // thing standing between the message and an unreadable card, so it is always
  // drawn — the host controls how heavy it is, not whether it exists.
  if (design.frame === "full") {
    // Spans the hero rect: for "full" that is the whole card (0,0,W,H), or on
    // a print canvas the whole canvas including the bleed.
    const scrim = ctx.createLinearGradient(0, r.y + r.h * 0.25, 0, r.y + r.h);
    scrim.addColorStop(0, `rgba(0,0,0,${design.overlay * 0.25})`);
    scrim.addColorStop(0.45, `rgba(0,0,0,${design.overlay * 0.85})`);
    scrim.addColorStop(1, `rgba(0,0,0,${Math.min(0.92, design.overlay * 1.15)})`);
    ctx.fillStyle = scrim;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.restore();

  if (design.frame !== "full") {
    ctx.save();
    heroPath(ctx, design, r);
    ctx.strokeStyle = palette.accent;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = W * 0.004;
    ctx.stroke();
    ctx.restore();
  }
}

function heroPath(ctx: CanvasRenderingContext2D, design: CardDesign, r: Rect) {
  ctx.beginPath();
  switch (design.frame) {
    case "full":
      ctx.rect(r.x, r.y, r.w, r.h);
      break;
    case "circle":
      ctx.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, 0, Math.PI * 2);
      break;
    case "arch":
      // Top radius half the width, which turns the top edge into a semicircle.
      roundRectPath(ctx, r, [r.w / 2, r.w / 2, r.w * 0.06, r.w * 0.06]);
      break;
    default:
      roundRectPath(ctx, r, [r.w * 0.06, r.w * 0.06, r.w * 0.06, r.w * 0.06]);
  }
}

// Written out rather than using ctx.roundRect: the arch needs per-corner radii
// larger than half the height, which the built-in clamps differently across
// browsers, and a frame that renders one shape in Safari and another in Chrome
// is a support ticket about "the export doesn't match the preview".
function roundRectPath(
  ctx: CanvasRenderingContext2D,
  { x, y, w, h }: Rect,
  [tl, tr, br, bl]: [number, number, number, number],
) {
  const cap = (v: number) => Math.min(v, w / 2, h / 2);
  const [a, b, c, d] = [cap(tl), cap(tr), cap(br), cap(bl)];
  ctx.moveTo(x + a, y);
  ctx.lineTo(x + w - b, y);
  ctx.arcTo(x + w, y, x + w, y + b, b);
  ctx.lineTo(x + w, y + h - c);
  ctx.arcTo(x + w, y + h, x + w - c, y + h, c);
  ctx.lineTo(x + d, y + h);
  ctx.arcTo(x, y + h, x, y + h - d, d);
  ctx.lineTo(x, y + a);
  ctx.arcTo(x, y, x + a, y, a);
  ctx.closePath();
}

/**
 * Cover-fit with pan and zoom. The offsets are fractions of the overflow the
 * zoom produced (see cardPhotoSchema), so ±1 pans exactly to the edge and the
 * frame can never show background through a gap.
 */
function drawCovered(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  r: Rect,
  photo: CardDesign["photo"],
) {
  const { width: iw, height: ih } = intrinsicSize(img);
  if (!iw || !ih) return;

  const scale = Math.max(r.w / iw, r.h / ih) * photo.zoom;
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = r.x + (r.w - dw) / 2 + (photo.offsetX * Math.max(0, dw - r.w)) / 2;
  const dy = r.y + (r.h - dh) / 2 + (photo.offsetY * Math.max(0, dh - r.h)) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
}

/**
 * Shrinks `box` to the image's aspect ratio, fitting inside it and centred.
 * The frame (border, clip) and the photo then share this rect, so the whole
 * photo shows with no crop and no empty bands — the frame simply takes the
 * photo's shape. See photoFit "match" in card/spec.
 */
function fitRectToAspect(box: Rect, img: CanvasImageSource): Rect {
  const { width: iw, height: ih } = intrinsicSize(img);
  if (!iw || !ih) return box;

  const scale = Math.min(box.w / iw, box.h / ih);
  const w = iw * scale;
  const h = ih * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

function intrinsicSize(img: CanvasImageSource): { width: number; height: number } {
  if (img instanceof HTMLImageElement) return { width: img.naturalWidth, height: img.naturalHeight };
  if (typeof ImageBitmap !== "undefined" && img instanceof ImageBitmap) {
    return { width: img.width, height: img.height };
  }
  const el = img as HTMLCanvasElement;
  return { width: el.width ?? 0, height: el.height ?? 0 };
}

// ---------------------------------------------------------------------------
// Text
//
// Blocks are measured first and drawn second, then the whole stack is centred
// in the space left over. Drawing as we go and hoping it fits is what produces
// a card whose message runs off the bottom edge for exactly the host whose
// message is one line longer than the one it was designed against.
// ---------------------------------------------------------------------------

type Block =
  | { kind: "text"; lines: string[]; size: number; lineHeight: number; font: string; color: string; gap: number; tracking: number }
  | { kind: "rule"; gap: number; color: string; width: number };

// How far the type may shrink before dropping the message is the better trade.
// Below about 70% the date and place stop being readable at the size these are
// actually looked at — a thumbnail in a chat list.
const MIN_TEXT_SCALE = 0.7;

/**
 * Size multipliers for one layout attempt. With both host scales at 1 this is
 * exactly the old behaviour: everything at max(fit, 0.7).
 *
 * Each kind of text is floored at 70% of min(host scale, 1): a host who chose
 * 150% can be shrunk back to 70% of the design's size if the card is full (no
 * smaller than anyone else's text), and a host who chose 80% keeps 56% as the
 * floor — the same 70% headroom the fit always had, applied to their choice.
 */
export function textMultipliers(
  fonts: Pick<CardFonts, "headingScale" | "bodyScale">,
  fit: number,
): { heading: number; body: number; gap: number } {
  const hs = clampFontScale(fonts.headingScale);
  const bs = clampFontScale(fonts.bodyScale);
  return {
    heading: Math.max(hs * fit, MIN_TEXT_SCALE * Math.min(hs, 1)),
    body: Math.max(bs * fit, MIN_TEXT_SCALE * Math.min(bs, 1)),
    gap: Math.max(fit, MIN_TEXT_SCALE),
  };
}

/** The smallest useful `fit`: where heading and body have both hit their floors. */
export function minTextFit(fonts: Pick<CardFonts, "headingScale" | "bodyScale">): number {
  const hs = clampFontScale(fonts.headingScale);
  const bs = clampFontScale(fonts.bodyScale);
  return Math.min(
    MIN_TEXT_SCALE,
    (MIN_TEXT_SCALE * Math.min(hs, 1)) / hs,
    (MIN_TEXT_SCALE * Math.min(bs, 1)) / bs,
  );
}

// Bigger type wraps more, so it gets more lines before truncating: 150% gives
// a two-line block three lines. At or under 100% the limits are unchanged.
function moreLines(base: number, scale: number): number {
  return Math.max(base, Math.round(base * Math.max(1, scale)));
}

/**
 * Builds the stack at a given scale, optionally without the message.
 *
 * Separate from drawing because the layout has to be *measured* before it can
 * be placed: the caller tries this at successively smaller scales until the
 * result fits the space between the hero and the footer. Wrapping changes with
 * size — a title that took two lines at full size may take one at 0.8 — so the
 * blocks genuinely have to be rebuilt each time rather than scaled after the
 * fact.
 */
// Exported for the layout tests only.
export function buildBlocks(
  ctx: CanvasRenderingContext2D,
  input: CardInput,
  box: { W: number; H: number },
  fit: number,
  includeMessage: boolean,
  lightInk: boolean,
  glow = false,
): Block[] {
  const { design, palette, fonts, content } = input;
  const { W, H } = box;
  // Light-coloured ink is needed wherever text sits directly over an image or
  // video with no opaque panel behind it: the "Full photo" frame, and the
  // animated backdrop (see drawCard's lightInk).
  const onPhoto = design.frame === "full" || lightInk;

  const pad = W * 0.1;
  const contentW = W - pad * 2;
  const ink = onPhoto ? "#ffffff" : palette.text;
  // Over a bright clip the palette's muted ink is usually pale too and
  // vanishes into the video; the main ink (with the glow) stays readable.
  const inkMuted = onPhoto ? "rgba(255,255,255,0.82)" : glow ? palette.text : palette.muted;
  const accent = onPhoto ? "#ffffff" : palette.accent;

  // Type sizes and the gaps between blocks shrink together, so a tight card
  // reads as a smaller version of the same design rather than the same type
  // crammed into less room. `fit` is the shrink-to-fit factor (1 = no
  // shrinking); the host's heading/body sizes multiply on top of it, each
  // floored so fitting never takes text below 70% of what the host picked
  // (or of the design's size, when they picked bigger) — see textMultipliers.
  const m = textMultipliers(fonts, fit);
  const s = (v: number) => H * v * m.gap;
  const sh = (v: number) => H * v * m.heading;
  const sb = (v: number) => H * v * m.body;
  const hs = clampFontScale(fonts.headingScale);
  const bs = clampFontScale(fonts.bodyScale);

  const blocks: Block[] = [];

  if (design.eyebrow.trim()) {
    blocks.push(
      textBlock(ctx, design.eyebrow.toUpperCase(), {
        size: sb(0.021),
        weight: 500,
        font: fonts.body,
        color: accent,
        maxWidth: contentW,
        maxLines: 1,
        lineHeight: 1.2,
        gap: 0,
        tracking: 0.22,
      }),
    );
  }

  // The title is the one block allowed to change size: it is host-supplied and
  // unbounded, and a two-word title and a fourteen-word title should both look
  // deliberate. Everything else keeps its size and truncates.
  blocks.push(
    fittedTextBlock(ctx, content.title, {
      startSize: sh(design.ratio === "1:1" ? 0.058 : 0.064),
      minSize: sh(0.03),
      weight: 600,
      font: fonts.heading,
      // An explicit per-line colour (design.inks, host-picked on the greeting
      // form) wins over everything, including the forced white used on a
      // photo/video — the host picks it while looking at that exact preview.
      color: design.inks?.title ?? ink,
      maxWidth: contentW,
      maxLines: moreLines(3, hs),
      lineHeight: 1.15,
      gap: s(0.02),
      tracking: 0,
    }),
  );

  blocks.push({ kind: "rule", gap: s(0.024), color: accent, width: W * 0.11 });

  blocks.push(
    textBlock(ctx, content.dateLine, {
      size: sb(0.025),
      weight: 500,
      font: fonts.body,
      color: ink,
      maxWidth: contentW,
      maxLines: moreLines(2, bs),
      lineHeight: 1.35,
      gap: s(0.024),
      tracking: 0.02,
    }),
  );

  if (content.timeLine) {
    blocks.push(
      textBlock(ctx, content.timeLine, {
        size: sb(0.022),
        weight: 400,
        font: fonts.body,
        color: inkMuted,
        maxWidth: contentW,
        maxLines: moreLines(1, bs),
        lineHeight: 1.35,
        gap: s(0.008),
        tracking: 0.06,
      }),
    );
  }

  if (content.locationName) {
    blocks.push(
      textBlock(ctx, content.locationName, {
        size: sb(0.022),
        weight: 400,
        font: fonts.body,
        color: inkMuted,
        maxWidth: contentW,
        maxLines: moreLines(2, bs),
        lineHeight: 1.35,
        gap: s(0.013),
        tracking: 0,
      }),
    );
  }

  if (content.hostName) {
    blocks.push(
      textBlock(ctx, `${content.hostPrefix ?? "Hosted by"} ${content.hostName}`, {
        size: sb(0.019),
        weight: 400,
        font: fonts.body,
        color: design.inks?.host ?? inkMuted,
        maxWidth: contentW,
        maxLines: moreLines(1, bs),
        lineHeight: 1.3,
        gap: s(0.016),
        tracking: 0,
      }),
    );
  }

  if (includeMessage && design.showMessage && content.message?.trim()) {
    blocks.push(
      textBlock(ctx, content.message.trim(), {
        size: sb(0.019),
        weight: 400,
        font: fonts.body,
        color: design.inks?.message ?? inkMuted,
        maxWidth: contentW * 0.92,
        maxLines: moreLines(4, bs),
        lineHeight: 1.5,
        gap: s(0.022),
        tracking: 0,
      }),
    );
  }

  return blocks;
}

function stackHeight(blocks: Block[]): number {
  return blocks.reduce((sum, b) => sum + blockHeight(b) + b.gap, 0);
}

/**
 * Measures the text stack for the space between `box.top` and `box.bottom`,
 * shrinking it until it fits. Exported for the layout tests; drawTextStack is
 * the only real caller.
 */
export function layoutTextStack(
  ctx: CanvasRenderingContext2D,
  input: CardInput,
  box: { top: number; bottom: number; W: number; H: number },
  lightInk: boolean,
  glow = false,
): { blocks: Block[]; available: number; total: number; fit: number; includeMessage: boolean } {
  const available = box.bottom - box.top;

  // Shrink to fit, rather than overflowing into the footer.
  //
  // The previous version anchored an oversized stack to the top and let it run
  // off the bottom, on the theory that losing the message beat losing the
  // title. On a 4:5 card that theory is wrong in practice: the hero takes half
  // the height, so a perfectly ordinary event — title, date, time, place, host
  // — measures about 474 units against 299 available and lands squarely on top
  // of the QR code. Nothing is dropped silently now; it is scaled until it fits.
  //
  // The host's heading/body sizes (CardFonts.headingScale / bodyScale) go
  // through the same loop: a bigger size first wraps onto more lines
  // (moreLines), and only if the stack then overflows does `fit` come down —
  // by as much as it takes and no more, to the floors in textMultipliers.
  const minFit = minTextFit(input.fonts);
  const hostSized =
    clampFontScale(input.fonts.headingScale) !== 1 || clampFontScale(input.fonts.bodyScale) !== 1;
  let fit = 1;
  // The last fit that overflowed, in this pass (with or without the message).
  let overflowed = 1;
  let includeMessage = true;
  let blocks = buildBlocks(ctx, input, box, fit, includeMessage, lightInk, glow);

  // A host-set size can take a couple more steps to converge (it has further
  // to shrink); the design's own sizes keep the original budget.
  const steps = hostSized ? 12 : 8;
  for (let i = 0; i < steps; i++) {
    const total = stackHeight(blocks);
    if (total <= available) {
      // The proportional step overshoots whenever the smaller size also
      // unwraps a line (a two-line title becoming one): the stack then fits
      // with room to spare at type smaller than it had to be. Bisect back up
      // towards the last size that overflowed and keep the largest that fits.
      // Only for a host who set a size: a card at the design's own sizes
      // keeps laying out exactly as it always has (greetings are drawn live
      // for every recipient, so a change here would restyle sent cards).
      if (fit < overflowed && hostSized) {
        let lo = fit;
        let hi = overflowed;
        for (let j = 0; j < 6; j++) {
          const mid = (lo + hi) / 2;
          const tryBlocks = buildBlocks(ctx, input, box, mid, includeMessage, lightInk, glow);
          if (stackHeight(tryBlocks) <= available) {
            lo = mid;
            blocks = tryBlocks;
          } else {
            hi = mid;
          }
        }
        fit = lo;
      }
      break;
    }

    if (fit > minFit) {
      overflowed = fit;
      // Proportional step, nudged past the target so a stack whose wrapping
      // changes on the way down still converges inside the iteration budget.
      fit = Math.max(minFit, fit * (available / total) * 0.98);
    } else if (includeMessage) {
      // Out of scale headroom. The message is the one block that is genuinely
      // optional — it is the only thing here a guest can also read on the
      // invitation page itself — so it goes before the type gets illegible.
      includeMessage = false;
      fit = 1;
      overflowed = 1;
    } else {
      break;
    }
    blocks = buildBlocks(ctx, input, box, fit, includeMessage, lightInk, glow);
  }
  return { blocks, available, total: stackHeight(blocks), fit, includeMessage };
}

function drawTextStack(
  ctx: CanvasRenderingContext2D,
  input: CardInput,
  box: { top: number; bottom: number; W: number; H: number },
  lightInk: boolean,
  glow = false,
) {
  const { design } = input;
  const { W, H } = box;
  const onPhoto = design.frame === "full" || lightInk;
  const pad = W * 0.1;
  const { blocks, available } = layoutTextStack(ctx, input, box, lightInk, glow);

  const total = stackHeight(blocks);
  let y = box.top + Math.max(0, (available - total) / 2);
  if (total > available) y = box.top;

  const anchorX = design.align === "left" ? pad : design.align === "right" ? W - pad : W / 2;

  ctx.save();
  // Belt and braces. The shrink loop above should make this unreachable, but a
  // clip is a guarantee where a calculation is only an argument — and the thing
  // it guarantees is that text can never be painted over the QR code, which is
  // the one element on the card that stops working entirely when obscured.
  ctx.beginPath();
  ctx.rect(0, box.top, W, available);
  ctx.clip();

  ctx.textAlign = design.align === "center" ? "center" : design.align;
  ctx.textBaseline = "alphabetic";
  // Text over a photograph or video needs its own separation from the image;
  // the scrim (where there is one) handles the average case and this handles
  // the bright patch.
  if (onPhoto) {
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = H * 0.012;
  } else if (glow) {
    ctx.shadowColor = "rgba(255,255,255,0.95)";
    ctx.shadowBlur = H * 0.018;
  }

  for (const block of blocks) {
    y += block.gap;
    if (block.kind === "rule") {
      const x0 =
        design.align === "left" ? pad : design.align === "right" ? W - pad - block.width : (W - block.width) / 2;
      ctx.save();
      ctx.shadowColor = "transparent";
      ctx.fillStyle = block.color;
      ctx.globalAlpha = onPhoto ? 0.9 : 0.75;
      ctx.fillRect(x0, y, block.width, Math.max(2, H * 0.0022));
      ctx.restore();
      y += blockHeight(block);
      continue;
    }

    ctx.font = block.font;
    ctx.fillStyle = block.color;
    setTracking(ctx, block.tracking * block.size);
    // `y` tracks the top of the next line box; the baseline sits a half-leading
    // plus roughly one ascender below it. Approximating the ascender at 0.78em
    // rather than reading TextMetrics keeps the layout identical across the six
    // allowed fonts, which matters more here than being exact for one of them.
    const halfLeading = (block.size * (block.lineHeight - 1)) / 2;
    for (const line of block.lines) {
      ctx.fillText(line, anchorX, y + halfLeading + block.size * 0.78);
      y += block.size * block.lineHeight;
    }
    setTracking(ctx, 0);
  }
  ctx.restore();
}

// The footer is the only part of the card laid out from the bottom up, so its
// height has to be known before the text above it can be centred.
const URL_SIZE = 0.0165;
const BOTTOM_GAP = 0.035;
const QR_SIZE = 0.115;

// A small, quiet mark in a bottom corner of every card, invitation or greeting
// (Anil 2026-12-13: the old full-width "Generated by RsvpVault. Visit us at
// https://…" line was too loud for guests). The corner insets keep it inside
// the print safe area on every print size (0.25in from the trimmed edge):
// 4.5% of the height and 5.5% of the width are both more than that on the
// 6x9 postcard either way round and the 5x7 card.
export const CARD_BRAND = "Made with RsvpVault";
// Second, smaller line under it (the org's store suffix, brand_wordmark).
export const CARD_BRAND_BY = "by 3PandaLabs";
export const BRAND_INSET_Y = 0.045;
export const BRAND_INSET_X = 0.055;
export const BRAND_SIZE = 0.0085;

function footerHeight(input: CardInput, W: number, H: number): number {
  const base = H * BOTTOM_GAP + H * URL_SIZE * 1.5;
  const qr = input.design.showQr && input.assets.qr ? W * QR_SIZE + H * 0.022 : 0;
  return base + qr;
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  input: CardInput,
  W: number,
  H: number,
  lightInk: boolean,
) {
  const { design, palette, fonts, content, assets } = input;
  const onPhoto = design.frame === "full" || lightInk;
  const pad = W * 0.1;
  const urlSize = H * URL_SIZE;
  const urlBaseline = H - H * BOTTOM_GAP;

  ctx.save();

  if (design.showQr && assets.qr) {
    const s = W * QR_SIZE;
    const x =
      design.align === "left" ? pad : design.align === "right" ? W - pad - s : (W - s) / 2;
    const y = urlBaseline - urlSize * 1.6 - s;

    // A white panel under the code, always — not for looks but for scanning.
    // The quiet zone is part of the QR specification, and a code drawn straight
    // onto a photograph or a coloured background is one a phone gives up on.
    const quiet = s * 0.07;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    roundRectPath(
      ctx,
      { x: x - quiet, y: y - quiet, w: s + quiet * 2, h: s + quiet * 2 },
      [s * 0.08, s * 0.08, s * 0.08, s * 0.08],
    );
    ctx.fill();
    ctx.drawImage(assets.qr, x, y, s, s);
  }

  ctx.font = `500 ${urlSize}px ${fontStack(fonts.body)}`;
  ctx.fillStyle = onPhoto ? "rgba(255,255,255,0.75)" : palette.muted;
  ctx.textAlign = design.align === "center" ? "center" : design.align;
  ctx.textBaseline = "alphabetic";
  setTracking(ctx, urlSize * 0.08);
  const anchorX = design.align === "left" ? pad : design.align === "right" ? W - pad : W / 2;
  ctx.fillText(content.url, anchorX, urlBaseline, W * 0.86);

  // The brand mark: small and faint, in the bottom corner away from the
  // footer's alignment (right, unless the footer is right-aligned).
  const brandSize = H * BRAND_SIZE;
  const onLeft = design.align === "right";
  ctx.font = `400 ${brandSize}px ${fontStack(fonts.body)}`;
  ctx.fillStyle = onPhoto ? "rgba(255,255,255,0.8)" : palette.muted;
  ctx.globalAlpha = 0.6;
  ctx.textAlign = onLeft ? "left" : "right";
  setTracking(ctx, brandSize * 0.04);
  const brandX = onLeft ? W * BRAND_INSET_X : W - W * BRAND_INSET_X;
  const byBaseline = H - H * BRAND_INSET_Y;
  ctx.fillText(CARD_BRAND, brandX, byBaseline - brandSize * 1.25, W * 0.3);
  ctx.font = `400 ${brandSize * 0.85}px ${fontStack(fonts.body)}`;
  ctx.fillText(CARD_BRAND_BY, brandX, byBaseline, W * 0.3);
  ctx.globalAlpha = 1;
  ctx.restore();
}

// letterSpacing lands in Chrome 99 / Safari 17.4 / Firefox 127. Where it is
// missing the card renders with default tracking, which is a cosmetic
// difference, not a broken card — so it is set defensively rather than
// polyfilled by drawing character by character.
function setTracking(ctx: CanvasRenderingContext2D, px: number) {
  if ("letterSpacing" in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
  }
}

type TextOptions = {
  size: number;
  weight: number;
  /** A fontStacks key; the stack depends on the text (Hindi gets its own font). */
  font: string;
  color: string;
  maxWidth: number;
  maxLines: number;
  lineHeight: number;
  gap: number;
  tracking: number;
};

/**
 * Hindi letters are joined and carry marks above and below the line: letter
 * spacing pulls the joins apart, and a tight line height runs one line's lower
 * marks into the next line's upper ones. English lines are untouched.
 */
const HINDI_LINE_HEIGHT = 1.5;
export function lineMetrics(text: string, tracking: number, lineHeight: number): { tracking: number; lineHeight: number } {
  return hasDevanagari(text) ? { tracking: 0, lineHeight: Math.max(lineHeight, HINDI_LINE_HEIGHT) } : { tracking, lineHeight };
}

function textBlock(ctx: CanvasRenderingContext2D, text: string, o: TextOptions): Block {
  const font = `${o.weight} ${o.size}px ${fontStackFor(o.font, text)}`;
  const { tracking, lineHeight } = lineMetrics(text, o.tracking, o.lineHeight);
  ctx.save();
  ctx.font = font;
  setTracking(ctx, tracking * o.size);
  const lines = wrapText(ctx, text, o.maxWidth, o.maxLines);
  setTracking(ctx, 0);
  ctx.restore();

  return {
    kind: "text",
    lines,
    size: o.size,
    lineHeight,
    font,
    color: o.color,
    gap: o.gap,
    tracking,
  };
}

/** Shrinks until the text fits in `maxLines` without truncation, or bottoms out. */
function fittedTextBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  o: Omit<TextOptions, "size"> & { startSize: number; minSize: number },
): Block {
  let size = o.startSize;
  for (;;) {
    const block = textBlock(ctx, text, { ...o, size });
    const complete = block.kind === "text" && !block.lines[block.lines.length - 1]?.endsWith("…");
    if (complete || size <= o.minSize) return block;
    size = Math.max(o.minSize, size - o.startSize * 0.06);
  }
}

function blockHeight(b: Block): number {
  return b.kind === "rule" ? 2 : b.lines.length * b.size * b.lineHeight;
}

/** As many whole letters as `fits` allows, at least one. Never cuts a letter from its marks. */
function cutLetters(letters: string[], fits: (text: string) => boolean): number {
  let cut = letters.length;
  while (cut > 1 && !fits(letters.slice(0, cut).join(""))) cut--;
  return cut;
}

/**
 * Greedy word wrap, ellipsising once `maxLines` is reached. Long unbroken
 * strings (a URL someone pasted into the message) are broken mid-word rather
 * than allowed to overflow the card.
 */
export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];

  // A blank line the host typed is a paragraph break, not an empty line on the
  // card — vertical rhythm here comes from the block gaps.
  for (const paragraph of text.split(/\n+/)) {
    let current = "";

    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
        continue;
      }

      if (current) lines.push(current);
      // A single word wider than the card — a pasted URL, usually — still has
      // to go somewhere, so break it mid-word rather than overflow the frame.
      current = word;
      if (ctx.measureText(word).width > maxWidth) {
        let rest = graphemes(word);
        while (rest.length > 1 && ctx.measureText(rest.join("")).width > maxWidth) {
          const cut = cutLetters(rest, (t) => ctx.measureText(t).width <= maxWidth);
          lines.push(rest.slice(0, cut).join(""));
          rest = rest.slice(cut);
        }
        current = rest.join("");
      }
    }
    if (current) lines.push(current);
  }

  if (lines.length <= maxLines) return lines.length ? lines : [""];

  const kept = lines.slice(0, maxLines);
  const last = graphemes(kept[maxLines - 1]);
  const cut = cutLetters(last, (t) => ctx.measureText(`${t}…`).width <= maxWidth);
  kept[maxLines - 1] = `${last.slice(0, cut).join("").trimEnd()}…`;
  return kept;
}

// ---------------------------------------------------------------------------
// Canvas plumbing
// ---------------------------------------------------------------------------

/**
 * Sizes a canvas for the design and draws into it. `scale` is card units to
 * device pixels: the preview passes the CSS width it has, the export passes 1
 * or 2 for a 1080px or 2160px file.
 */
export function drawCardToCanvas(
  canvas: HTMLCanvasElement,
  input: CardInput,
  scale: number,
  opts?: DrawCardOptions,
): void {
  const { width: W, height: H } = opts?.size ?? CARD_SIZES[input.design.ratio];
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);

  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingQuality = "high";
  drawCard(ctx, input, opts);
}

/**
 * The exported file. JPEG when there is a photograph — a 2160×2700 PNG of a
 * photo is 6MB and WhatsApp recompresses it anyway — PNG when the card is flat
 * colour and text, where PNG is both smaller and sharper.
 */
export async function renderCardToBlob(
  input: CardInput,
  scale = 2,
): Promise<{ blob: Blob; contentType: "image/jpeg" | "image/png" }> {
  const canvas = document.createElement("canvas");
  drawCardToCanvas(canvas, input, scale);

  const contentType = input.assets.photo ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, contentType, 0.92),
  );
  if (!blob) throw new Error("card_export_failed");
  return { blob, contentType };
}

/**
 * The animated card's overlay (lib/animatedCard.ts): the card EXACTLY as the
 * live preview draws it over its <video> — `transparentBg` on, so the clip's
 * area stays transparent, with the same `darkInk` (isLightClip) and `heroArt`
 * the preview passes — as a PNG (alpha). The API lays it over the clip to make
 * the shared MP4. Scale 1 (1080 wide): the video is at most 1080 on its
 * longest side, so more pixels would only cost upload time.
 */
export async function renderCardOverlay(
  input: CardInput,
  opts: { darkInk?: boolean; heroArt?: boolean } = {},
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  drawCardToCanvas(canvas, input, 1, { transparentBg: true, darkInk: opts.darkInk, heroArt: opts.heroArt });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("card_overlay_failed");
  return blob;
}
