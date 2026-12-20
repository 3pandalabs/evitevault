// The card's coordinate system and the data it draws from.
//
// Everything the renderer needs is expressed here in *card units* — a fixed
// pixel grid per aspect ratio — and the canvas is scaled to fit. That is what
// lets the same draw code produce a 380px live preview and a 2160px export
// with identical layout: nothing measures the DOM, nothing depends on the
// device pixel ratio, and a font size of 84 means the same fraction of the
// card at every scale.
//
// The design values here mirror api/src/lib/theme.ts. That file is the
// authority — it validates what gets stored — and this one must not grow a
// knob the API would reject.

export type CardRatio = "4:5" | "1:1" | "9:16";
export type CardFrame = "arch" | "circle" | "rounded" | "full" | "none";
export type TextAlign = "left" | "center" | "right";

export type CardDesign = {
  ratio: CardRatio;
  frame: CardFrame;
  align: TextAlign;
  photo: { zoom: number; offsetX: number; offsetY: number };
  overlay: number;
  /**
   * Where the cover artwork's pattern lives. "hero" (default) confines it to
   * the arch/circle/rounded frame, with a flat palette.bg everywhere else —
   * the original look. "full" extends the same pattern across the whole
   * card as a continuous backdrop; the frame becomes just an outline on top
   * of it, and an uploaded photo still wins inside the frame either way.
   * Meaningless for frame "full", which is already a full-bleed photo/scrim.
   * Stored and validated server-side — see cardSchema in api/src/lib/theme.ts.
   */
  artPlacement: "hero" | "full";
  eyebrow: string;
  showMessage: boolean;
  showQr: boolean;
  /**
   * Per-line text colours, each optional. Unset falls back to the palette
   * (title → text, host and message lines → muted, white over a full-bleed
   * photo or an animated backdrop). Mirrors cardInksSchema in
   * api/src/lib/theme.ts.
   */
  inks?: { title?: string; host?: string; message?: string };
  /**
   * The fill behind the cover artwork, inside the arch/circle/rounded frame —
   * the shape's own background, separate from palette.bg (the card body). Unset
   * keeps the design's own background. Applied by colouring the rasterised
   * artwork's backdrop (the art cover-fits the shape, so its backdrop fills it),
   * so it needs no renderer change. Mirrors `shapeFill` in api/src/lib/theme.ts.
   */
  shapeFill?: string;
  /**
   * How an uploaded photo sits in its frame. "cover" (the default, used by
   * both the invitation and greeting designers) fills the frame and crops the
   * overflow — paired with drag-to-pan so the host frames the crop themselves.
   * "match" shrinks the frame itself to the photo's own aspect ratio so the
   * whole photo shows with no crop — currently unused (the greeting card
   * switched to cover + drag), kept for a design that wants it back.
   * Render-only: never stored or sent to the API, so it isn't part of
   * CardDesignOverrides.
   */
  photoFit?: "cover" | "match";
};

export type CardPalette = {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
};

/**
 * What the card says. Every field is read from the `events` row at draw time —
 * see the note in api/src/lib/theme.ts about why the design never keeps its own
 * copy of the title.
 */
export type CardContent = {
  title: string;
  hostName: string | null;
  /**
   * What precedes the host name — "Hosted by" for an invitation, "From" for a
   * greeting. Optional so every existing caller keeps the invitation wording.
   */
  hostPrefix?: string;
  dateLine: string;
  timeLine: string | null;
  locationName: string | null;
  message: string | null;
  /** Printed along the bottom edge, because a forwarded image is a dead end without it. */
  url: string;
};

/**
 * A stored design — every field optional, `photo` optional field by field.
 * Both layers that can override the defaults (a template's card, an event's
 * themeOverrides.card) have this shape, and it mirrors what the API accepts.
 */
export type CardDesignOverrides = Partial<Omit<CardDesign, "photo">> & {
  photo?: Partial<CardDesign["photo"]>;
};

export const DEFAULT_CARD: CardDesign = {
  ratio: "4:5",
  frame: "arch",
  align: "center",
  photo: { zoom: 1, offsetX: 0, offsetY: 0 },
  overlay: 0.35,
  artPlacement: "hero",
  eyebrow: "You're invited",
  showMessage: true,
  showQr: true,
};

// 1080 wide throughout: the width WhatsApp, Instagram and iMessage all
// downscale from without resampling twice.
//   4:5  — the portrait ratio that survives a feed crop intact
//   1:1  — safest for a WhatsApp status thumbnail
//   9:16 — full-screen stories
//
// The print sizes are render targets, not a ratio a design can store: a host
// designs at 4:5 (or 1:1 / 9:16) and the same design is drawn onto a print
// canvas at 300 DPI. Each print size includes 0.125in bleed on every edge
// (the strip the printer cuts off) and carries a `safeInset` — bleed plus a
// further 0.125in safety margin — that text, frames and the QR code stay
// inside, so trimming a little off-register never cuts into a word. The
// geometry (trim/bleed/safe rects, inches ↔ px) lives in ./print.ts.
export type PrintProduct = "print-5x7" | "print-6x9" | "print-6x9-landscape";
export type CardSizeId = CardRatio | PrintProduct;
export type CardSize = {
  width: number;
  height: number;
  /** Card units kept clear on every edge for layout. 0 (absent) for screen sizes. */
  safeInset?: number;
};

/** 300 DPI, 0.125in bleed, 0.125in safety: the US print norm (Lob, Gelato). */
export const PRINT_DPI = 300;
export const PRINT_BLEED_IN = 0.125;
export const PRINT_SAFETY_IN = 0.125;
const PRINT_SAFE_INSET = Math.round((PRINT_BLEED_IN + PRINT_SAFETY_IN) * PRINT_DPI); // 75 px

export const PRINT_SIZES: Record<PrintProduct, Required<CardSize>> = {
  // 5x7 flat card: 5.25 x 7.25 in with bleed.
  "print-5x7": { width: 1575, height: 2175, safeInset: PRINT_SAFE_INSET },
  // 6x9 postcard front, portrait: 6.25 x 9.25 in with bleed.
  "print-6x9": { width: 1875, height: 2775, safeInset: PRINT_SAFE_INSET },
  // The same postcard front, landscape: 9.25 x 6.25 in with bleed.
  "print-6x9-landscape": { width: 2775, height: 1875, safeInset: PRINT_SAFE_INSET },
};

export const CARD_SIZES: Record<CardSizeId, CardSize> = {
  "4:5": { width: 1080, height: 1350 },
  "1:1": { width: 1080, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  ...PRINT_SIZES,
};

export const RATIO_LABELS: Record<CardRatio, string> = {
  "4:5": "Portrait · 4:5",
  "1:1": "Square · 1:1",
  "9:16": "Story · 9:16",
};

export const FRAME_LABELS: Record<CardFrame, string> = {
  arch: "Arch",
  circle: "Circle",
  rounded: "Rounded",
  full: "Full bleed",
  // No hero at all: no frame, no artwork, no photo — just the text on the
  // card (or over the animated backdrop). A photo needs one of the shapes
  // above; the form enforces that.
  none: "No shape",
};

/**
 * Merges a stored override over the defaults. The API does the same merge
 * server-side (resolveTheme); this exists so the editor can work on a complete
 * object without waiting for a round trip after every change.
 */
export function resolveCardDesign(
  templateCard: CardDesignOverrides | undefined,
  overrides: CardDesignOverrides | undefined,
): CardDesign {
  // `photo` is rebuilt at each layer rather than spread with the rest: a
  // shallow spread of a partial photo would replace the whole object with
  // whichever single field was saved last, so dragging the photo would silently
  // reset the zoom.
  const base: CardDesign = {
    ...DEFAULT_CARD,
    ...(templateCard ?? {}),
    photo: { ...DEFAULT_CARD.photo, ...(templateCard?.photo ?? {}) },
  };
  return {
    ...base,
    ...(overrides ?? {}),
    photo: { ...base.photo, ...(overrides?.photo ?? {}) },
    // Same reason as photo: a nested object, so a shallow spread of the
    // override layer would drop the title colour the moment the host saved
    // only the message colour.
    inks: { ...(base.inks ?? {}), ...(overrides?.inks ?? {}) },
  };
}

/**
 * The colour to draw the QR modules in.
 *
 * The code is always drawn on a white quiet-zone panel — that panel is what
 * makes it scannable over a photograph — so the module colour has to contrast
 * with *white*, not with the theme's background. Taking `palette.text` on
 * trust is what produced a blank white square on Sangeet Night, whose ink is
 * `#fdf4ff` because it sits on dark aubergine everywhere else on the card.
 *
 * So: use the theme's own colours when they are dark enough to scan, and fall
 * back to near-black when they aren't. Threshold is 7:1 rather than the 4.5:1
 * of text contrast — a QR reader is working from a phone camera at an angle,
 * often off a screen, and there is no upside to a marginal code.
 */
export function qrInkFor(palette: Pick<CardPalette, "text" | "accent">): string {
  for (const candidate of [palette.text, palette.accent]) {
    if (contrastWithWhite(candidate) >= 7) return candidate;
  }
  return "#111827";
}

/** WCAG relative luminance. Accepts #rgb and #rrggbb. */
function relativeLuminance(hex: string): number {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (full.length !== 6) return 0;

  const channel = (i: number) => {
    const c = parseInt(full.slice(i * 2, i * 2 + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

/** Exported for the test that guards the invariant qrInkFor exists to hold. */
export function contrastWithWhite(hex: string): number {
  return 1.05 / (relativeLuminance(hex) + 0.05);
}

/** Wall-clock date and time in the event's own zone, not the viewer's. */
export function cardDateLines(
  startsAt: string,
  endsAt: string | null,
  timeZone: string,
): { dateLine: string; timeLine: string } {
  const start = new Date(startsAt);
  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  }).format(start);

  const time = (d: Date) =>
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone })
      .format(d)
      .toUpperCase();

  const end = endsAt ? new Date(endsAt) : null;
  return {
    dateLine: date,
    timeLine: end ? `${time(start)} – ${time(end)}` : time(start),
  };
}

/**
 * The stored ratio whose layout fits a box of this shape best, by aspect
 * (width / height). The layout's only ratio-specific knob is the hero's share
 * of the height, so a print canvas (5x7 is ~0.70, a landscape postcard ~1.5)
 * borrows the nearest screen ratio's proportions.
 */
export function nearestCardRatio(width: number, height: number): CardRatio {
  const aspect = width / height;
  let best: CardRatio = "4:5";
  let bestDiff = Infinity;
  for (const ratio of ["4:5", "1:1", "9:16"] as const) {
    const { width: w, height: h } = CARD_SIZES[ratio];
    const diff = Math.abs(Math.log(aspect / (w / h)));
    if (diff < bestDiff) {
      best = ratio;
      bestDiff = diff;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Text size: the designer's "Heading size" / "Body size" (2026-12-19).
//
// A multiple of the design's own type size, stored as
// themeOverrides.fonts.headingScale / bodyScale. Absent = 1, i.e. the card
// draws exactly as it did before the control existed. The API clamps to the
// same range (api/src/lib/theme.ts clampFontScale); the renderer clamps again
// so a hand-edited row can never blow the layout up.
// ---------------------------------------------------------------------------

export const FONT_SCALE_MIN = 0.7;
export const FONT_SCALE_MAX = 1.5;
export const FONT_SCALE_STEP = 0.05;

/** Any stored value to a usable scale: missing or junk = 1, else 0.7–1.5 to the hundredth. */
export function clampFontScale(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 1;
  return Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, Math.round(v * 100) / 100));
}

/**
 * The scale fields to store: only the ones that differ from 100%, so a host
 * who never touched the control (or reset it) saves exactly what they did
 * before it existed.
 */
export function fontScaleOverrides(fonts: {
  headingScale?: number;
  bodyScale?: number;
}): { headingScale?: number; bodyScale?: number } {
  const h = clampFontScale(fonts.headingScale);
  const b = clampFontScale(fonts.bodyScale);
  return { ...(h !== 1 ? { headingScale: h } : {}), ...(b !== 1 ? { bodyScale: b } : {}) };
}
