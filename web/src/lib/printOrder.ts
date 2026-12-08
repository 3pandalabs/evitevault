// Printed cards (web side): pure helpers for the "Order printed cards" panel
// (app/dashboard/events/[eventId]/print-order.tsx). Tested in printOrder.test.ts.

import type { Template, ThemeOverrides } from "./api/host";
import type { CardFonts } from "./card/render";
import {
  CARD_SIZES,
  PRINT_SIZES,
  cardDateLines,
  resolveCardDesign,
  type CardContent,
  type CardDesign,
  type CardPalette,
  type PrintProduct,
} from "./card/spec";

export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** "Dec 14" from YYYY-MM-DD (a calendar day, no time zone shift). */
export function shortDay(isoDay: string): string {
  const d = new Date(`${isoDay}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDay;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function deliveryWindowText(earliest: string, latest: string): string {
  return earliest === latest ? `Arrives around ${shortDay(earliest)}` : `Arrives ${shortDay(earliest)} to ${shortDay(latest)}`;
}

export const CUTOFF_TEXT: Record<string, string> = {
  send_after_event: "That send date is on or after the event.",
  inside_cutoff: "It's too close to the event for printed cards to arrive in time.",
  arrives_too_late: "The cards would arrive after the event.",
  tight: "The cards should arrive just before the event, with little room for postal delays.",
};

export const ORDER_STATE_TEXT: Record<string, string> = {
  awaiting_payment: "Waiting for payment",
  preparing: "Preparing",
  at_printer: "At the printer",
  on_the_way: "On the way",
  delivered: "Delivered",
  returned: "Returned",
  cancelled: "Cancelled",
  cancelled_refund_pending: "Cancelled, refund on its way",
  problem: "Problem: we'll refund it",
};

export const PIECE_STATE_TEXT: Record<string, string> = {
  pending: "Waiting",
  submitted: "At the printer",
  printed: "Printed",
  shipped: "In the mail",
  delivered: "Delivered",
  returned: "Returned: fix the address",
  cancelled: "Cancelled",
  failed: "Couldn't be mailed",
};

/**
 * A card count snapped to what can be ordered: whole steps (ship to me comes
 * in packs of 10), at least `min`, at most `max`. Rounds to the nearest step.
 */
export function snapCardCount(n: number, min: number, step: number, max = 2000): number {
  const s = Math.max(1, Math.floor(step));
  const v = Number.isFinite(n) ? Math.round(n / s) * s : min;
  const top = Math.floor(max / s) * s;
  return Math.min(top, Math.max(Math.ceil(min / s) * s, v));
}

export const CHECKOUT_ERROR_TEXT: Record<string, string> = {
  print_cutoff: "It's too late for printed cards to arrive before the event.",
  no_addresses: "None of your guests has a complete mailing address yet.",
  below_minimum: "Printed cards shipped to you come in at least 10.",
  not_pack_multiple: "Printed cards shipped to you come in packs of 10 (10, 20, 30...).",
  ship_address_required: "Add the address to ship the cards to.",
  address_incomplete: "That shipping address is incomplete.",
  invalid_state: "Use a 2-letter US state code.",
  invalid_zip: "Use a 5 or 9 digit ZIP code.",
  print_order_in_progress: "An order like this is already being printed for this event.",
  print_unavailable: "Printed cards aren't available right now. Please try again later.",
  print_png_wrong_size: "The card couldn't be rendered at print size. Reload the page and try again.",
  send_date_past: "Pick a send date from today on.",
  send_date_too_far: "Pick a send date within the next 6 months.",
};

/**
 * The art raster size for a print product: the screen size scaled up to the
 * print width, so the cover art is rasterized at print resolution instead of
 * a 1080-wide bitmap stretched over 1875+ pixels.
 */
export function printArtSize(
  screen: { width: number; height: number },
  design: CardDesign,
  product: PrintProduct,
): { width: number; height: number } {
  const k = PRINT_SIZES[product].width / CARD_SIZES[design.ratio].width;
  return { width: Math.round(screen.width * k), height: Math.round(screen.height * k) };
}

type EventLike = {
  slug: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  timezone?: string | null;
  locationName?: string | null;
  description?: unknown;
  hostDisplayName?: unknown;
  themeOverrides?: unknown;
};

/** Design, palette, fonts and words of the event's card, exactly as the card designer resolves them. */
export function printCardParts(
  event: EventLike,
  template: Template | null | undefined,
  origin: string,
): { design: CardDesign; palette: CardPalette; fonts: CardFonts; content: CardContent; art: string; qrUrl: string } {
  const o = (event.themeOverrides as ThemeOverrides | null) ?? {};
  const accent = o.palette?.accent ?? template?.theme.palette.accent ?? "#b45309";
  const palette: CardPalette = {
    ...(template?.theme.palette ?? {
      bg: "#faf7f2",
      surface: "#ffffff",
      text: "#1f2937",
      muted: "#6b7280",
      accent: "#b45309",
      accentText: "#ffffff",
    }),
    ...(o.palette ?? {}),
    accent,
    text: accent,
  };
  const { dateLine, timeLine } = cardDateLines(event.startsAt, event.endsAt, event.timezone ?? "UTC");
  const url = `${origin}/e/${event.slug}`;
  const description = typeof event.description === "string" ? event.description.trim() : "";
  return {
    design: resolveCardDesign(template?.theme.card, o.card),
    palette,
    fonts: {
      heading: o.fonts?.heading ?? template?.theme.fonts.heading ?? "playfair",
      body: o.fonts?.body ?? template?.theme.fonts.body ?? "inter",
    },
    content: {
      title: event.title,
      hostName: typeof event.hostDisplayName === "string" ? event.hostDisplayName : null,
      dateLine,
      timeLine,
      locationName: event.locationName ?? null,
      message: description || null,
      url,
    },
    art: o.art ?? template?.theme.art ?? "plain",
    qrUrl: url,
  };
}
