"use client";

import { BookUser, CalendarDays, ChevronDown, IdCard, Mail, Plus, Printer, Video } from "lucide-react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { usePaymentsAllowed } from "@/lib/appPayments";
import { cn } from "@/lib/utils";
import { CREATE_BUTTON, HUES, INK, KIND_HUE, PRESS, PRESS_TILT, STICKER, type Hue } from "./palette";
import { useMe } from "./me-context";
import { GreetingArt, InvitationArt } from "./studio";

// The two things a host can make. Shared by the header's "Create" menu and the
// home page's side-by-side choice, so the wording is the same everywhere.
export const CREATE_OPTIONS: {
  href: string;
  title: string;
  body: string;
  icon: LucideIcon;
  hue: Hue;
  art: (p: { className?: string }) => React.ReactNode;
}[] = [
  {
    href: "/dashboard/events/new",
    title: "Invitation",
    body: "An event with a date, place and RSVPs.",
    icon: CalendarDays,
    hue: KIND_HUE.invitation,
    art: InvitationArt,
  },
  {
    href: "/dashboard/greetings/new",
    title: "Greeting card",
    body: "A designed message. No date, no RSVP.",
    icon: Mail,
    hue: KIND_HUE.greeting,
    art: GreetingArt,
  },
  {
    href: "/dashboard/panda-video",
    title: "Video greeting",
    body: "Your wishes read aloud over a video clip.",
    icon: Video,
    hue: "amber",
    art: VideoGreetingArt,
  },
];

/** The create tile's little picture: a portrait video frame with a play
 *  triangle and a sound badge, in the same ink-outlined style as the studio
 *  art in studio.tsx. */
function VideoGreetingArt({ className }: { className?: string }) {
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

// "Your things" lists, which left the top bar on 2026-12-08 (Anil: the bar is
// Home, Quick share, Create, Contacts). They live under Create, below the
// three "new" items, so no route lost its way in.
// Contacts (the holiday-card address book) left the top bar the same day: it
// is a helper for mailing printed cards, not a place hosts go first. Shown
// only while printing is on for the account (`features.printCards`).
const YOUR_LISTS: { href: string; label: string; icon: LucideIcon; hue: Hue; printOnly?: boolean }[] = [
  { href: "/dashboard/events", label: "My invitations", icon: CalendarDays, hue: KIND_HUE.invitation },
  { href: "/dashboard/greetings", label: "My greeting cards", icon: Mail, hue: KIND_HUE.greeting },
  { href: "/dashboard/panda-video", label: "My video greetings", icon: Video, hue: "amber" },
  { href: "/dashboard/contacts", label: "My contacts", icon: BookUser, hue: KIND_HUE.greeting, printOnly: true },
];

// Holiday cards: a greeting card mailed as printed postcards. Only in the
// Create menu (not the home tiles), only while printing is on for the account,
// never in the Android app (a purchase). `?holiday=1` makes the new-greeting
// page land on "Mail as printed cards" after saving.
const HOLIDAY_OPTION = {
  href: "/dashboard/greetings/new?holiday=1",
  title: "Holiday card",
  body: "Design a card, we print it and mail it to your contacts.",
};

// Business cards: 3PandaLabs' own printed business cards. Admins only (the
// API decides: `features.businessCards`, and the page's routes 404 for
// everyone else), never in the Android app (a purchase).
const BUSINESS_CARDS_OPTION = {
  href: "/dashboard/print/business-cards",
  title: "Business cards",
  body: "Admin: design and order printed 3PandaLabs cards.",
};

/** Paths that light up the Create tab: making something or one of its lists. */
const CREATE_PATHS = YOUR_LISTS.map((l) => l.href);

/**
 * Top-bar "Create" tab: a menu with the three things a host can make and,
 * under them, the lists of what they have made. On phones the menu is a
 * full-width sheet under the header (the nav row scrolls sideways, so an
 * absolutely placed menu would be clipped by it); from md it drops under the
 * tab. `top-[115px]` = the phone header height, as in the event page rail.
 */
export function CreateMenu() {
  const pathname = usePathname() ?? "";
  const me = useMe();
  const printCards = Boolean(me?.features?.printCards);
  // Website only, and never in a free-only market (India).
  const paymentsOk = usePaymentsAllowed(me);
  const holiday = printCards && paymentsOk;
  const businessCards = Boolean(me?.features?.businessCards) && paymentsOk;
  // Remembers the page it was opened on, so moving to another page (a link
  // here, or the browser's back button) closes it without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean | ((o: boolean) => boolean)) =>
    setOpenOn(() => ((typeof v === "function" ? v(open) : v) ? pathname : null));
  const root = useRef<HTMLDivElement>(null);
  const on = CREATE_PATHS.some((m) => pathname === m || pathname.startsWith(`${m}/`));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpenOn(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenOn(null);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="md:relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "my-1 inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-bold md:my-0",
          INK.border,
          INK.shadowSm,
          CREATE_BUTTON,
          PRESS,
          on && "ring-2 ring-violet-300 ring-offset-1",
        )}
      >
        <Plus className="size-4" aria-hidden />
        Create
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div
          role="menu"
          className={cn(
            STICKER,
            "rv-pop z-40 max-h-[75vh] overflow-y-auto p-2 max-md:fixed max-md:inset-x-4 max-md:top-[115px] md:absolute md:left-0 md:mt-2 md:grid md:w-[40rem] md:grid-cols-[3fr_2fr] md:gap-2",
          )}
        >
          {/* Expanded menu (2026-12-08): New on the left, Yours on the right
              from md; stacked on phones. */}
          <div className="space-y-1.5">
            <div className="px-2 pt-1 text-xs font-semibold uppercase tracking-wide text-zinc-600">New</div>
            {CREATE_OPTIONS.map((o) => (
              <Link
                key={o.href}
                href={o.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={cn("flex min-h-11 items-center gap-3 rounded-xl border-2 border-transparent px-2 py-2 hover:border-zinc-300", HUES[o.hue].card)}
              >
                <o.art className="h-12 w-14 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-zinc-900">{o.title}</span>
                  <span className="block text-xs text-zinc-700">{o.body}</span>
                </span>
              </Link>
            ))}
            {holiday ? (
              <Link
                href={HOLIDAY_OPTION.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={cn("flex min-h-11 items-center gap-3 rounded-xl border-2 border-transparent px-2 py-2 hover:border-zinc-300", HUES.rose.card)}
              >
                <span className="flex h-12 w-14 shrink-0 items-center justify-center">
                  <span className="flex size-10 items-center justify-center rounded-xl border-2 border-zinc-900 bg-white">
                    <Printer className="size-5 text-rose-600" aria-hidden />
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-zinc-900">{HOLIDAY_OPTION.title}</span>
                  <span className="block text-xs text-zinc-700">{HOLIDAY_OPTION.body}</span>
                </span>
              </Link>
            ) : null}
            {businessCards ? (
              <Link
                href={BUSINESS_CARDS_OPTION.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={cn("flex min-h-11 items-center gap-3 rounded-xl border-2 border-transparent px-2 py-2 hover:border-zinc-300", HUES.violet.card)}
              >
                <span className="flex h-12 w-14 shrink-0 items-center justify-center">
                  <span className="flex size-10 items-center justify-center rounded-xl border-2 border-zinc-900 bg-white">
                    <IdCard className="size-5 text-violet-600" aria-hidden />
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-zinc-900">{BUSINESS_CARDS_OPTION.title}</span>
                  <span className="block text-xs text-zinc-700">{BUSINESS_CARDS_OPTION.body}</span>
                </span>
              </Link>
            ) : null}
          </div>
          <div className="mt-2 space-y-1 border-t border-zinc-200 pt-2 md:mt-0 md:rounded-xl md:border-t-0 md:bg-zinc-50 md:p-1.5">
            <div className="px-2 pt-1 text-xs font-semibold uppercase tracking-wide text-zinc-600">Yours</div>
            {YOUR_LISTS.filter((l) => !l.printOnly || printCards).map((l) => (
              <Link
                key={l.href}
                href={l.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-zinc-800 hover:bg-white"
              >
                <l.icon className={cn("size-4", HUES[l.hue].icon)} aria-hidden />
                {l.label}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Home page: the same two choices as big, tactile, illustrated tiles that
 * lift and tilt on hover and squash into their shadow on press.
 */
export function CreateChoice({ className }: { className?: string }) {
  return (
    <div className={cn("grid gap-4 sm:grid-cols-2 sm:gap-5", className)}>
      {CREATE_OPTIONS.map((o) => (
        <Link
          key={o.href}
          href={o.href}
          className={cn(
            "group relative flex min-h-11 items-center gap-4 overflow-hidden rounded-3xl px-5 py-5 sm:py-6",
            INK.border,
            INK.shadow,
            HUES[o.hue].sticker,
            PRESS_TILT,
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-lg font-bold text-zinc-900 sm:text-xl">
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white")}>
                <Plus className="size-4 text-zinc-900 transition-transform duration-300 group-hover:rotate-90 motion-reduce:transition-none" aria-hidden />
              </span>
              New {o.title.toLowerCase()}
            </span>
            <span className="mt-1.5 block text-sm font-medium text-zinc-800">{o.body}</span>
          </span>
          <o.art className="h-16 w-20 shrink-0 transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none sm:h-24 sm:w-28" />
        </Link>
      ))}
    </div>
  );
}
