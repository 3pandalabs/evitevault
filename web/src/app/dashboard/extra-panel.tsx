"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * An optional extra, collapsed by default: one row with its title, a one-line
 * description and whether it's on, which expands to the editor. Keeps a tab
 * full of optional features from reading as a wall of panels.
 *
 * The body stays MOUNTED while collapsed (only hidden), so a half-typed form
 * survives collapsing and any card that polls keeps doing so. Header actions
 * (toggles, buttons) live in the body, never inside the expand button: an
 * interactive control inside a button is invalid and swallows clicks.
 */
export function ExtraPanel({
  title,
  icon: Icon,
  description,
  status,
  on,
  actions,
  defaultOpen = false,
  children,
}: {
  title: React.ReactNode;
  icon?: LucideIcon;
  description?: React.ReactNode;
  /** Short state shown on the row, e.g. "On", "Off", "3 questions". */
  status?: React.ReactNode;
  /** Colours the status as active. */
  on?: boolean;
  actions?: React.ReactNode;
  defaultOpen?: boolean;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition-colors hover:bg-zinc-50 sm:px-5"
      >
        {Icon ? <Icon className="size-4 shrink-0 text-zinc-400" /> : null}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-zinc-900">{title}</span>
          {description ? <span className="block text-xs text-zinc-500 sm:text-sm">{description}</span> : null}
        </span>
        {status !== undefined && status !== null ? (
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
              on ? "bg-emerald-50 text-emerald-800" : "bg-zinc-100 text-zinc-500",
            )}
          >
            {status}
          </span>
        ) : null}
        <ChevronDown className={cn("size-4 shrink-0 text-zinc-400 transition-transform", open && "rotate-180")} />
      </button>
      <div id={bodyId} hidden={!open} className="border-t border-zinc-100 px-4 pt-4 pb-5 sm:px-5 max-sm:[&_button]:min-h-11">
        {actions ? <div className="mb-4 flex flex-wrap items-center gap-2">{actions}</div> : null}
        {children}
      </div>
    </section>
  );
}
