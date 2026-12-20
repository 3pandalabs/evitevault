// The ONE design module for the signed-in pages ("party studio", 2026-11-28).
// Six hues, each with a fixed set of class strings, plus the studio tokens
// (ink outlines, hard sticker shadows, press/tilt motion, the confetti
// backdrop, the hero) so every tile, pill, sticker and tab comes from here
// instead of ad-hoc colours. Class strings are written out in full because
// Tailwind only generates classes it can find literally in the source.
//
// Contrast (WCAG AA): `solid` carries white text (>= 4.5:1), `tile` carries a
// white icon (>= 3:1, non-text), `pill` is a -100 fill with -800 text and
// `sticker` a -200 fill with zinc-900 text (both >= 4.5:1), `icon` is a -600
// glyph on white (>= 3:1). Text never sits on the confetti backdrop without a
// white or pastel sticker behind it, except zinc-900/800 headings, which clear
// AA on every backdrop stop (-100/-200 pastels).

export type Hue = "violet" | "rose" | "amber" | "emerald" | "sky" | "teal";

export type HueClasses = {
  /** Solid fill with white text: buttons, the active filter. */
  solid: string;
  /** Rounded-square icon tile: solid hue, white icon. */
  tile: string;
  /** Tinted card: background + border + hover. */
  card: string;
  /** Soft pill: tinted fill + dark text. */
  pill: string;
  /** Icon colour on white. */
  icon: string;
  /** Small dot (legend, "on"). */
  dot: string;
  /** Underline / active border. */
  border: string;
  /** SVG stroke (RSVP donut segments). */
  stroke: string;
  /** Sticker fill: a bright -200 pastel that carries ink (zinc-900) text. */
  sticker: string;
  /** SVG fill for illustrations and confetti. */
  fill: string;
};

export const HUES: Record<Hue, HueClasses> = {
  violet: {
    solid: "bg-violet-600 text-white hover:bg-violet-700",
    tile: "bg-violet-600 text-white",
    card: "border-violet-200 bg-violet-50 hover:border-violet-300 hover:bg-violet-100/70",
    pill: "bg-violet-100 text-violet-800",
    icon: "text-violet-600",
    dot: "bg-violet-500",
    border: "border-violet-600",
    stroke: "stroke-violet-500",
    sticker: "bg-violet-100 text-violet-900",
    fill: "fill-violet-400",
  },
  rose: {
    solid: "bg-rose-600 text-white hover:bg-rose-700",
    tile: "bg-rose-600 text-white",
    card: "border-rose-200 bg-rose-50 hover:border-rose-300 hover:bg-rose-100/70",
    pill: "bg-rose-100 text-rose-800",
    icon: "text-rose-600",
    dot: "bg-rose-500",
    border: "border-rose-600",
    stroke: "stroke-rose-500",
    sticker: "bg-rose-100 text-rose-900",
    fill: "fill-rose-400",
  },
  amber: {
    solid: "bg-amber-700 text-white hover:bg-amber-800",
    tile: "bg-amber-600 text-white",
    card: "border-amber-200 bg-amber-50 hover:border-amber-300 hover:bg-amber-100/70",
    pill: "bg-amber-100 text-amber-800",
    icon: "text-amber-600",
    dot: "bg-amber-500",
    border: "border-amber-600",
    stroke: "stroke-amber-500",
    sticker: "bg-amber-100 text-amber-900",
    fill: "fill-amber-400",
  },
  emerald: {
    solid: "bg-emerald-700 text-white hover:bg-emerald-800",
    tile: "bg-emerald-600 text-white",
    card: "border-emerald-200 bg-emerald-50 hover:border-emerald-300 hover:bg-emerald-100/70",
    pill: "bg-emerald-100 text-emerald-800",
    icon: "text-emerald-600",
    dot: "bg-emerald-500",
    border: "border-emerald-600",
    stroke: "stroke-emerald-500",
    sticker: "bg-emerald-100 text-emerald-900",
    fill: "fill-emerald-400",
  },
  sky: {
    solid: "bg-sky-700 text-white hover:bg-sky-800",
    tile: "bg-sky-600 text-white",
    card: "border-sky-200 bg-sky-50 hover:border-sky-300 hover:bg-sky-100/70",
    pill: "bg-sky-100 text-sky-800",
    icon: "text-sky-600",
    dot: "bg-sky-500",
    border: "border-sky-600",
    stroke: "stroke-sky-500",
    sticker: "bg-sky-100 text-sky-900",
    fill: "fill-sky-400",
  },
  teal: {
    solid: "bg-teal-700 text-white hover:bg-teal-800",
    tile: "bg-teal-600 text-white",
    card: "border-teal-200 bg-teal-50 hover:border-teal-300 hover:bg-teal-100/70",
    pill: "bg-teal-100 text-teal-800",
    icon: "text-teal-600",
    dot: "bg-teal-500",
    border: "border-teal-600",
    stroke: "stroke-teal-500",
    sticker: "bg-teal-100 text-teal-900",
    fill: "fill-teal-400",
  },
};

/** What each thing is coloured. Change a colour here, never at the call site. */
export const KIND_HUE = {
  invitation: "violet",
  greeting: "rose",
  account: "sky",
} as const satisfies Record<string, Hue>;

/** Event page tabs (simple flow R4: Replies, Invite, Extras). */
export const TAB_HUE = {
  replies: "emerald",
  invite: "violet",
  extras: "amber",
} as const satisfies Record<string, Hue>;

/** Collapsed extras rows, chosen so neighbouring rows differ. */
export const EXTRA_HUE = {
  // Invite / Replies tabs
  video: "rose",
  print: "amber",
  qr: "teal",
  share: "sky",
  import: "emerald",
  // On the RSVP form
  questions: "sky",
  potluck: "amber",
  poll: "teal",
  mailingAddress: "violet",
  // Gifts and links
  registry: "violet",
  chipIn: "emerald",
  cashGifts: "rose",
  // Photos
  album: "sky",
  albumLink: "amber",
  // Formerly Settings
  reminders: "amber",
  waitlist: "violet",
  cohosts: "teal",
  plusOnes: "emerald",
} as const satisfies Record<string, Hue>;

export type RsvpStatus = "attending" | "maybe" | "declined" | "pending" | "waitlisted";

/** RSVP state: going green, maybe amber, can't come rose, awaiting sky, waitlist violet. */
export const RSVP_HUE: Record<RsvpStatus, Hue> = {
  attending: "emerald",
  maybe: "amber",
  declined: "rose",
  pending: "sky",
  waitlisted: "violet",
};

export const RSVP_LABEL: Record<RsvpStatus, string> = {
  attending: "Going",
  maybe: "Maybe",
  declined: "Can't come",
  pending: "Awaiting",
  waitlisted: "Waitlist",
};

// --- studio tokens ------------------------------------------------------------

/** Ink: the thick outline and hard offset shadow that make things read as stickers. */
export const INK = {
  border: "border border-zinc-200",
  shadowSm: "shadow-sm",
  shadow: "shadow-sm",
  shadowLg: "shadow-md",
} as const;

/** A white sticker card: ink outline + hard shadow. Every panel and card. */
export const STICKER = "rounded-2xl border border-zinc-200 bg-white shadow-sm";

/** Tactile press: lifts on hover, squashes into its shadow on press. Off for reduced motion. */
export const PRESS =
  "transition-[transform,box-shadow] duration-150 ease-out hover:-translate-y-0.5 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0";

/** Bigger, playful version for the create tiles: lift + a little tilt. */
export const PRESS_TILT = PRESS;

/** Small ink-outlined sticker label (countdown, status, "new"). Pair with a hue's `sticker`. */
export const STICKER_CHIP =
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap";

/**
 * The signed-in page backdrop: a pastel sunset (amber, pink, violet, sky at the
 * -100/-200 stops) with a drifting confetti layer drawn by <StudioBackdrop/>
 * (dashboard/studio.tsx) from CONFETTI below. Replaces the 2026-11-28 mesh.
 */
export const PAGE_BG = "bg-gradient-to-br from-rose-50 via-white to-violet-50";

/** Confetti shapes' fills (the backdrop, the hero, the publish burst). */
export const CONFETTI = [
  "fill-violet-500",
  "fill-rose-500",
  "fill-amber-400",
  "fill-emerald-500",
  "fill-sky-500",
  "fill-teal-400",
  "fill-fuchsia-500",
] as const;

/** Same colours as strokes (the backdrop's squiggles). */
export const CONFETTI_STROKE = [
  "stroke-violet-500",
  "stroke-rose-500",
  "stroke-amber-400",
  "stroke-emerald-500",
  "stroke-sky-500",
  "stroke-teal-400",
  "stroke-fuchsia-500",
] as const;

/** Same colours for DOM confetti pieces (the publish burst). */
export const CONFETTI_BG = [
  "bg-violet-500",
  "bg-rose-500",
  "bg-amber-400",
  "bg-emerald-500",
  "bg-sky-500",
  "bg-teal-400",
  "bg-fuchsia-500",
] as const;

/** The header: solid white with an ink rule, so it reads like the top of a poster. */
export const HEADER_BG = "bg-white/95 backdrop-blur border-b border-zinc-200";

/** The home hero: a saturated party gradient carrying white text (each stop >= 4.5:1). */
export const HERO_BG = "bg-gradient-to-br from-violet-700 to-fuchsia-700 text-white";

/** The header Create button: a sunny sticker. */
export const CREATE_BUTTON = "bg-violet-600 text-white hover:bg-violet-700";

/** Page-title highlighter swash behind the h1 (sunny yellow under ink). */
export const TITLE_SWASH = "";

/** Countdown sticker colour by how soon. */
export const COUNTDOWN_HUE = {
  now: "rose",
  soon: "amber",
  near: "emerald",
  far: "sky",
  past: "violet",
} as const satisfies Record<string, Hue>;

/** Avatar stack colours, cycled. */
export const AVATAR_HUES: Hue[] = ["violet", "amber", "sky", "rose", "emerald", "teal"];

/**
 * Stand-in invitation palettes for a card whose design hasn't loaded yet (or
 * has none). Picked by a hash of the id, so a card keeps its colour across
 * reloads. Hexes are Tailwind's own; each text/bg pair is >= 4.5:1.
 */
export const FALLBACK_LOOKS: { bg: string; surface: string; text: string; muted: string; accent: string; accentText: string }[] = [
  { bg: "#ede9fe", surface: "#ffffff", text: "#2e1065", muted: "#6d28d9", accent: "#7c3aed", accentText: "#ffffff" },
  { bg: "#ffe4e6", surface: "#ffffff", text: "#4c0519", muted: "#be123c", accent: "#e11d48", accentText: "#ffffff" },
  { bg: "#fef3c7", surface: "#ffffff", text: "#451a03", muted: "#b45309", accent: "#d97706", accentText: "#ffffff" },
  { bg: "#e0f2fe", surface: "#ffffff", text: "#082f49", muted: "#0369a1", accent: "#0284c7", accentText: "#ffffff" },
];
