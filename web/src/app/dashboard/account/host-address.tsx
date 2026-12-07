"use client";

import { Loader2, Mailbox } from "lucide-react";
import { useEffect, useState } from "react";
import { getHostAddress, saveHostAddress } from "@/lib/api/host";
import { ApiError } from "@/lib/api/browser";
import { ADDRESS_PROBLEM_TEXT, normalizeUsAddress } from "@/lib/mailingAddress";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Panel } from "../ui";

const EMPTY = { name: "", addressLine1: "", addressLine2: "", city: "", region: "", postalCode: "" };

/** The host's own mailing address (printed cards shipped to you). All empty = removed. */
export function HostAddressPanel() {
  const [form, setForm] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getHostAddress()
      .then(({ address: a }) => {
        if (!alive) return;
        if (a)
          setForm({
            name: a.name,
            addressLine1: a.addressLine1 ?? "",
            addressLine2: a.addressLine2 ?? "",
            city: a.city ?? "",
            region: a.region ?? "",
            postalCode: a.postalCode ?? "",
          });
        setLoaded(true);
      })
      .catch(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: k === "region" ? e.target.value.toUpperCase() : e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const r = normalizeUsAddress(form);
    if (!r.ok) return setMsg(ADDRESS_PROBLEM_TEXT[r.error]);
    if (r.address && !form.name.trim()) return setMsg(ADDRESS_PROBLEM_TEXT.name_required);
    setBusy(true);
    try {
      const a = r.address;
      await saveHostAddress({
        name: a ? form.name.trim() : "",
        addressLine1: a?.addressLine1 ?? null,
        addressLine2: a?.addressLine2 ?? null,
        city: a?.city ?? null,
        region: a?.region ?? null,
        postalCode: a?.postalCode ?? null,
        country: a ? "US" : null,
      });
      if (a) setForm({ name: form.name.trim(), ...a, addressLine2: a.addressLine2 ?? "" });
      else setForm(EMPTY);
      setMsg(a ? "Saved." : "Address removed.");
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setMsg(code in ADDRESS_PROBLEM_TEXT ? ADDRESS_PROBLEM_TEXT[code as keyof typeof ADDRESS_PROBLEM_TEXT] : "Couldn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Your mailing address" icon={Mailbox} description="Where printed cards are shipped when you order them for yourself. US only. Guests never see it.">
      {!loaded ? (
        <Loader2 className="size-4 animate-spin text-zinc-400" />
      ) : (
        <form onSubmit={save} className="grid max-w-md gap-3 text-sm">
          <div className="space-y-1">
            <Label htmlFor="ha-name">Name</Label>
            <Input id="ha-name" value={form.name} onChange={set("name")} maxLength={200} autoComplete="name" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ha-line1">Street address</Label>
            <Input id="ha-line1" value={form.addressLine1} onChange={set("addressLine1")} maxLength={200} autoComplete="address-line1" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ha-line2">Apt, suite (optional)</Label>
            <Input id="ha-line2" value={form.addressLine2} onChange={set("addressLine2")} maxLength={200} autoComplete="address-line2" />
          </div>
          <div className="grid grid-cols-[1fr_4.5rem_6.5rem] gap-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="ha-city">City</Label>
              <Input id="ha-city" value={form.city} onChange={set("city")} maxLength={100} autoComplete="address-level2" />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="ha-state">State</Label>
              <Input id="ha-state" value={form.region} onChange={set("region")} maxLength={2} autoComplete="address-level1" />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="ha-zip">ZIP</Label>
              <Input id="ha-zip" value={form.postalCode} onChange={set("postalCode")} maxLength={10} inputMode="numeric" autoComplete="postal-code" />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" className="rounded-full" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Save address
            </Button>
            {msg ? <span className="text-zinc-600">{msg}</span> : null}
          </div>
        </form>
      )}
    </Panel>
  );
}
