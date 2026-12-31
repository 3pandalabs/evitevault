import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchPublicGreeting } from "@/lib/api/public";
import { GreetingView } from "./greeting-view";
import { GreetingEnvelope } from "./greeting-envelope";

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

  const description = greeting.hostDisplayName
    ? `From ${greeting.hostDisplayName}: tap to open your greeting 💌`
    : "Tap to open your greeting 💌";
  // The host's uploaded photo is the only flattened image a greeting has (the
  // card itself is drawn client-side, so there's nothing to hand a crawler);
  // fall back to the site card. photoUrl is an absolute R2 URL; "/og.png"
  // becomes absolute via the root layout's metadataBase. Same presigned-URL
  // bet as /e/[slug]: Facebook fetches it within seconds of the first share.
  // Served through our own route (og/route.ts): chat apps skip the long
  // presigned R2 URL. Relative paths become absolute via metadataBase.
  const image = greeting.photoUrl ? `/g/${greetingId}/og` : "/og.png";

  return {
    title: greeting.title,
    description,
    // So a greeting shared on Facebook/WhatsApp unfurls with a title, line and
    // image instead of a bare link — the whole point of making it shareable.
    openGraph: {
      type: "website",
      siteName: "RsvpVault",
      url: `/g/${greetingId}`,
      title: greeting.title,
      description,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: greeting.title,
      description,
      images: [image],
    },
    // A greeting is unlisted by design: the id is the only credential, so it
    // must never end up in a search index — same rule as /e/[slug].
    robots: { index: false, follow: false },
  };
}

export default async function GreetingPage({ params }: PageProps) {
  const { greetingId } = await params;
  const greeting = await fetchPublicGreeting(greetingId);
  if (!greeting) notFound();

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 py-10">
      {/* The backdrop clip is NOT a full-page video: it's rendered inside the
          card, clipped to its shape, exactly like the dashboard preview
          (GreetingView → AnimatedBackdrop). The page itself stays a neutral
          sheet the card sits on. */}
      <GreetingEnvelope greetingId={greetingId} title={greeting.title} from={greeting.hostDisplayName ?? null} />
      <GreetingView
        title={greeting.title}
        message={greeting.message}
        hostDisplayName={greeting.hostDisplayName}
        templateTheme={greeting.template?.theme ?? null}
        themeOverrides={greeting.themeOverrides}
        photoUrl={greeting.photoUrl}
        animatedBackgroundUrl={greeting.animatedBackgroundUrl}
      />

      <p className="mt-8 text-center text-xs text-slate-500">
        Sent with{" "}
        <Link href="/" className="font-semibold underline underline-offset-2">
          RsvpVault
        </Link>{" "}
        — make your own greeting in minutes.
      </p>
    </main>
  );
}
