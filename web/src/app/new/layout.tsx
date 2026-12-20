import type { Metadata } from "next";
import { geistSans } from "@/lib/fonts";
import { StudioBackdrop } from "../dashboard/studio";

// The guided "New invite" flow (infra/plans/simple-flow.md). Open to anyone:
// signed out it runs on a local draft with a watermarked preview and asks for
// an account at Send; signed in it works on the host's draft event. Same
// party-studio look as /dashboard.
export const metadata: Metadata = {
  title: "Create a free invitation with RSVPs | RsvpVault",
  description:
    "Four quick steps: the details, a card, your guests, then send it on WhatsApp, text or email. No account needed until you send.",
};

export default function NewInviteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`relative isolate flex min-h-screen flex-col text-zinc-900 ${geistSans.className}`}>
      <StudioBackdrop />
      {children}
    </div>
  );
}
