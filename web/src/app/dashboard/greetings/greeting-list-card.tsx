"use client";

import { Pencil, Printer } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { GreetingSummary } from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { greetingPrintBadgeText } from "@/lib/printOrder";
import { cn, formatRelative } from "@/lib/utils";
import { usePaymentsAllowed } from "@/lib/appPayments";
import { DeleteGreetingButton } from "./delete-greeting-button";
import { useMe } from "../me-context";
import { MiniCover } from "../mini-cover";
import { HUES, INK, KIND_HUE, STICKER, STICKER_CHIP } from "../palette";

const STATUS_CHIP = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium";
import { fallbackLook, resolveLook, templatesById, type Look } from "../studio";

const H = HUES[KIND_HUE.greeting];

/**
 * One greeting in a list (the dashboard home and the Greetings page share
 * it), drawn as a mini version of the card itself: its design's colours and
 * artwork with the title on the design's surface. The list projection carries
 * the template id but not the per-card overrides, so a recoloured card shows
 * its design's original colours here.
 */
export function GreetingListCard({ g, onDeleted }: { g: GreetingSummary; onDeleted: () => void }) {
  const [look, setLook] = useState<Look>(() => fallbackLook(g.id));
  // Holiday cards: only while printing is on for the account, never in the app.
  const me = useMe();
  // Website only, and never in a free-only market (India).
  const paymentsOk = usePaymentsAllowed(me);
  const canPrint = Boolean(me?.features?.printCards) && paymentsOk;
  useEffect(() => {
    let live = true;
    if (g.templateId) {
      templatesById().then((t) => {
        if (live) setLook(resolveLook(g.id, t.get(g.templateId!), g.themeOverrides));
      });
    }
    return () => {
      live = false;
    };
  }, [g.id, g.templateId, g.themeOverrides]);

  return (
    <article className={cn(STICKER, "flex h-full flex-col overflow-hidden transition-shadow duration-200 hover:shadow-md")}>
      <Link href={`/dashboard/greetings/${g.id}/edit`} aria-label={`Edit ${g.title}`} className="block border-b border-zinc-200">
        <MiniCover look={look} title={g.title} className="h-40">
          <div className="absolute top-3 right-3 left-3 flex items-start justify-between gap-2">
            <span className={cn(STICKER_CHIP, H.sticker, "capitalize")}>{g.occasion ?? "Greeting card"}</span>
            <span aria-hidden className="text-2xl drop-shadow-[2px_2px_0_rgb(24_24_27)]">💌</span>
          </div>
        </MiniCover>
      </Link>
      <div className="flex flex-1 flex-col p-4">
        {g.message ? (
          <p className="line-clamp-2 text-sm text-zinc-700 italic">&ldquo;{g.message}&rdquo;</p>
        ) : (
          <p className="text-sm text-zinc-600">No message yet.</p>
        )}
        {/* Status, so near-identical cards can be told apart at a glance. */}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {g.sentCount ? (
            <span className={cn(STATUS_CHIP, HUES.emerald.pill)}>Emailed to {g.sentCount}</span>
          ) : g.print ? null : (
            <span className={cn(STATUS_CHIP, HUES.amber.pill)}>Not sent yet</span>
          )}
          {g.print ? (
            <span className={cn(STATUS_CHIP, HUES.sky.pill)}>
              <Printer className="size-3" aria-hidden />
              {greetingPrintBadgeText(g.print)}
            </span>
          ) : null}
        </div>
        <p className="mt-auto pt-2 text-xs font-medium text-zinc-600">
          Created {new Date(g.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · edited {formatRelative(g.updatedAt)}
        </p>
      </div>
      <div className="flex items-center gap-2 border-t-2 border-dashed border-zinc-300 px-4 py-3">
        <Link href={`/dashboard/greetings/${g.id}/edit`} className="flex-1">
          <Button size="sm" className={cn("min-h-11 w-full rounded-full font-bold sm:w-auto", INK.border, H.solid)}>
            <Pencil className="size-4" />
            Edit &amp; send
          </Button>
        </Link>
        {canPrint ? (
          // Always labelled (phones too): an icon alone was easy to miss. A
          // card on a video background goes to the same page, which explains
          // why it can't print and how to fix it.
          <Link href={`/dashboard/greetings/${g.id}/print`} aria-label={`Print and mail ${g.title}`}>
            <Button size="sm" variant="outline" className="min-h-11 rounded-full">
              <Printer className="size-4" />
              Print &amp; mail
            </Button>
          </Link>
        ) : null}
        <DeleteGreetingButton greetingId={g.id} title={g.title} onDeleted={onDeleted} />
      </div>
    </article>
  );
}
