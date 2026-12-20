"use client";

import { Mailbox } from "lucide-react";
import { useState } from "react";
import { updateEvent } from "@/lib/api/host";
import { ExtraPanel } from "../../extra-panel";
import { EXTRA_HUE } from "../../palette";

// "Ask guests for a mailing address" (printed cards, migration 0025). Off by
// default. When on, the RSVP form shows optional address fields with one line
// saying why; answers land on the guest row (Replies tab, host-only).
export function MailingAddressToggle({
  eventId,
  enabled,
  onToggled,
}: {
  eventId: string;
  enabled: boolean;
  onToggled: (on: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(on: boolean) {
    setBusy(true);
    setError(null);
    try {
      await updateEvent(eventId, { askMailingAddress: on });
      onToggled(on);
    } catch {
      setError("Couldn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ExtraPanel
      title="Mailing address (US)"
      icon={Mailbox}
      hue={EXTRA_HUE.mailingAddress}
      description="Ask guests where to mail a printed card."
      status={enabled ? "On" : "Off"}
      on={enabled}
    >
      <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700">
        <input type="checkbox" className="size-4 accent-zinc-900" checked={enabled} disabled={busy} onChange={(e) => toggle(e.target.checked)} />
        Ask guests for a mailing address
      </label>
      <p className="mt-2 text-sm text-zinc-500">
        Optional for guests. They see: &ldquo;The host wants to mail you a printed card.&rdquo; Addresses show only on your Replies tab.
      </p>
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
    </ExtraPanel>
  );
}
