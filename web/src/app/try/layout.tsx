import type { Metadata } from "next";
import { geistSans } from "@/lib/fonts";
import { StudioBackdrop } from "../dashboard/studio";

// "Try before you sign up": the card editors, open to anyone. The preview is
// watermarked and nothing exports until the visitor creates an account (see
// try-shell.tsx and lib/tryDraft.ts). Same party-studio look as /dashboard.
export const metadata: Metadata = {
  title: "Make a free card or invitation, no sign-up | RsvpVault",
  description:
    "Design an invitation with RSVPs, a greeting card, holiday card or quick WhatsApp card right now, no account needed. Sign up free when you're ready to send it.",
};

export default function TryLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`relative isolate flex min-h-screen flex-col text-zinc-900 ${geistSans.className}`}>
      <StudioBackdrop />
      {children}
    </div>
  );
}
