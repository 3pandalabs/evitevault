"use client";

import { ChevronDown } from "lucide-react";
import { useSyncExternalStore } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { HUES, INK, PRESS, type Hue } from "./palette";

// --- collapsible section ------------------------------------------------------

// Subscribers for same-tab writes: localStorage's own "storage" event only
// fires in *other* tabs, so a toggle notifies these by hand.
const storedFlagSubs = new Set<() => void>();

/**
 * A boolean kept in localStorage, read through useSyncExternalStore so the
 * server renders `fallback` and the client swaps to the saved value with no
 * hydration mismatch (and no setState-in-effect). Writing updates every live
 * instance in this tab and, via the native event, other tabs.
 */
function useStoredFlag(key: string, fallback: boolean): [boolean, (v: boolean) => void] {
  const raw = useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      storedFlagSubs.add(cb);
      return () => {
        window.removeEventListener("storage", cb);
        storedFlagSubs.delete(cb);
      };
    },
    () => window.localStorage.getItem(key),
    () => null,
  );
  const value = raw === "0" || raw === "1" ? raw === "1" : fallback;
  const set = (v: boolean) => {
    try {
      window.localStorage.setItem(key, v ? "1" : "0");
    } catch {
      // private mode / storage full — fall through and still notify.
    }
    storedFlagSubs.forEach((cb) => cb());
  };
  return [value, set];
}

/**
 * A home list section whose heading (the kind's coloured sticker label) is a
 * toggle: tap to fold the cards away, leaving just the title, a count and a
 * chevron. The open/closed choice is remembered per section in localStorage,
 * read after mount so SSR and the first client render agree. The "See all" /
 * action link sits beside it and only shows while open.
 */
export function CollapsibleSection({
  icon: Icon,
  hue,
  title,
  count,
  action,
  storageKey,
  defaultOpen,
  children,
}: {
  icon: LucideIcon;
  hue: Hue;
  title: string;
  count?: number;
  action?: React.ReactNode;
  storageKey: string;
  defaultOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setStored] = useStoredFlag(storageKey, defaultOpen);
  function toggle() {
    setStored(!open);
  }
  const panelId = `sec-${storageKey.replace(/[^a-z0-9]/gi, "-")}`;
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={panelId}
          className={cn(
            "inline-flex min-h-11 items-center gap-2.5 rounded-full bg-white py-1 pr-3 pl-1.5 text-lg font-bold text-zinc-900",
            INK.border,
            INK.shadowSm,
            PRESS,
          )}
        >
          <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full border border-zinc-200", HUES[hue].tile)}>
            <Icon className="size-4" aria-hidden />
          </span>
          {title}
          {count ? (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-bold text-zinc-600">{count}</span>
          ) : null}
          <ChevronDown className={cn("size-4 text-zinc-500 transition-transform", !open && "-rotate-90")} aria-hidden />
        </button>
        {open ? action : null}
      </div>
      {open ? <div id={panelId}>{children}</div> : null}
    </section>
  );
}

