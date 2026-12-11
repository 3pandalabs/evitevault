import type { Metadata } from "next";
import Link from "next/link";
import { AppSourceMarker } from "@/components/AppSourceMarker";
import { FollowUs } from "@/components/FollowUs";
import { PandaHelper } from "@/components/PandaHelper";
import { VisitTracker } from "@/components/VisitTracker";
import "./globals.css";
import { SITE_URL } from "@/lib/site";

const HOME_TITLE = "RsvpVault — Digital invitations and RSVP tracking | by 3PandaLabs";

// Cloudflare Web Analytics beacon token (public). Empty = analytics disabled.
const CF_BEACON_TOKEN = process.env.NEXT_PUBLIC_CF_BEACON_TOKEN;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: HOME_TITLE,
    // Page titles render as "<page> — RsvpVault" (org rule: em dash on every
    // non-home page). The invitation page sets its own title the same way, so
    // a shared link leads with the event name.
    template: "%s — RsvpVault",
  },
  description:
    "Design a digital invitation, share one link, and track every RSVP — going, maybe, plus-ones and dietary notes. Afterwards, send your whole guest list a shared photo album. No app or account for guests.",
  applicationName: "RsvpVault",
  other: {
    // FlexOffers publisher site-ownership verification (affiliate program)
    "fo-verify": "564bf6d8-c1e4-48a4-a975-a08a54336486",
  },
  openGraph: {
    type: "website",
    siteName: "RsvpVault by 3PandaLabs",
    locale: "en",
    url: "/",
    title: HOME_TITLE,
    description:
      "Design a digital invitation, share one link, track every RSVP, and send the photos afterwards. No app or account for guests.",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "RsvpVault — Digital invitations and RSVP tracking" }],
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description:
      "Design a digital invitation, share one link, track every RSVP, and send the photos afterwards.",
    images: ["/og.png"],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-slate-50 text-slate-900 antialiased">
        <AppSourceMarker />
        <VisitTracker />
        <div className="flex-1">{children}</div>
        {/* On every page — landing, invitations and the dashboard — since this
            footer is the root layout's. Keeps the app's light background; it is
            the page's foot, not a separate dark bar. */}
        <footer className="border-t border-slate-200 px-6 py-8 text-slate-500">
          <div className="mx-auto w-full max-w-5xl text-sm">
            <div className="flex flex-wrap items-center justify-between gap-y-3">
              <nav aria-label="Legal" className="flex flex-wrap gap-5">
                <Link href="/privacy" className="hover:text-slate-900">
                  Privacy
                </Link>
                <Link href="/terms" className="hover:text-slate-900">
                  Terms
                </Link>
                <Link href="/affiliate-disclosure" className="hover:text-slate-900">
                  Affiliate disclosure
                </Link>
                <Link href="/#faq" className="hover:text-slate-900">
                  FAQ
                </Link>
                <Link href="/contact" className="hover:text-slate-900">
                  Contact us
                </Link>
              </nav>
              <FollowUs />
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-y-1 text-xs text-slate-400">
              <span>&copy; 3PandaLabs LLC, USA.</span>
              <span>All rights reserved.</span>
            </div>
            <p className="mt-1 text-xs text-slate-400">Built by pandas. Loved by people.</p>
          </div>
        </footer>
        <PandaHelper />
        {/* Cloudflare Web Analytics (privacy-friendly RUM: page views + Core Web
            Vitals, no cookies). Inert until NEXT_PUBLIC_CF_BEACON_TOKEN is set —
            create the site at dash.cloudflare.com → Web Analytics and paste its
            token. The beacon token is public, like the Turnstile sitekey. */}
        {CF_BEACON_TOKEN ? (
          <script
            defer
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon={JSON.stringify({ token: CF_BEACON_TOKEN })}
          />
        ) : null}
      </body>
    </html>
  );
}
