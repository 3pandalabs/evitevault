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
export const CARD_SIZES: Record<CardRatio, { width: number; height: number }> = {
  "4:5": { width: 1080, height: 1350 },
  "1:1": { width: 1080, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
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
