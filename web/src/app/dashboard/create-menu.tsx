"use client";

import { CalendarDays, ChevronDown, Mail, Plus } from "lucide-react";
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
];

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
              className={cn("flex min-h-11 items-center gap-3 rounded-xl border-2 border-transparent px-2 py-2 hover:border-zinc-900", HUES[o.hue].card)}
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
            i % 2 && "sm:hover:rotate-1",
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-lg font-black text-zinc-900 sm:text-xl">
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-zinc-900 bg-white")}>
                <Plus className="size-4 text-zinc-900 transition-transform duration-300 group-hover:rotate-90 motion-reduce:transition-none" aria-hidden />
              </span>
              New {o.title.toLowerCase()}
            </span>
            <span className="mt-1.5 block text-sm font-medium text-zinc-800">{o.body}</span>
          </span>
          <o.art className="h-16 w-20 shrink-0 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3 motion-reduce:transition-none sm:h-24 sm:w-28" />
        </Link>
      ))}
    </div>
  );
}
