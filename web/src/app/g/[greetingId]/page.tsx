import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchPublicGreeting } from "@/lib/api/public";
import { cn } from "@/lib/utils";
import { GreetingView } from "./greeting-view";

// The one public page a greeting has — linked from the "See it animated"
// button in the greeting email (api/src/lib/emails/greeting.ts), because the
// emailed attachment is a flattened image and can never carry the moving
// backdrop the host designed the card on. The greeting's own id is the whole
// credential, the same security shape as an event's slug (CLAUDE.md).

type PageProps = {
  params: Promise<{ greetingId: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { greetingId } = await params;
  const greeting = await fetchPublicGreeting(greetingId);
  if (!greeting) return { title: "Greeting not found" };

  return {
    title: greeting.title,
    description: greeting.hostDisplayName ? `From ${greeting.hostDisplayName}` : undefined,
    // A greeting is unlisted by design: the id is the only credential, so it
    // must never end up in a search index — same rule as /e/[slug].
    robots: { index: false, follow: false },
  };
}

export default async function GreetingPage({ params }: PageProps) {
  const { greetingId } = await params;
  const greeting = await fetchPublicGreeting(greetingId);
  if (!greeting) notFound();

  const animated = Boolean(greeting.animatedBackgroundUrl);

  return (
    <main
      className={cn(
        "relative flex min-h-screen flex-col items-center justify-center px-4 py-10",
        // With a clip playing behind the whole page, main must stay transparent:
        // its own opaque background would paint over the fixed -z-10 video (a
        // negative-z fixed element sits below positioned content like this main),
        // which is exactly why the backdrop was invisible behind the card and
        // only peeked through at the footer. Opaque only in the no-video case.
        animated ? "" : "bg-slate-100",
      )}
    >
      {/* The looping backdrop behind the whole page, when the card's template
          is curated "animated" — same fixed, muted treatment as /e/[slug].
          The card's canvas skips its own background over it (render.ts
          transparentBg), so the video reads as the card's background. */}
      {greeting.animatedBackgroundUrl ? (
        <div className="fixed inset-0 -z-10 overflow-hidden" aria-hidden>
          <video
            src={greeting.animatedBackgroundUrl}
            autoPlay
            muted
            loop
            playsInline
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-black/15" />
        </div>
      ) : null}

      <GreetingView
        title={greeting.title}
        message={greeting.message}
        hostDisplayName={greeting.hostDisplayName}
        templateTheme={greeting.template?.theme ?? null}
        themeOverrides={greeting.themeOverrides}
        photoUrl={greeting.photoUrl}
        animated={animated}
      />

      <p
        className={
          animated
            ? "mt-8 text-center text-xs text-white/80 [text-shadow:0_1px_4px_rgba(0,0,0,0.4)]"
            : "mt-8 text-center text-xs text-slate-500"
        }
      >
        Sent with{" "}
        <Link href="/" className="font-semibold underline underline-offset-2">
          RsvpVault
        </Link>{" "}
        — make your own greeting in minutes.
      </p>
    </main>
  );
}
