"use client";

import { setHindiTyping, useHindiTyping } from "@/lib/hindi/load";
import { cn } from "@/lib/utils";
import { useMarket } from "@/lib/visitorMarket";

/**
 * Turns Hindi typing on for every HindiField on the page. Prominent for hosts
 * in India, one quiet line for everyone else, off until tapped either way.
 * `compact` = the quiet line everywhere (a second switch further down a form).
 */
export function HindiSwitch({ compact = false, className }: { compact?: boolean; className?: string }) {
  const on = useHindiTyping();
  const loud = useMarket() === "IN" && !compact;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Type in Hindi with English letters"
      onClick={() => setHindiTyping(!on)}
      className={cn(
        "flex min-h-11 items-center gap-3 text-left text-sm",
        loud || on ? "w-full rounded-xl border px-3 py-2" : "text-zinc-600 hover:text-zinc-900",
        on ? "border-violet-300 bg-violet-50 text-zinc-900" : loud && "border-amber-300 bg-amber-50 text-zinc-900",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("relative h-6 w-10 shrink-0 rounded-full transition-colors", on ? "bg-violet-600" : "bg-zinc-300")}
      >
        <span className={cn("absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left]", on ? "left-[18px]" : "left-0.5")} />
      </span>
      <span className="min-w-0">
        <span lang="hi" className={cn(loud || on ? "text-base font-semibold" : "font-medium")}>
          हिंदी
        </span>
        <span className={cn(loud || on ? "block text-xs text-zinc-700" : "ml-1.5 text-xs")}>
          {loud || on ? "Type “Shubh Vivah” in English letters, get शुभ विवाह" : "Type in Hindi with an English keyboard"}
        </span>
      </span>
    </button>
  );
}
