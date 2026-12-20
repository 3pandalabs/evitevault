"use client";

import { useSyncExternalStore } from "react";
import { getTokens } from "@/lib/api/host";

// The guest's own invite, one quiet line under their RSVP confirmation.
// Tagged so sign-ups it brings show up as their own source on the admin
// Marketing card (lib/attribution.ts keeps the first touch).
export const GUEST_CTA_HREF = "/new/details?utm_source=rsvp_guest&utm_medium=referral&utm_campaign=guest_cta";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/**
 * "Hosting something? Make your own free invite". Never for the host or a
 * co-host: anyone signed in to RsvpVault in this browser already has an
 * account (hosts and co-hosts always do), so the line is hidden for them.
 * Renders nothing on the server and until the client has checked, so a host
 * never sees it flash. The page also leaves it out of host previews.
 */
export function HostingCta() {
  const signedOut = useSyncExternalStore<boolean | null>(
    subscribe,
    () => getTokens().access === null,
    () => null,
  );
  if (!signedOut) return null;
  return (
    <p className="ev-muted mt-4 text-xs">
      Hosting something?{" "}
      <a href={GUEST_CTA_HREF} className="font-medium underline underline-offset-2" style={{ color: "var(--ev-accent)" }}>
        Make your own free invite
      </a>
    </p>
  );
}
