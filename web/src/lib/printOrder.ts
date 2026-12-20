// Printed cards (web side): pure helpers for the "Order printed cards" panel
// (app/dashboard/events/[eventId]/print-order.tsx). Tested in printOrder.test.ts.

import type { MixedPrintQuote, Template, ThemeOverrides } from "./api/host";
import { normalizeUsAddress, type AddressInput, type AddressProblem } from "./mailingAddress";
import { findAnimatedBg } from "./animatedBg";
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
  // Holiday cards ("arrive by" instead of an event).
  arrive_by_before_send: "Pick an arrive-by date after the send date.",
};

/** Holiday cards: the "arrive by" check reads differently from an event's. */
export const ARRIVE_BY_TEXT: Record<string, string> = {
  arrives_too_late: "They can't be guaranteed to arrive by that date. Send earlier, or pick a later arrive-by date.",
  tight: "They should arrive on that day itself, with no room for postal delays.",
  arrive_by_before_send: "Pick an arrive-by date after the send date.",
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
  print_order_in_progress: "An order like this is already being printed (for some of these people, for holiday cards).",
  print_unavailable: "Printed cards aren't available right now. Please try again later.",
  print_png_wrong_size: "The card couldn't be rendered at print size. Reload the page and try again.",
  send_date_past: "Pick a send date from today on.",
  send_date_too_far: "Pick a send date within the next 6 months.",
  bad_arrive_by: "That arrive-by date isn't valid.",
  // Mixed orders (a choice per person + cards to hand out).
  nothing_to_print: "Set at least one person to “Mail it”, or add cards to hand out yourself.",
  not_mailable: "Someone set to “Mail it” no longer has a mailing address. Reload the page and try again.",
  artwork_required: "The card couldn't be uploaded. Reload the page and try again.",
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
      headingScale: o.fonts?.headingScale,
      bodyScale: o.fonts?.bodyScale,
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

// ---------------------------------------------------------------------------
// Holiday cards: a greeting printed for the host's contacts.
// ---------------------------------------------------------------------------

type GreetingLike = {
  title: string;
  message: string | null;
  hostDisplayName: string | null;
  themeOverrides?: ThemeOverrides | null;
};

/**
 * Design, palette, fonts and words of a greeting's card, resolved exactly as
 * the recipient view (app/g/[greetingId]/greeting-view.tsx): template theme,
 * the greeting's overrides on top, then no QR and no eyebrow.
 */
export function greetingCardParts(
  g: GreetingLike,
  template: Template | null | undefined,
): { design: CardDesign; palette: CardPalette; artPalette: CardPalette; fonts: CardFonts; content: CardContent; art: string } {
  const o = g.themeOverrides ?? {};
  const palette: CardPalette = {
    bg: "#ffffff",
    surface: "#ffffff",
    text: "#1f2937",
    muted: "#6b7280",
    accent: "#b45309",
    accentText: "#ffffff",
    ...(template?.theme.palette ?? {}),
    ...(o.palette ?? {}),
  };
  const design = resolveCardDesign(template?.theme.card, { ...(o.card ?? {}), showQr: false, eyebrow: "" });
  return {
    design,
    palette,
    artPalette: design.shapeFill ? { ...palette, bg: design.shapeFill } : palette,
    fonts: {
      heading: o.fonts?.heading ?? template?.theme.fonts.heading ?? "playfair",
      body: o.fonts?.body ?? template?.theme.fonts.body ?? "inter",
      headingScale: o.fonts?.headingScale,
      bodyScale: o.fonts?.bodyScale,
    },
    content: {
      title: g.title,
      hostName: g.hostDisplayName,
      hostPrefix: "From",
      dateLine: "",
      timeLine: null,
      locationName: null,
      message: g.message,
      url: "",
    },
    art: o.art ?? template?.theme.art ?? "plain",
  };
}

/** "Mail Happy New Year cards: order by Dec 21 to arrive by Jan 1 (estimate)." */
export function seasonBannerText(season: { label: string; orderBy: string; arriveBy: string }): string {
  return `Mail ${season.label} cards: order by ${shortDay(season.orderBy)} to arrive by ${shortDay(season.arriveBy)} (estimate).`;
}

/** The contacts picker: toggling one id, or all of the shown ones. */
export function toggleSelection(selected: ReadonlySet<string>, ids: readonly string[], on: boolean): Set<string> {
  const next = new Set(selected);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** Shown wherever a greeting with a moving (video) background offers print:
 *  paper can't move, so we never print a frozen frame of it. */
export const ANIMATED_PRINT_MESSAGE =
  "This card has a moving background, and paper can't move. Switch it to a still background to print and mail it.";

/** Why this greeting can't be printed, or null when it can. Only a video
 *  background blocks it; the card itself always has a still version. */
export function greetingPrintBlock(
  overrides: { animatedBg?: { category: string; slug: string } | null } | null | undefined,
): string | null {
  return findAnimatedBg(overrides?.animatedBg) ? ANIMATED_PRINT_MESSAGE : null;
}

// ---------------------------------------------------------------------------
// One order, a choice per person: "Mail it" (a postcard) or "Don't mail"
// (no paper), plus optional cards to hand out yourself. Shared by the event
// panel and the holiday-card page (components/print/MixedOrder.tsx).
// ---------------------------------------------------------------------------

export type MailChoice = "mail" | "digital";

/** One line under the per-person list: "Don't mail" means no postcard, nothing else; this page sends nothing digital. */
export const DONT_MAIL_NOTE: Record<"guests" | "contacts", string> = {
  guests: "“Don't mail” just means no postcard. This page never sends anything digital: you can still send these guests the digital invitation from the Replies tab if you want, or leave them out completely.",
  contacts: "“Don't mail” just means no postcard. This page never sends anything digital: you can still send these contacts the greeting by email or a share link if you want, or leave them out completely.",
};

/** "Mail it" to start with: everyone with a complete, deliverable address (when mailing is on). */
export function defaultMailChoice(readyIds: readonly string[], mailAvailable: boolean): Set<string> {
  return mailAvailable ? new Set(readyIds) : new Set();
}

/** Who gets a postcard: the people who can be mailed AND are set to "Mail it", in list order. */
export function mailedPeople<T extends { id: string }>(ready: readonly T[], mailIt: ReadonlySet<string>): T[] {
  return ready.filter((p) => mailIt.has(p.id));
}

/** The price summary: postcards x price, packs x pack price (the total is the quote's). */
export function priceSummaryLines(quote: Pick<MixedPrintQuote, "lines">): { label: string; amount: string }[] {
  return (quote.lines ?? []).map((l) =>
    l.mode === "mail_to_guests"
      ? { label: `${l.quantity} postcard${l.quantity === 1 ? "" : "s"} × ${dollars(l.unitCents)}`, amount: dollars(l.retailCents) }
      : {
          label: `${l.packs ?? 0} pack${l.packs === 1 ? "" : "s"} of ${l.packs ? l.quantity / l.packs : 10} × ${dollars(l.packCents ?? 0)}`,
          amount: dollars(l.retailCents),
        },
  );
}

/**
 * The inline "add address" form on the print page: null when it can be
 * saved, else what's wrong. Unlike the guest list, all blank is not fine
 * here: the point is to add one. Same rules as the API (mailingAddress.ts).
 */
export function inlineAddressProblem(a: AddressInput): AddressProblem | null {
  const r = normalizeUsAddress({ ...a, country: a.country ?? "US" });
  if (!r.ok) return r.error;
  return r.address ? null : "address_incomplete";
}

/**
 * The print line on a greeting in the list: "1 postcard · At the printer",
 * "10 cards to you · On the way", "2 postcards + 10 cards to you · Preparing",
 * plus "(2 orders)" when there were more.
 */
export function greetingPrintBadgeText(b: { state: string; postcards: number; packCards: number; orders: number }): string {
  const what = [
    b.postcards ? `${b.postcards} postcard${b.postcards === 1 ? "" : "s"}` : null,
    b.packCards ? `${b.packCards} cards to you` : null,
  ]
    .filter(Boolean)
    .join(" + ");
  const state = ORDER_STATE_TEXT[b.state] ?? b.state;
  return `${what || "Printed cards"} · ${state}${b.orders > 1 ? ` (${b.orders} orders)` : ""}`;
}
