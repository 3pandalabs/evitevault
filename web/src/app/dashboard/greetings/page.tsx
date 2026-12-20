"use client";

import { BookUser, Mail, Plus, Printer, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { getPrintSeason, listGreetings, type GreetingSummary, type HolidaySeason } from "@/lib/api/host";
import { usePaymentsAllowed } from "@/lib/appPayments";
import { seasonBannerText } from "@/lib/printOrder";
import { useMe } from "../me-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader, PageSpinner } from "../ui";
import { GreetingListCard } from "./greeting-list-card";
import { HUES, INK, KIND_HUE, PRESS } from "../palette";
import { cn } from "@/lib/utils";

/** All greeting cards. The dashboard home shows the latest few next to the invitations. */
export default function GreetingsPage() {
  const router = useRouter();
  const [greetings, setGreetings] = useState<GreetingSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // Holiday cards: shown only while printing is on for the account (PRINT_US),
  // and never inside the Android app (no purchases there).
  const me = useMe();
  // Website only, and never in a free-only market (India).
  const paymentsOk = usePaymentsAllowed(me);
  const printCards = Boolean(me?.features?.printCards) && paymentsOk;
  const [season, setSeason] = useState<HolidaySeason | null>(null);
  useEffect(() => {
    if (!printCards) return;
    let live = true;
    getPrintSeason()
      .then((r) => {
        if (live) setSeason(r?.season ?? null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [printCards]);

  useEffect(() => {
    listGreetings()
      .then((g) => setGreetings(g.greetings))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError("Couldn't load your greetings.");
      });
  }, [router]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!greetings) return [];
    return q
      ? greetings.filter(
          (g) =>
            g.title.toLowerCase().includes(q) ||
            (g.message ?? "").toLowerCase().includes(q) ||
            (g.occasion ?? "").toLowerCase().includes(q),
        )
      : greetings;
  }, [greetings, query]);

  const newButton = (
    <Link href="/dashboard/greetings/new">
      <Button className={cn("min-h-11 rounded-full font-bold", INK.border, INK.shadowSm, PRESS, HUES[KIND_HUE.greeting].solid)}>
        <Plus className="size-4" />
        New greeting card
      </Button>
    </Link>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Cards & greetings"
        title="Greeting cards"
        description="A designed card with a message: a thank-you, a season's greeting, a hello. No date, place or RSVP. Save it, then email it."
        actions={newButton}
      />

      {printCards ? (
        <section aria-label="Holiday cards" className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-950">
          <p className="flex items-center gap-2 font-semibold">
            <Printer className="size-4" aria-hidden />
            Holiday cards
          </p>
          {season ? <p className="mt-1 font-medium">{seasonBannerText(season)}</p> : null}
          <p className="mt-1">
            Mail any card below as a printed postcard to the people in your address book: choose &ldquo;Mail as printed cards&rdquo; on it.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href="/dashboard/contacts">
              <Button variant="outline" className="min-h-11 rounded-full bg-white">
                <BookUser className="size-4" />
                My contacts
              </Button>
            </Link>
            <Link href="/dashboard/greetings/new?holiday=1">
              <Button variant="outline" className="min-h-11 rounded-full bg-white">
                <Plus className="size-4" />
                Make a holiday card
              </Button>
            </Link>
          </div>
        </section>
      ) : null}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {!greetings && !error ? <PageSpinner /> : null}

      {greetings && greetings.length === 0 ? (
        <EmptyState icon={Mail} hue={KIND_HUE.greeting} title="No cards yet" body="Design your first one: a thank-you, a season’s greeting or a hello." action={newButton} />
      ) : null}

      {greetings && greetings.length > 0 ? (
        <>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-700" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search greetings"
              aria-label="Search greetings"
              className="rounded-full border border-zinc-200 bg-white pl-9"
            />
          </div>
          {filtered.length === 0 ? (
            <p className="mt-6 text-sm font-medium text-zinc-800">No greetings match &ldquo;{query}&rdquo;.</p>
          ) : (
            <ul className="mt-5 grid gap-5 md:grid-cols-2">
              {filtered.map((g) => (
                <li key={g.id} className="min-w-0">
                  <GreetingListCard
                    g={g}
                    onDeleted={() => setGreetings((cur) => (cur ?? []).filter((x) => x.id !== g.id))}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
