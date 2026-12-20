"use client";

import { Globe, Loader2 } from "lucide-react";
import { useState } from "react";
import { setMarket, type Market } from "@/lib/api/host";
import { Panel } from "../ui";

const COUNTRIES: { value: Market; label: string }[] = [
  { value: "US", label: "United States" },
  { value: "IN", label: "India" },
];

/**
 * The account's country (API users.market, set from the sign-up country).
 * India is free only: no paid extras are shown. Saving reloads the page so
 * every feature switch from /auth/me is read again.
 */
export function CountryPanel({ market }: { market: Market }) {
  const [value, setValue] = useState<Market>(market);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onChange(next: Market) {
    const prev = value;
    setValue(next);
    setBusy(true);
    setError(null);
    try {
      await setMarket(next);
      window.location.reload();
    } catch {
      setValue(prev);
      setError("Couldn't save your country just now.");
      setBusy(false);
    }
  }

  return (
    <Panel title="Country" icon={Globe}>
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Country"
          className="min-h-11 min-w-0 rounded-md border border-zinc-200 bg-white px-3 text-sm"
          value={value}
          disabled={busy}
          onChange={(e) => void onChange(e.target.value as Market)}
        >
          {COUNTRIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        {busy ? <Loader2 className="size-4 animate-spin text-zinc-400" /> : null}
      </div>
      <p className="mt-2 text-sm text-zinc-600">
        Decides which features you see. In India everything in RsvpVault is free, so paid extras are hidden.
      </p>
      {error ? <p className="mt-2 text-sm font-medium text-red-600">{error}</p> : null}
    </Panel>
  );
}
