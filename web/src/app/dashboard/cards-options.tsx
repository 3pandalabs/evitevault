"use client";

import { ArrowRight, BookUser, IdCard, Mail, Printer, Send, Video } from "lucide-react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { usePaymentsAllowed } from "@/lib/appPayments";
import { cn } from "@/lib/utils";
import { HUES, INK, KIND_HUE, PRESS, type Hue } from "./palette";
import { useMe } from "./me-context";
import { GreetingArt } from "./studio";

// Cards & greetings (simple flow R5, 2026-12-20, Anil approved): everything
// that is NOT an event invitation lives behind one top-bar tab and one page,
// /dashboard/cards. The old Create menu (create-menu.tsx) is gone: "New
// invite" is its own big button, and the "My …" lists moved here (greeting
// cards, video greetings, contacts) and to Home (invitations). Routes stay as
// they were (/dashboard/quick, /dashboard/panda-video).

export type CardOption = {
  href: string;
  title: string;
  /** Short label for the compact Home row. */
  short: string;
  body: string;
  icon: LucideIcon;
  hue: Hue;
  art?: (p: { className?: string }) => React.ReactNode;
};

/** The three things anyone can make here, in the order they show. */
export const CARD_OPTIONS: CardOption[] = [
  {
    href: "/dashboard/greetings/new",
    title: "Greeting card",
    short: "Greeting card",
    body: "A designed message. No date, no RSVP.",
    icon: Mail,
    hue: KIND_HUE.greeting,
    art: GreetingArt,
  },
  {
    href: "/dashboard/quick",
    title: "Quick greeting",
    short: "Quick greeting",
    body: "Pick an occasion, a card is ready. Share it on WhatsApp.",
    icon: Send,
    hue: "emerald",
  },
  {
    href: "/dashboard/panda-video",
    title: "Video greeting",
    short: "Video greeting",
    body: "Your wishes read aloud over a video clip.",
    icon: Video,
    hue: "amber",
    art: VideoGreetingArt,
  },
];

// Holiday cards: a greeting card mailed as printed postcards. Only while
// printing is on for the account, never in the Android app (a purchase).
// `?holiday=1` makes the new-greeting page land on "Mail as printed cards".
const HOLIDAY_OPTION: CardOption = {
  href: "/dashboard/greetings/new?holiday=1",
  title: "Holiday card",
  short: "Holiday card",
  body: "Design a card, we print it and mail it to your contacts.",
  icon: Printer,
  hue: "rose",
};

// Business cards: 3PandaLabs' own printed business cards. Admins only (the
// API decides: `features.businessCards`, and the page's routes 404 for
// everyone else), never in the Android app (a purchase).
const BUSINESS_CARDS_OPTION: CardOption = {
  href: "/dashboard/print/business-cards",
  title: "Business cards",
  short: "Business cards",
  body: "Admin: design and order printed 3PandaLabs cards.",
  icon: IdCard,
  hue: "violet",
};

/** The "My …" lists that live on the Cards & greetings page. */
export const CARD_LISTS: { href: string; label: string; icon: LucideIcon; hue: Hue; printOnly?: boolean }[] = [
  { href: "/dashboard/greetings", label: "My greeting cards", icon: Mail, hue: KIND_HUE.greeting },
  { href: "/dashboard/panda-video", label: "My video greetings", icon: Video, hue: "amber" },
  { href: "/dashboard/contacts", label: "My contacts", icon: BookUser, hue: KIND_HUE.greeting, printOnly: true },
];

/** Paths that light up the "Cards & greetings" tab. */
export const CARDS_PATHS = [
  "/dashboard/cards",
  "/dashboard/greetings",
  "/dashboard/quick",
  "/dashboard/panda-video",
  "/dashboard/contacts",
  "/dashboard/print",
];

/** What this account may make here: the three, plus holiday / business cards when allowed. */
export function useCardOptions(): CardOption[] {
  const me = useMe();
  // Website only, and never in a free-only market (India).
  const paymentsOk = usePaymentsAllowed(me);
  const holiday = Boolean(me?.features?.printCards) && paymentsOk;
  const businessCards = Boolean(me?.features?.businessCards) && paymentsOk;
  return [
    ...CARD_OPTIONS,
    ...(holiday ? [HOLIDAY_OPTION] : []),
    ...(businessCards ? [BUSINESS_CARDS_OPTION] : []),
  ];
}

/** The little picture for Video greeting: a portrait video frame with a play
 *  triangle and a sound badge, in the same style as the studio art. */
export function VideoGreetingArt({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 100" className={className}>
      <rect x="34" y="16" width="52" height="68" rx="10" className="fill-white stroke-zinc-900" strokeWidth="3" />
      <path d="M52 40 L72 50 L52 60 Z" className="fill-zinc-900" />
      <circle cx="98" cy="52" r="14" className="fill-amber-400 stroke-zinc-900" strokeWidth="3" />
      <path d="M94 48 q4 4 0 8" className="fill-none stroke-zinc-900" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M99 44 q7 8 0 16" className="fill-none stroke-zinc-900" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M16 12 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 l6 -2 z" className="fill-emerald-400 rv-twinkle" />
    </svg>
  );
}

/** One option as a big tile (the Cards & greetings page). */
export function CardOptionTile({ o }: { o: CardOption }) {
  return (
    <Link
      href={o.href}
      className={cn(
        "group flex min-h-11 min-w-0 items-center gap-3 rounded-2xl border-2 border-transparent px-3 py-3 hover:border-zinc-300",
        HUES[o.hue].card,
        PRESS,
      )}
    >
      {o.art ? (
        <o.art className="h-12 w-14 shrink-0" />
      ) : (
        <span className="flex h-12 w-14 shrink-0 items-center justify-center">
          <span className="flex size-10 items-center justify-center rounded-xl border-2 border-zinc-900 bg-white">
            <o.icon className={cn("size-5", HUES[o.hue].icon)} aria-hidden />
          </span>
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-zinc-900">{o.title}</span>
        <span className="block text-xs text-zinc-700">{o.body}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-zinc-500" aria-hidden />
    </Link>
  );
}

/** Home's compact "Cards & greetings" row: one chip per option + "See all". */
export function CardsRow({ className }: { className?: string }) {
  const options = useCardOptions();
  return (
    <section aria-labelledby="cards-row-title" className={cn("rounded-3xl bg-white p-4", INK.border, INK.shadowSm, className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="cards-row-title" className="text-base font-bold text-zinc-900">
          Cards &amp; greetings
        </h2>
        <Link
          href="/dashboard/cards"
          className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-bold text-rose-700 hover:bg-rose-50"
        >
          See all
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
      <ul className="mt-2 flex flex-wrap gap-2">
        {options.map((o) => (
          <li key={o.href} className="min-w-0">
            <Link
              href={o.href}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold text-zinc-900",
                HUES[o.hue].card,
              )}
            >
              <o.icon className={cn("size-4 shrink-0", HUES[o.hue].icon)} aria-hidden />
              {o.short}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
