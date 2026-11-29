"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import type { GreetingSummary } from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { formatRelative } from "@/lib/utils";
import { DeleteGreetingButton } from "./delete-greeting-button";
import { HUES, KIND_HUE } from "../palette";

const H = HUES[KIND_HUE.greeting];

/** One greeting in a list: the dashboard home and the Greetings page share it. */
export function GreetingListCard({ g, onDeleted }: { g: GreetingSummary; onDeleted: () => void }) {
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm shadow-zinc-900/[0.03] transition-colors hover:border-rose-300">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${H.pill}`}>
          {g.occasion ?? "Greeting card"}
        </span>
        <span className="ml-auto text-xs text-zinc-500">edited {formatRelative(g.updatedAt)}</span>
      </div>
      <Link
        href={`/dashboard/greetings/${g.id}/edit`}
        className="mt-2 block truncate font-semibold text-zinc-900 hover:underline"
      >
        {g.title}
      </Link>
      {g.message ? <p className="mt-1 line-clamp-2 flex-1 text-sm text-zinc-500">{g.message}</p> : <div className="flex-1" />}
      <div className="mt-4 flex items-center gap-2 border-t border-zinc-100 pt-4">
        <Link href={`/dashboard/greetings/${g.id}/edit`}>
          <Button variant="outline" size="sm" className="min-h-11 rounded-full">
            <Pencil className="size-4" />
            Edit &amp; send
          </Button>
        </Link>
        <DeleteGreetingButton greetingId={g.id} title={g.title} onDeleted={onDeleted} />
      </div>
    </article>
  );
}
