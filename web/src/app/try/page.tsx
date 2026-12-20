"use client";

import { CalendarDays, Gift, Mail, Send } from "lucide-react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { HUES, KIND_HUE, PRESS, STICKER, type Hue } from "../dashboard/palette";
import { GreetingArt } from "../dashboard/studio";
import { PageHeader } from "../dashboard/ui";
import { SignedOutOnly, TryHeader } from "./try-shell";

// What a signed-out visitor can make right now. Each opens the real editor
// with a watermarked preview; sign-up unlocks download and send.
const OPTIONS: { href: string; title: string; body: string; icon: LucideIcon; hue: Hue }[] = [
  {
    href: "/new/details",
    title: "Invitation with RSVPs",
    body: "A party, dinner or wedding: date, place, a designed card and an RSVP link for guests.",
    icon: CalendarDays,
    hue: KIND_HUE.invitation,
  },
  {
    href: "/try/greeting",
    title: "Greeting card",
    body: "Birthday, thank you, congratulations: pick a design, add your words and a photo.",
    icon: Mail,
    hue: KIND_HUE.greeting,
  },
  {
    href: "/try/greeting?holiday=1",
    title: "Holiday card",
    body: "A festive card for the season, with your family photo if you like.",
    icon: Gift,
    hue: "rose",
  },
  {
    href: "/try/quick",
    title: "Quick greeting",
    body: "Tap an occasion and a ready-made card appears. Made for WhatsApp.",
    icon: Send,
    hue: "emerald",
  },
];

export default function TryPage() {
  return (
    <SignedOutOnly signedInHref="/dashboard" ssr>
      <TryHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-10">
        <PageHeader
          eyebrow="Try it free"
          title="What would you like to make?"
          description="No account needed to design. When you're happy with it, sign up free to download, share or send it."
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {OPTIONS.map((o) => (
            <Link key={o.href} href={o.href} className={cn(STICKER, PRESS, "block min-w-0 p-5")}>
              <span className={cn("inline-flex size-10 items-center justify-center rounded-full", HUES[o.hue].tile)}>
                <o.icon className="size-5" aria-hidden />
              </span>
              <h2 className="mt-3 text-lg font-bold text-zinc-900">{o.title}</h2>
              <p className="mt-1 text-sm text-zinc-700">{o.body}</p>
            </Link>
          ))}
        </div>
        <GreetingArt className="mx-auto mt-10 h-24 w-auto opacity-80" />
        <p className="mt-6 text-center text-sm text-zinc-700">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-violet-700 underline-offset-2 hover:underline">
            Log in
          </Link>
        </p>
      </main>
    </SignedOutOnly>
  );
}
