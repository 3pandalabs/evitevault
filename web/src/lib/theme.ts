import type { PublicEvent } from "./api/public";
import { fontStackFor, googleFontsHrefFor } from "./fontStacks";

// The theme becomes CSS custom properties on a wrapper element rather than
// Tailwind classes: the values are per-event data, so there is no class name to
// generate at build time. Everything here has already been validated
// server-side against a hex/enum schema. `words` is the event's own text: with
// Hindi in it the stacks gain a Devanagari family, else they are unchanged.
export function themeStyle(theme: PublicEvent["theme"], words = ""): React.CSSProperties {
  return {
    "--ev-bg": theme.palette.bg,
    "--ev-surface": theme.palette.surface,
    "--ev-text": theme.palette.text,
    "--ev-muted": theme.palette.muted,
    "--ev-accent": theme.palette.accent,
    "--ev-accent-text": theme.palette.accentText,
    "--ev-font-heading": fontStackFor(theme.fonts.heading, words),
    "--ev-font-body": fontStackFor(theme.fonts.body, words),
  } as React.CSSProperties;
}

export function googleFontsHref(theme: PublicEvent["theme"]): string {
  return googleFontsHrefFor([theme.fonts.heading, theme.fonts.body]);
}
