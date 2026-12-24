"use client";

import { PartyPopper, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { hostFetch } from "@/lib/api/host";
import { useHindiTyping } from "@/lib/hindi/load";
import { stepHref } from "@/lib/newFlow";
import { nudgeCopy } from "@/lib/nudge";
import { cn } from "@/lib/utils";
import { HUES, STICKER } from "./palette";

/**
 * "Planning your next party?" — the in-app re-engagement nudge. The API
 * decides when (GET /me/nudge: account 14+ days old, no event in 30 days, not
 * dismissed in 30 days) and records the show; dismissing calls
 * POST /me/nudge/dismiss. Renders nothing until the API says show, and
 * nothing at all on an older API (404) or any error.
 */
export function NudgeBanner() {
  const [show, setShow] = useState(false);
  const hindi = useHindiTyping();
  const copy = nudgeCopy(hindi);

  useEffect(() => {
    let live = true;
    hostFetch<{ show: boolean }>("/me/nudge")
      .then((r) => live && setShow(r.show === true))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!show) return null;

  function dismiss() {
    setShow(false);
    hostFetch("/me/nudge/dismiss", { method: "POST" }).catch(() => {});
  }

  return (
    <aside className={cn(STICKER, "flex flex-wrap items-center gap-3 p-4 sm:flex-nowrap")} aria-label={copy.cta}>
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", HUES.amber.pill)}>
        <PartyPopper className="size-5" aria-hidden="true" />
      </span>
      <p className="min-w-0 flex-1 text-sm font-medium text-zinc-800">{copy.text}</p>
      <div className="flex items-center gap-2">
        <Link
          href={stepHref("details")}
          className={cn("inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold", HUES.amber.solid)}
        >
          {copy.cta}
        </Link>
        <button
          type="button"
          onClick={dismiss}
          className="inline-flex size-11 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100"
          aria-label={copy.dismiss}
          title={copy.dismiss}
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
