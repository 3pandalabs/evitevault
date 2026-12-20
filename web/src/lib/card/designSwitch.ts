// The card editor's "look": everything the Card step edits about a designed
// card, and the rules for switching designs without losing the host's work.
//
// Pure (tested in designSwitch.test.ts). The editor keeps one CardLook in
// state, starts it from the stored event (initialLook), swaps designs with
// switchLook and saves lookToOverrides.
//
// Switching designs keeps what the HOST chose (their label text if they
// changed it, the photo position and zoom, the card size, the QR / message
// switches, the text sizes) and resets only what a DESIGN defines: frame,
// alignment, photo darkening, pattern placement, text and shape colours,
// fonts, colours, artwork and motion. The animated background resets too:
// it is the design's background slot (picking a design replaces a clip, as
// the old event form did). The event's photo and description are not part of
// the look and are never touched.

import type { Template, ThemeOverrides } from "../api/host";
import type { AnimatedBgChoice } from "../animatedBg";
import type { CardFonts } from "./render";
import { fontScaleOverrides, resolveCardDesign, type CardDesign } from "./spec";

export type TemplateTheme = Template["theme"];

export type CardLook = {
  design: CardDesign;
  art: string;
  fonts: CardFonts;
  accent: string;
  /** Stored palette overrides other than accent/text (kept through a save). */
  palette: NonNullable<ThemeOverrides["palette"]>;
  /** themeOverrides.animatedBg: undefined = the design's own, null = none. */
  animatedBg: AnimatedBgChoice | undefined;
  /** Stored keys this editor has no control for (layout, motion), carried
   *  through a save so it never drops them. */
  rest: ThemeOverrides;
};

export const FALLBACK_FONTS = { heading: "playfair", body: "inter" } as const;
export const FALLBACK_ACCENT = "#b45309";

/** The look the editor opens on: the stored overrides over the design. */
export function initialLook(theme: TemplateTheme | undefined, stored: ThemeOverrides | null | undefined): CardLook {
  const o = stored ?? {};
  const rest: ThemeOverrides = { ...o };
  for (const k of ["art", "fonts", "palette", "card", "animatedBg", "ownCard"] as const) delete rest[k];
  const palette = { ...(o.palette ?? {}) };
  delete palette.accent;
  delete palette.text;
  return {
    design: resolveCardDesign(theme?.card, o.card),
    art: o.art ?? theme?.art ?? "plain",
    fonts: {
      heading: o.fonts?.heading ?? theme?.fonts.heading ?? FALLBACK_FONTS.heading,
      body: o.fonts?.body ?? theme?.fonts.body ?? FALLBACK_FONTS.body,
      // Absent = 100%: the design's own sizes.
      ...fontScaleOverrides(o.fonts ?? {}),
    },
    accent: o.palette?.accent ?? theme?.palette.accent ?? FALLBACK_ACCENT,
    palette,
    animatedBg: o.animatedBg,
    rest,
  };
}

/**
 * The host picked another design. Host choices stay, the design's look is
 * replaced (see the header). `from` is the design being left: a label the
 * host never edited follows the new design's label.
 */
export function switchLook(current: CardLook, from: TemplateTheme | undefined, to: TemplateTheme | undefined): CardLook {
  const fresh = initialLook(to, undefined);
  const fromEyebrow = resolveCardDesign(from?.card, undefined).eyebrow;
  const rest: ThemeOverrides = { ...current.rest };
  delete rest.motion;
  delete rest.layout;
  return {
    ...fresh,
    design: {
      ...fresh.design,
      // The host's own choices.
      eyebrow: current.design.eyebrow === fromEyebrow ? fresh.design.eyebrow : current.design.eyebrow,
      photo: current.design.photo,
      ratio: current.design.ratio,
      showMessage: current.design.showMessage,
      showQr: current.design.showQr,
      ...(current.design.photoFit ? { photoFit: current.design.photoFit } : {}),
    },
    fonts: {
      ...fresh.fonts,
      ...fontScaleOverrides(current.fonts),
    },
    rest,
  };
}

/** "Reset": the design's own look, keeping only the animated background. */
export function resetLook(current: CardLook, theme: TemplateTheme | undefined): CardLook {
  return { ...initialLook(theme, undefined), animatedBg: current.animatedBg, rest: current.rest };
}

/**
 * What a save stores in themeOverrides for a designed card. Never carries
 * `ownCard`: saving a designed card makes it the event's card again (the API
 * deletes the uploaded original). Text sizes only when off 100%.
 */
export function lookToOverrides(look: CardLook): ThemeOverrides {
  return {
    ...look.rest,
    art: look.art,
    fonts: { heading: look.fonts.heading, body: look.fonts.body, ...fontScaleOverrides(look.fonts) },
    palette: { ...look.palette, accent: look.accent, text: look.accent },
    card: look.design,
    ...(look.animatedBg !== undefined ? { animatedBg: look.animatedBg } : {}),
  };
}

/** Anything changed since the stored look (the "unsaved changes" warning). */
export function lookChanged(a: CardLook, b: CardLook): boolean {
  return JSON.stringify(lookToOverrides(a)) !== JSON.stringify(lookToOverrides(b));
}
