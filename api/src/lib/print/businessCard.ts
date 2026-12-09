// Business cards (admin only): 3PandaLabs' own printed business cards, made
// with the printed-cards pipeline (PRINTING.md "Business cards"). The pure
// rules: who may order, the card's fields and templates, quantities, price.
// No db, no env reads (overrides are passed in), so the tests import this
// directly.
//
// - Admins only (a real admin, or an admin's test host for a 50-cent test
//   order), WHATEVER PRINT_US says: this is an internal tool, not a product.
// - Gelato prints them (GELATO_PRODUCT_UID_BUSINESS_CARD, 3.5 x 2in, both
//   sides) and ships one box to one address. The order is a normal
//   print_orders row (source 'business_card', mode ship_to_host), so Stripe
//   checkout, the order job, Gelato webhooks and tracking are the same code.
// - Price = Gelato's live quote (cards + the chosen shipping) plus a markup,
//   rounded up to the cent (retailFromCost in policy.ts), tax included.

import type { FeatureViewer } from "../videoInvites/policy.js";
import { chargeCents } from "../testMode/policy.js";
import { featureMode } from "../videoInvites/policy.js";
import { margin, retailFromCost } from "./policy.js";

/** print_orders.source and .product for a business-card order. */
export const BUSINESS_CARD_SOURCE = "business_card";
export const BUSINESS_CARD_PRODUCT = "business-card-3.5x2";

/** Trim size, inches (US standard). Bleed is the shared PRINT_BLEED_IN. */
export const BUSINESS_CARD_TRIM_IN = { width: 3.5, height: 2 } as const;

export const BUSINESS_CARD_TEMPLATES = ["classic", "bold", "minimal"] as const;
export type BusinessCardTemplate = (typeof BUSINESS_CARD_TEMPLATES)[number];

/** The quantities offered (Gelato's price breaks; one box each). */
export const BUSINESS_CARD_QUANTITIES = [50, 100, 250, 500, 1000] as const;

/** Markup on Gelato's cost (cards + shipping), basis points: 2500 = +25%. */
export const DEFAULT_BUSINESS_CARD_MARKUP_BPS = 2500;
export const BUSINESS_CARD_MARKUP_ENV = "PRINT_BUSINESS_CARD_MARKUP_BPS";

/** The 3PandaLabs defaults the form starts from (all editable). */
export const BUSINESS_CARD_DEFAULTS = {
  name: "Prachi Bhatnagar",
  title: "Co-founder",
  company: "3PandaLabs",
  email: "3pandas@3pandalabs.com",
  phone: "+1 (332) 316-8453",
  website: "3pandalabs.com",
  addressLine: "",
  template: "classic" as BusinessCardTemplate,
};

export const BUSINESS_CARD_LIMITS = {
  name: 60,
  title: 60,
  company: 60,
  email: 80,
  phone: 30,
  website: 80,
  addressLine: 100,
} as const;

export type BusinessCard = {
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  website: string;
  addressLine: string;
  template: BusinessCardTemplate;
};

export type BusinessCardInput = Partial<Record<keyof typeof BUSINESS_CARD_LIMITS, string | null>> & { template?: string | null };

export type BusinessCardProblem =
  | "name_required"
  | "company_required"
  | "bad_email"
  | "bad_phone"
  | "bad_website"
  | "bad_template"
  | "too_long";

/** One line of text: newlines and runs of spaces collapsed, trimmed. */
function clean(v: string | null | undefined): string {
  return (v ?? "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
}

/**
 * The card as it will be printed, or the first problem. Name and company are
 * required; the rest may be blank (that line is left off the card). A website
 * loses its scheme and trailing slash ("https://3pandalabs.com/" ->
 * "3pandalabs.com").
 */
export function normalizeBusinessCard(input: BusinessCardInput): { ok: true; card: BusinessCard } | { ok: false; error: BusinessCardProblem } {
  const card: BusinessCard = {
    name: clean(input.name),
    title: clean(input.title),
    company: clean(input.company),
    email: clean(input.email).toLowerCase(),
    phone: clean(input.phone),
    website: clean(input.website)
      .replace(/^https?:\/\//i, "")
      .replace(/\/+$/, ""),
    addressLine: clean(input.addressLine),
    template: (input.template ?? "classic") as BusinessCardTemplate,
  };
  for (const k of Object.keys(BUSINESS_CARD_LIMITS) as (keyof typeof BUSINESS_CARD_LIMITS)[]) {
    if (card[k].length > BUSINESS_CARD_LIMITS[k]) return { ok: false, error: "too_long" };
  }
  if (!card.name) return { ok: false, error: "name_required" };
  if (!card.company) return { ok: false, error: "company_required" };
  if (card.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(card.email)) return { ok: false, error: "bad_email" };
  if (card.phone && (!/^[+()\d\s.\-x]+$/i.test(card.phone) || (card.phone.match(/\d/g) ?? []).length < 7)) {
    return { ok: false, error: "bad_phone" };
  }
  if (card.website && (/\s/.test(card.website) || !/^[^/.]+(\.[^/.]+)+(\/.*)?$/.test(card.website))) {
    return { ok: false, error: "bad_website" };
  }
  if (!(BUSINESS_CARD_TEMPLATES as readonly string[]).includes(card.template)) return { ok: false, error: "bad_template" };
  return { ok: true, card };
}

/**
 * The words on each side. Front: the person (name, title, then the contact
 * lines that are filled in). Back: the brand (company, website). The PDF and
 * the web preview both lay out exactly these lines.
 */
export function businessCardLines(card: BusinessCard): {
  front: { name: string; title: string; company: string; contacts: string[] };
  back: { company: string; website: string };
} {
  return {
    front: {
      name: card.name,
      title: card.title,
      company: card.company,
      contacts: [card.email, card.phone, card.website, card.addressLine].filter(Boolean),
    },
    back: { company: card.company, website: card.website },
  };
}

// ---------------------------------------------------------------------------
// Who, and the job.
// ---------------------------------------------------------------------------

/** Admins only, whatever PRINT_US says: a real admin, or an admin's test host (test mode). */
export function businessCardsVisibleTo(viewer: FeatureViewer): boolean {
  return viewer.realAdmin || viewer.adminTestHost;
}

/** Whether business cards can be ordered: Gelato's key and product, plus Stripe. */
export function businessCardsConfigured(env: Record<string, string | undefined>): boolean {
  return Boolean(env.GELATO_API_KEY?.trim() && env.GELATO_PRODUCT_UID_BUSINESS_CARD?.trim());
}

/**
 * What the print order job works on. PRINT_US on or admins: every order.
 * PRINT_US off: only business cards (an admin tool that ignores PRINT_US),
 * and only when they are configured; otherwise the job does not start.
 */
export function printJobScope(env: Record<string, string | undefined>): "all" | "business_cards" | "off" {
  if (featureMode(env.PRINT_US) !== "off") return "all";
  return businessCardsConfigured(env) ? "business_cards" : "off";
}

// ---------------------------------------------------------------------------
// Price.
// ---------------------------------------------------------------------------

/** PRINT_BUSINESS_CARD_MARKUP_BPS when it is a sane integer (0..50000), else the default. */
export function businessCardMarkupBps(override: string | undefined): number {
  const n = Number((override ?? "").trim());
  if (!override || !override.trim() || !Number.isInteger(n) || n < 0 || n > 50_000) return DEFAULT_BUSINESS_CARD_MARKUP_BPS;
  return n;
}

export type BusinessCardPrice =
  | {
      ok: true;
      quantity: number;
      /** Gelato's cost: cards + shipping. */
      providerCostCents: number;
      /** Cost plus markup, rounded up: what the order is worth (tax included). */
      retailCents: number;
      /** Retail per card, rounded (print_orders.unit_cents). */
      unitCents: number;
      /** What Stripe charges: retail, or 50 cents in test mode. */
      chargeCents: number;
      marginCents: number;
      marginBps: number;
      markupBps: number;
      taxCents: 0;
      taxInclusive: true;
      testMode: boolean;
    }
  | { ok: false; reason: "bad_quantity" | "no_cost" };

export function priceBusinessCards(args: { quantity: number; providerCostCents: number; markupBps: number; testMode: boolean }): BusinessCardPrice {
  if (!(BUSINESS_CARD_QUANTITIES as readonly number[]).includes(args.quantity)) return { ok: false, reason: "bad_quantity" };
  if (!Number.isInteger(args.providerCostCents) || args.providerCostCents <= 0) return { ok: false, reason: "no_cost" };
  const retailCents = retailFromCost(args.providerCostCents, args.markupBps);
  const m = margin(retailCents, args.providerCostCents);
  return {
    ok: true,
    quantity: args.quantity,
    providerCostCents: args.providerCostCents,
    retailCents,
    unitCents: Math.round(retailCents / args.quantity),
    chargeCents: chargeCents(retailCents, args.testMode),
    marginCents: m.marginCents,
    marginBps: m.marginBps,
    markupBps: args.markupBps,
    taxCents: 0,
    taxInclusive: true,
    testMode: args.testMode,
  };
}
