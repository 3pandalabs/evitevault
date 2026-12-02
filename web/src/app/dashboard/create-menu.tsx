"use client";

import { CalendarDays, ChevronDown, Mail, Plus, Video } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CREATE_BUTTON, HUES, INK, KIND_HUE, PRESS, PRESS_TILT, STICKER, type Hue } from "./palette";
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
    title: "Panda video",
    body: "Your wishes read aloud over a panda clip.",
    icon: Video,
    hue: "amber",
    art: PandaVideoArt,
  },
];

/** The create tile's little picture: a panda face with a play badge, in the
 *  same ink-outlined style as the studio art in studio.tsx. */
function PandaVideoArt({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 100" className={className}>
      <circle cx="38" cy="28" r="12" className="fill-zinc-900" />
      <circle cx="82" cy="28" r="12" className="fill-zinc-900" />
      <circle cx="60" cy="54" r="32" className="fill-white stroke-zinc-900" strokeWidth="3" />
      <ellipse cx="47" cy="48" rx="8" ry="10" className="fill-zinc-900" transform="rotate(-15 47 48)" />
      <ellipse cx="73" cy="48" rx="8" ry="10" className="fill-zinc-900" transform="rotate(15 73 48)" />
      <circle cx="49" cy="46" r="2.5" className="fill-white" />
      <circle cx="71" cy="46" r="2.5" className="fill-white" />
      <ellipse cx="60" cy="62" rx="5" ry="4" className="fill-zinc-900" />
      <path d="M54 70 q6 5 12 0" className="fill-none stroke-zinc-900" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="98" cy="78" r="14" className="fill-amber-400 stroke-zinc-900" strokeWidth="3" />
      <path d="M94 71 L106 78 L94 85 Z" className="fill-zinc-900" />
      <path d="M16 12 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 l6 -2 z" className="fill-emerald-400 rv-twinkle" />
    </svg>
  );
}

/** Header button: "Create" opens a two-item menu (invitation / greeting card). */
export function CreateMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold", INK.border, INK.shadowSm, CREATE_BUTTON, PRESS)}
      >
        <Plus className="size-4" />
        Create
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div
          role="menu"
          className={cn(STICKER, "rv-pop z-40 space-y-1.5 p-2 max-sm:fixed max-sm:inset-x-4 max-sm:top-[64px] sm:absolute sm:right-0 sm:mt-2 sm:w-80")}
        >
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
      {CREATE_OPTIONS.map((o, i) => (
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
