"use client";

import { Loader2, Mail } from "lucide-react";
import { useState } from "react";
import { updateGuest, type GuestRow } from "@/lib/api/host";
import { ApiError } from "@/lib/api/browser";
import { ADDRESS_PROBLEM_TEXT, formatAddress, normalizeUsAddress, type AddressProblem } from "@/lib/mailingAddress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Collapsible "Mailing address (for printed cards)" on a guest row. Host-only
 * data: it is never shown on the invitation. Save sends all six fields, so
 * emptying them all clears the address.
 */
export function GuestAddress({ eventId, guest, onSaved }: { eventId: string; guest: GuestRow; onSaved: (g: GuestRow) => void }) {
  const [line1, setLine1] = useState(guest.addressLine1 ?? "");
  const [line2, setLine2] = useState(guest.addressLine2 ?? "");
  const [city, setCity] = useState(guest.city ?? "");
  const [region, setRegion] = useState(guest.region ?? "");
  const [zip, setZip] = useState(guest.postalCode ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const saved = formatAddress(guest);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const fields = { addressLine1: line1, addressLine2: line2, city, region, postalCode: zip };
    const r = normalizeUsAddress(fields);
    if (!r.ok) return setMsg(ADDRESS_PROBLEM_TEXT[r.error]);
    setBusy(true);
    try {
      const a = r.address;
      const updated = await updateGuest(eventId, guest.id, {
        addressLine1: a?.addressLine1 ?? null,
        addressLine2: a?.addressLine2 ?? null,
        city: a?.city ?? null,
        region: a?.region ?? null,
        postalCode: a?.postalCode ?? null,
        country: a ? "US" : null,
      });
      onSaved(updated);
      setMsg(a ? "Saved." : "Address removed.");
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setMsg(code in ADDRESS_PROBLEM_TEXT ? ADDRESS_PROBLEM_TEXT[code as AddressProblem] : "Couldn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-1 text-xs">
      <summary className="flex min-h-11 cursor-pointer items-center gap-1 text-zinc-600 lg:min-h-0">
        <Mail className="size-3" aria-hidden />
        {saved ? <span className="truncate">{saved}</span> : "Mailing address (for printed cards)"}
      </summary>
      <form onSubmit={save} className="mt-2 grid max-w-sm gap-2">
        <p className="text-zinc-500">Only you and your co-hosts see this. US addresses only.</p>
        <Input aria-label="Street address" placeholder="Street address" value={line1} onChange={(e) => setLine1(e.target.value)} maxLength={200} autoComplete="off" />
        <Input aria-label="Apt, suite (optional)" placeholder="Apt, suite (optional)" value={line2} onChange={(e) => setLine2(e.target.value)} maxLength={200} autoComplete="off" />
        <div className="grid grid-cols-[1fr_4rem_6rem] gap-2">
          <Input aria-label="City" placeholder="City" value={city} onChange={(e) => setCity(e.target.value)} maxLength={100} className="min-w-0" autoComplete="off" />
          <Input aria-label="State" placeholder="ST" value={region} onChange={(e) => setRegion(e.target.value.toUpperCase())} maxLength={2} className="min-w-0" autoComplete="off" />
          <Input aria-label="ZIP" placeholder="ZIP" value={zip} onChange={(e) => setZip(e.target.value)} maxLength={10} inputMode="numeric" className="min-w-0" autoComplete="off" />
        </div>
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" variant="outline" className="rounded-full" disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Save address
          </Button>
          {msg ? <span className="text-zinc-600">{msg}</span> : null}
        </div>
      </form>
    </details>
  );
}
