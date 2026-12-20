import { z } from "zod";

// Themes are stored as jsonb (see db/schema.ts) so adding a design knob doesn't
// need a migration, but they are still validated on the way in — the values are
// interpolated into CSS custom properties on the public invitation page, and an
// unvalidated string there is a stylesheet injection.
const hexColor = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "must be a hex colour like #1f2937");

// Font choices are an allowlist rather than free text for the same reason, and
// because each maps to a font actually bundled by the web app.
export const FONT_CHOICES = [
  // Sans-serif
  "inter",
  "dm-sans",
  "space-grotesk",
  "poppins",
  "montserrat",
  "raleway",
  "work-sans",
  "nunito",
  "josefin-sans",
  "quicksand",
  "outfit",
  // Serif
  "playfair",
  "lora",
  "cormorant",
  "merriweather",
  "eb-garamond",
  "crimson-text",
  "abril-fatface",
  // Script / display
  "dancing-script",
  "caveat",
  "pacifico",
  "great-vibes",
  "lobster",
  "bebas-neue",
] as const;

export const LAYOUTS = ["classic", "poster", "minimal", "photo"] as const;

// Built-in cover artwork, drawn as SVG in the host's chosen palette rather than
// shipped as image files: a photograph would need a licence, a CDN and a
// per-template asset pipeline, where a pattern in the template's own colours
// costs nothing and can never clash with it. An event with no uploaded photo
// renders its template's artwork instead of a blank hero.
//
// An allowlist for the same reason the fonts are one — the name selects a
// component in web/src/lib/coverArt.tsx, and anything outside this list would
// render nothing.
export const COVER_ART = [
  "plain",
  "marigold",
  "diyas",
  "mandala",
  "rings",
  "petals",
  "stars",
  "confetti",
  "balloons",
  "home",
  "palms",
  "stripes",
  "pumpkins",
  "turkey",
  "happy-turkey",
  "pine",
  "snowflakes",
  // Muse-generated set (2026), one per occasion.
  "arched-florals",
  "confetti-arcs",
  "autumn-harvest",
  "pine-berry",
  "sunburst",
  "balloon-cluster",
  "tiered-cake",
  "diya-marigold",
  "house-key",
  "cocktail-coupe",
  "single-stem",
  // Muse premium batch (2026), one per style.
  "deco-fan",
  "pattern-band",
  "mono-rule",
  "wash-blooms",
  "starburst-boomerang",
  "foil-laurel",
  "sketch-wreath",
  "bauhaus-shapes",
] as const;

// ---------------------------------------------------------------------------
// The shareable card.
//
// A card is a *rendering* of the event, not a second copy of it: the title,
// date, host, location and message all come from the `events` row at draw
// time. Nothing here duplicates them. The moment a card stores its own copy of
// the title, a host edits the event, and the image they send to WhatsApp says
// something the invitation page doesn't — so this object holds composition
// only, plus one piece of decorative copy (`eyebrow`) that exists nowhere else.
//
// The flattened PNG/JPEG this produces lives in `events.card_image_key`. It is
// a derived artifact — a share asset and the link-preview image — never the
// source of truth. Losing it costs one re-render.
// ---------------------------------------------------------------------------

export const CARD_RATIOS = ["4:5", "1:1", "9:16"] as const;

// Print render targets (printed cards plan, PR 2). Not a ratio a design can
// store — a design is drawn onto these at 300 DPI — so they are not in
// cardSchema. Each is the trimmed size plus 0.125in bleed on every edge; the
// layout keeps a further 0.125in inside the trim (PRINT_SAFE_INSET_IN).
// Mirrored by web/src/lib/card/spec.ts PRINT_SIZES (pixels) and
// web/src/lib/card/print.ts PRINT_TRIM_IN; this is the authority.
export const PRINT_PRODUCTS = ["print-5x7", "print-6x9", "print-6x9-landscape"] as const;
export type PrintProduct = (typeof PRINT_PRODUCTS)[number];
export const PRINT_DPI = 300;
export const PRINT_BLEED_IN = 0.125;
export const PRINT_SAFE_INSET_IN = 0.25; // bleed + 0.125in safety
/** Finished (trimmed) size in inches, width x height. */
export const PRINT_TRIM_IN: Record<PrintProduct, { width: number; height: number }> = {
  // 5 x 7in = 127 x 177.8mm: Gelato's 5R trim (127 x 178mm). Gelato's file is
  // 133.4 x 182.4mm; lib/print/pdf.ts crops the 5x7 MediaBox to it.
  "print-5x7": { width: 5, height: 7 },
  "print-6x9": { width: 6, height: 9 },
  "print-6x9-landscape": { width: 9, height: 6 },
};
// How the photo is masked. "full" is the full-bleed variant: the photo becomes
// the whole card and the text sits on a scrim over it.
export const CARD_FRAMES = ["arch", "circle", "rounded", "full", "none"] as const;
export const TEXT_ALIGNMENTS = ["left", "center", "right"] as const;

// Photo placement inside its frame, in frame-relative units, so the same
// numbers survive a change of ratio or frame and mean the same thing at
// preview scale as at export scale. offset is a fraction of the overflow the
// zoom created, clamped to ±1 — there is no way to express "photo dragged off
// the card", which is the only bad state a free pixel offset would allow.
export const cardPhotoSchema = z.object({
  zoom: z.number().min(1).max(4).default(1),
  offsetX: z.number().min(-1).max(1).default(0),
  offsetY: z.number().min(-1).max(1).default(0),
});

// Per-line text colours on the card, each optional. Unset falls back to the
// palette (title → text, host and message lines → muted, white over a
// full-bleed photo or an animated backdrop). Picked per field on the greeting
// form; harmless on an event, which simply never sets them.
export const cardInksSchema = z.object({
  title: hexColor.optional(),
  host: hexColor.optional(),
  message: hexColor.optional(),
});

// The particle-motion layer drawn over the static card (confetti, snow,
// sparkle…). Lives on the greeting's overrides so the public "See it animated"
// page can replay exactly the motion the host picked in the preview — the same
// allowlist the web app draws from (web/src/lib/card/motion.ts), kept in step
// by hand like FONT_CHOICES. "none" is an explicit "no animation".
export const MOTION_KINDS = [
  "none",
  "confetti",
  "sparkle",
  "snow",
  "petals",
  "bubbles",
  "hearts",
  "float",
  "shimmer",
] as const;

export const cardSchema = z.object({
  ratio: z.enum(CARD_RATIOS).default("4:5"),
  frame: z.enum(CARD_FRAMES).default("arch"),
  align: z.enum(TEXT_ALIGNMENTS).default("center"),
  photo: cardPhotoSchema.default({ zoom: 1, offsetX: 0, offsetY: 0 }),
  // The fill behind the cover artwork, inside the arch/circle/rounded frame —
  // the shape's own background, independent of palette.bg (the card body). Unset
  // keeps the design's own background. Only meaningful for the shaped frames
  // with no uploaded photo; harmless otherwise.
  shapeFill: hexColor.optional(),
  // Darkening laid over the photo so text stays readable on a bright one.
  // Only meaningful for frame "full"; harmless elsewhere.
  overlay: z.number().min(0).max(0.85).default(0.35),
  // Where the cover artwork's pattern lives. "hero" (default) confines it to
  // the arch/circle/rounded frame, the rest of the card a flat palette.bg —
  // the original look. "full" extends the same pattern across the whole
  // card as a continuous backdrop, the frame becoming just an outline on top
  // of it (an uploaded photo still wins inside the frame either way).
  // Meaningless for frame "full", which is already a full-bleed photo/scrim.
  artPlacement: z.enum(["hero", "full"]).default("hero"),
  // The one string that lives here rather than on the event: a decorative
  // label ("You're invited", "Save the date") with no meaning off the card.
  eyebrow: z.string().max(40).default("You're invited"),
  showMessage: z.boolean().default(true),
  // A forwarded screenshot is a dead end without a way back to the invitation.
  // The URL is printed either way; the QR is what makes it work when the card
  // is on paper or on someone else's phone screen.
  showQr: z.boolean().default(true),
  inks: cardInksSchema.optional(),
});

export const paletteSchema = z.object({
  bg: hexColor,
  surface: hexColor,
  text: hexColor,
  muted: hexColor,
  accent: hexColor,
  accentText: hexColor,
});

// Heading / body text size on the card, as a multiple of the design's own
// size (the designer's "Heading size" / "Body size", 70%-150%). Clamped rather
// than rejected: a stale client or a hand-edited request sending 2 should get
// the biggest size, not a 400 that loses the rest of the host's design. The
// renderer (web/src/lib/card/render.ts) clamps to the same range again.
export const FONT_SCALE_MIN = 0.7;
export const FONT_SCALE_MAX = 1.5;
export function clampFontScale(v: number): number {
  return Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, Math.round(v * 100) / 100));
}
const fontScaleSchema = z.number().finite().transform(clampFontScale);

const fontScalesShape = {
  headingScale: fontScaleSchema.optional(),
  bodyScale: fontScaleSchema.optional(),
};

export const themeSchema = z.object({
  palette: paletteSchema,
  fonts: z.object({
    heading: z.enum(FONT_CHOICES),
    body: z.enum(FONT_CHOICES),
    ...fontScalesShape,
  }),
  layout: z.enum(LAYOUTS),
  // Optional so every template written before artwork existed still parses —
  // themes are jsonb rows, not code, and a required key here would make the
  // whole stored theme invalid and silently fall back to DEFAULT_THEME.
  art: z.enum(COVER_ART).optional(),
  // Optional for the same reason: every template seeded before the card
  // designer existed has no card block and must keep parsing.
  card: cardSchema.optional(),
});

export const OWN_CARD_LAYOUTS = ["strip", "badge", "none"] as const;
export const OWN_CARD_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;

export const ownCardSchema = z.object({
  // Checked against the event on PATCH (routes/events.ts): only a key under
  // this event's own prefix is accepted.
  key: z.string().min(1).max(300),
  width: z.number().int().min(1).max(20000),
  height: z.number().int().min(1).max(20000),
  layout: z.enum(OWN_CARD_LAYOUTS).default("strip"),
  corner: z.enum(OWN_CARD_CORNERS).default("bottom-right"),
  showDate: z.boolean().default(true),
  showTime: z.boolean().default(true),
  showPlace: z.boolean().default(true),
});
export type OwnCard = z.infer<typeof ownCardSchema>;

// Every key optional — an event stores only what it changes from its template.
// `card` is partial two levels deep: dragging the photo must not have to
// restate the ratio, the frame and the eyebrow to save one number.
export const themeOverridesSchema = z
  .object({
    palette: paletteSchema.partial(),
    // headingScale / bodyScale: absent = the design's own sizes (100%).
    fonts: z.object({ heading: z.enum(FONT_CHOICES), body: z.enum(FONT_CHOICES), ...fontScalesShape }).partial(),
    layout: z.enum(LAYOUTS),
    art: z.enum(COVER_ART),
    card: cardSchema.partial().extend({ photo: cardPhotoSchema.partial().optional() }),
    // An explicitly chosen animated background clip (the picker's "Animated
    // background" section). Validated against ANIMATED_BG_VARIANTS at use
    // time, not here — the catalog lives in plugins/r2.ts and an unknown
    // slug just means no video, never an error. null = no animation even if
    // the template is curated animated.
    animatedBg: z.object({ category: z.string().max(40), slug: z.string().max(60) }).nullable(),
    // The card's motion layer (web/src/lib/card/motion.ts). Absent = the art's
    // own default motion, which the public page recomputes; a stored value is a
    // host who changed the picker, including "none".
    motion: z.enum(MOTION_KINDS),
    // "Upload your own card" (2026-12-19): the host's finished artwork, kept
    // as uploaded under events/<id>/own-card/, plus how RsvpVault adds the
    // RSVP details to it. The composite the browser draws from these is the
    // ordinary card image (events.card_image_key), so every downstream use
    // (link preview, share, download) is unchanged. Present = the event's card
    // is the host's own; the designer's Save drops it again.
    ownCard: ownCardSchema.nullable(),
  })
  .partial();

export type Theme = z.infer<typeof themeSchema>;
export type ThemeOverrides = z.infer<typeof themeOverridesSchema>;
export type CardDesign = z.infer<typeof cardSchema>;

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

export const DEFAULT_THEME: Theme = {
  palette: {
    bg: "#faf7f2",
    surface: "#ffffff",
    text: "#1f2937",
    muted: "#6b7280",
    accent: "#b45309",
    accentText: "#ffffff",
  },
  fonts: { heading: "playfair", body: "inter" },
  layout: "classic",
  art: "plain",
  card: DEFAULT_CARD,
};

// Resolved once on the server and sent to the client already merged, so the
// public page never has to know about templates or fall back mid-render.
export function resolveTheme(templateTheme: unknown, overrides: unknown): Theme {
  const base = themeSchema.safeParse(templateTheme);
  const resolvedBase = base.success ? base.data : DEFAULT_THEME;

  const parsed = themeOverridesSchema.safeParse(overrides ?? {});
  const o = parsed.success ? parsed.data : {};

  return {
    palette: { ...resolvedBase.palette, ...(o.palette ?? {}) },
    fonts: { ...resolvedBase.fonts, ...(o.fonts ?? {}) },
    layout: o.layout ?? resolvedBase.layout,
    // Event override, then the template's own artwork, then nothing decorative.
    art: o.art ?? resolvedBase.art ?? "plain",
    card: resolveCard(resolvedBase.card, o.card),
  };
}

// Three layers, same order as everything else here: product default, then the
// template's card design, then the host's edits. Spread twice because `photo`
// is a nested object and a shallow spread of the override would replace the
// whole thing with whichever single field the host last dragged.
function resolveCard(
  templateCard: CardDesign | undefined,
  overrides: ThemeOverrides["card"],
): CardDesign {
  const base = { ...DEFAULT_CARD, ...(templateCard ?? {}) };
  return {
    ...base,
    ...(overrides ?? {}),
    photo: { ...base.photo, ...(overrides?.photo ?? {}) },
    inks: { ...(base.inks ?? {}), ...(overrides?.inks ?? {}) },
  };
}
