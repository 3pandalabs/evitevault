"use client";

import { Mail, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { listGreetings, type GreetingSummary } from "@/lib/api/host";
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
        eyebrow="Greetings"
        title="Greeting cards"
        description="A designed card with a message: a thank-you, a season's greeting, a hello. No date, place or RSVP. Save it, then email it."
        actions={newButton}
      />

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
              className="rounded-full border-2 border-zinc-900 bg-white pl-9"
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
