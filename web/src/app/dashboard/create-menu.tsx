"use client";

import { CalendarDays, ChevronDown, Mail, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { HUES, KIND_HUE, type Hue } from "./palette";

// The two things a host can make. Shared by the header's "Create" menu and the
// home page's side-by-side choice, so the wording is the same everywhere.
export const CREATE_OPTIONS: { href: string; title: string; body: string; icon: LucideIcon; hue: Hue }[] = [
  {
    href: "/dashboard/events/new",
    title: "Invitation",
    body: "An event with a date, place and RSVPs.",
    icon: CalendarDays,
    hue: KIND_HUE.invitation,
  },
  {
    href: "/dashboard/greetings/new",
    title: "Greeting card",
    body: "A designed message. No date, no RSVP.",
    icon: Mail,
    hue: KIND_HUE.greeting,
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
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-gradient-to-r from-violet-600 to-rose-600 px-4 text-sm font-medium text-white shadow-sm transition-opacity hover:opacity-90"
      >
        <Plus className="size-4" />
        Create
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div
          role="menu"
          className="z-40 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg max-sm:fixed max-sm:inset-x-4 max-sm:top-[60px] sm:absolute sm:right-0 sm:mt-2 sm:w-72"
        >
          {CREATE_OPTIONS.map((o) => (
            <Link
              key={o.href}
              href={o.href}
              role="menuitem"
              onClick={() => setOpen(false)}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5",
                o.hue === "violet" ? "hover:bg-violet-50" : "hover:bg-rose-50",
              )}
            >
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", HUES[o.hue].tile)}>
                <o.icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-zinc-900">{o.title}</span>
                <span className="block text-xs text-zinc-500">{o.body}</span>
              </span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Home page: the same two choices as cards, side by side. */
export function CreateChoice({ className }: { className?: string }) {
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2", className)}>
      {CREATE_OPTIONS.map((o) => (
        <Link
          key={o.href}
          href={o.href}
          className={cn("flex min-h-11 items-center gap-3 rounded-2xl border px-4 py-3.5 transition-colors", HUES[o.hue].card)}
        >
          <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl shadow-sm", HUES[o.hue].tile)}>
            <o.icon className="size-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-900">New {o.title.toLowerCase()}</span>
            <span className="block text-xs text-zinc-600">{o.body}</span>
          </span>
          <Plus className={cn("size-5 shrink-0", HUES[o.hue].icon)} aria-hidden />
        </Link>
      ))}
    </div>
  );
}
