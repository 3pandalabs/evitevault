"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { GreetingSummary } from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { cn, formatRelative } from "@/lib/utils";
import { DeleteGreetingButton } from "./delete-greeting-button";
import { MiniCover } from "../mini-cover";
import { HUES, INK, KIND_HUE, STICKER, STICKER_CHIP } from "../palette";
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
    <article className={cn(STICKER, "flex h-full flex-col overflow-hidden transition-transform duration-200 hover:-translate-y-1 hover:rotate-[0.5deg] motion-reduce:transition-none motion-reduce:hover:transform-none")}>
      <Link href={`/dashboard/greetings/${g.id}/edit`} aria-label={`Edit ${g.title}`} className="block border-b-2 border-zinc-900">
        <MiniCover look={look} title={g.title} className="h-40">
          <div className="absolute top-3 right-3 left-3 flex items-start justify-between gap-2">
            <span className={cn(STICKER_CHIP, H.sticker, "-rotate-3 capitalize")}>{g.occasion ?? "Greeting card"}</span>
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
        <p className="mt-auto pt-2 text-xs font-medium text-zinc-600">Edited {formatRelative(g.updatedAt)}</p>
      </div>
      <div className="flex items-center gap-2 border-t-2 border-dashed border-zinc-300 px-4 py-3">
        <Link href={`/dashboard/greetings/${g.id}/edit`} className="flex-1">
          <Button size="sm" className={cn("min-h-11 w-full rounded-full font-bold sm:w-auto", INK.border, H.solid)}>
            <Pencil className="size-4" />
            Edit &amp; send
          </Button>
        </Link>
        <DeleteGreetingButton greetingId={g.id} title={g.title} onDeleted={onDeleted} />
      </div>
    </article>
  );
}
