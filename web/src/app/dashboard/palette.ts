// The ONE colour palette for the signed-in pages (2026-11-28, "colourful but
// tidy"). Six hues, each with a fixed set of class strings, so every tile,
// pill, tint and tab icon comes from here instead of ad-hoc colours. Class
// strings are written out in full because Tailwind only generates classes it
// can find literally in the source.
//
// Contrast (WCAG AA): `solid` carries white text (>= 4.5:1), `tile` carries a
// white icon (>= 3:1, non-text), `soft` and `pill` are -100/-50 fills with
// -800/-700 text (>= 4.5:1), `icon` is a -600 glyph on white (>= 3:1).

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
  },
  rose: {
    solid: "bg-rose-600 text-white hover:bg-rose-700",
    tile: "bg-rose-600 text-white",
    card: "border-rose-200 bg-rose-50 hover:border-rose-300 hover:bg-rose-100/70",
    pill: "bg-rose-100 text-rose-800",
    icon: "text-rose-600",
    dot: "bg-rose-500",
    border: "border-rose-600",
  },
  amber: {
    solid: "bg-amber-700 text-white hover:bg-amber-800",
    tile: "bg-amber-600 text-white",
    card: "border-amber-200 bg-amber-50 hover:border-amber-300 hover:bg-amber-100/70",
    pill: "bg-amber-100 text-amber-800",
    icon: "text-amber-600",
    dot: "bg-amber-500",
    border: "border-amber-600",
  },
  emerald: {
    solid: "bg-emerald-700 text-white hover:bg-emerald-800",
    tile: "bg-emerald-600 text-white",
    card: "border-emerald-200 bg-emerald-50 hover:border-emerald-300 hover:bg-emerald-100/70",
    pill: "bg-emerald-100 text-emerald-800",
    icon: "text-emerald-600",
    dot: "bg-emerald-500",
    border: "border-emerald-600",
  },
  sky: {
    solid: "bg-sky-700 text-white hover:bg-sky-800",
    tile: "bg-sky-600 text-white",
    card: "border-sky-200 bg-sky-50 hover:border-sky-300 hover:bg-sky-100/70",
    pill: "bg-sky-100 text-sky-800",
    icon: "text-sky-600",
    dot: "bg-sky-500",
    border: "border-sky-600",
  },
  teal: {
    solid: "bg-teal-700 text-white hover:bg-teal-800",
    tile: "bg-teal-600 text-white",
    card: "border-teal-200 bg-teal-50 hover:border-teal-300 hover:bg-teal-100/70",
    pill: "bg-teal-100 text-teal-800",
    icon: "text-teal-600",
    dot: "bg-teal-500",
    border: "border-teal-600",
  },
};

/** What each thing is coloured. Change a colour here, never at the call site. */
export const KIND_HUE = {
  invitation: "violet",
  greeting: "rose",
  account: "sky",
} as const satisfies Record<string, Hue>;

/** Event page tabs. */
export const TAB_HUE = {
  overview: "sky",
  invitation: "violet",
  guests: "emerald",
  extras: "amber",
  settings: "teal",
} as const satisfies Record<string, Hue>;

/** Collapsed extras rows, chosen so neighbouring rows differ. */
export const EXTRA_HUE = {
  // Invitation / Guests tabs
  video: "rose",
  qr: "teal",
  share: "sky",
  import: "emerald",
  // On the RSVP form
  questions: "sky",
  potluck: "amber",
  poll: "teal",
  // Gifts and links
  registry: "violet",
  chipIn: "emerald",
  cashGifts: "rose",
  // Photos
  album: "sky",
  albumLink: "amber",
  // Settings
  reminders: "amber",
  waitlist: "violet",
  cohosts: "teal",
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

/** The signed-in page backdrop: a bold drifting colour mesh (globals.css `.rv-mesh`). Cards stay white. */
export const PAGE_BG = "rv-mesh";

/** The header: frosted glass over the mesh. */
export const HEADER_BG = "bg-white/55 backdrop-blur-xl shadow-[0_8px_30px_-12px_rgb(124_58_237/0.35)]";
