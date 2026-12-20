"use client";

import { ArrowRight, BookUser, Mail, Pencil, Send, Video, Volume2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  listGreetings,
  listPandaVideos,
  type GreetingSummary,
  type PandaVideoSummary,
} from "@/lib/api/host";
import { CATEGORY_LABELS } from "@/lib/templateCategories";
import { cn } from "@/lib/utils";
import { CardOptionTile, useCardOptions } from "../cards-options";
import { CollapsibleSection } from "../collapsible-section";
import { GreetingListCard } from "../greetings/greeting-list-card";
import { useMe } from "../me-context";
import { HUES, INK, KIND_HUE, PRESS, STICKER } from "../palette";
import { PageHeader } from "../ui";

/**
 * Cards & greetings (simple flow R5, 2026-12-20, Anil approved): the one
 * place for everything that is not an event invitation. Make (greeting card,
 * Quick greeting, Video greeting, plus holiday cards with printing on and
 * business cards for admins, never in the Android app), then the "My …"
 * lists that used to sit under the Create menu.
 */
export default function CardsPage() {
  const me = useMe();
  const options = useCardOptions();
  const [greetings, setGreetings] = useState<GreetingSummary[] | null>(null);
  const [videos, setVideos] = useState<PandaVideoSummary[] | null>(null);

  useEffect(() => {
    // Both best-effort: an older API without a route shows that list empty.
    listGreetings()
      .then((g) => setGreetings(g.greetings))
      .catch(() => setGreetings([]));
    listPandaVideos()
      .then((v) => setVideos(v.videos))
      .catch(() => setVideos([]));
  }, []);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Cards & greetings"
        title="Cards & greetings"
        description="Greeting cards, a quick greeting for WhatsApp and video greetings. For an event with RSVPs, use New invite."
      />

      <section aria-label="Make something" className={cn(STICKER, "p-3 sm:p-4")}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {options.map((o) => (
            <li key={o.href} className="min-w-0">
              <CardOptionTile o={o} />
            </li>
          ))}
        </ul>
      </section>

      {greetings ? (
        <GreetingsSection
          greetings={greetings}
          onDeleted={(id) => setGreetings((cur) => (cur ?? []).filter((g) => g.id !== id))}
        />
      ) : null}
      {videos?.length ? <PandaVideosSection videos={videos} /> : null}

      {me?.features?.printCards ? (
        <Link
          href="/dashboard/contacts"
          className={cn("flex min-h-11 items-center gap-3 rounded-2xl bg-white px-4 py-3 text-sm font-bold text-zinc-900", INK.border, INK.shadowSm, PRESS)}
        >
          <BookUser className={cn("size-5", HUES[KIND_HUE.greeting].icon)} aria-hidden />
          <span className="min-w-0 flex-1">
            My contacts
            <span className="block text-xs font-medium text-zinc-600">The address book for mailing printed cards.</span>
          </span>
          <ArrowRight className="size-4 text-zinc-500" aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}

// --- greetings --------------------------------------------------------------

const GREETINGS_SHOWN = 4;

function GreetingsSection({ greetings, onDeleted }: { greetings: GreetingSummary[]; onDeleted: (id: string) => void }) {
  // Most recently edited first: the card you were just working on.
  const recent = [...greetings]
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, GREETINGS_SHOWN);
  return (
    <CollapsibleSection
      icon={Mail}
      hue={KIND_HUE.greeting}
      title="My greeting cards"
      count={greetings.length}
      storageKey="cards.greetings"
      defaultOpen
      action={
        greetings.length > GREETINGS_SHOWN ? (
          <Link
            href="/dashboard/greetings"
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-full bg-white px-4 text-sm font-bold text-rose-700", INK.border, INK.shadowSm, PRESS)}
          >
            See all {greetings.length}
            <ArrowRight className="size-4" />
          </Link>
        ) : null
      }
    >
      {greetings.length === 0 ? (
        <p className={cn(STICKER, "mt-4 border-dashed px-4 py-8 text-center text-sm font-medium text-zinc-700")}>
          No cards yet. A thank-you or a season&apos;s greeting is one tap away.
        </p>
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2">
          {recent.map((g) => (
            <li key={g.id} className="min-w-0">
              <GreetingListCard g={g} onDeleted={() => onDeleted(g.id)} />
            </li>
          ))}
        </ul>
      )}
    </CollapsibleSection>
  );
}

// --- panda videos -----------------------------------------------------------

const VIDEOS_SHOWN = 4;

/** The host's saved panda video exports — rendered only when there are any. */
function PandaVideosSection({ videos }: { videos: PandaVideoSummary[] }) {
  const recent = videos.slice(0, VIDEOS_SHOWN);
  return (
    <CollapsibleSection
      icon={Video}
      hue="amber"
      title="My video greetings"
      count={videos.length}
      storageKey="cards.videos"
      defaultOpen
      action={
        <Link
          href="/dashboard/panda-video"
          className={cn("inline-flex min-h-11 items-center gap-1 rounded-full bg-white px-4 text-sm font-bold text-amber-700", INK.border, INK.shadowSm, PRESS)}
        >
          {videos.length > VIDEOS_SHOWN ? `See all ${videos.length}` : "Make another"}
          <ArrowRight className="size-4" />
        </Link>
      }
    >
      <ul className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
        {recent.map((v) => {
          const sent = !!v.sentRecipients?.length;
          return (
            <li key={v.id} className="min-w-0">
              <div className={cn("overflow-hidden rounded-2xl bg-white", INK.border, INK.shadowSm)}>
                <a href={`/p/${v.id}`} target="_blank" rel="noreferrer" className={cn("block", PRESS)}>
                  <div className="relative">
                    <video src={v.videoUrl} muted playsInline preload="metadata" className="aspect-[9/16] w-full bg-zinc-100 object-cover" />
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                      <Volume2 className="size-3" /> Sound on
                    </span>
                  </div>
                  <div className="px-3 pt-2">
                    <p className="truncate text-sm font-semibold text-zinc-900">
                      {v.cardText || CATEGORY_LABELS[v.category] || v.category}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {new Date(v.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      {sent ? ` · sent to ${v.sentRecipients!.length}` : ""}
                    </p>
                  </div>
                </a>
                {/* Already sent → Resend (pick new recipients); a draft → Edit
                    (change it and re-make). Both reopen it in the maker. */}
                <Link
                  href={`/dashboard/panda-video?video=${v.id}&mode=${sent ? "resend" : "edit"}`}
                  className="mt-2 flex min-h-9 items-center justify-center gap-1.5 border-t border-zinc-100 text-xs font-bold text-amber-700 hover:bg-amber-50"
                >
                  {sent ? <Send className="size-3.5" /> : <Pencil className="size-3.5" />}
                  {sent ? "Resend" : "Edit"}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </CollapsibleSection>
  );
}
