"use client";

import { FileUp, Loader2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { addGuests, type GuestRow } from "@/lib/api/host";
import { ApiError } from "@/lib/api/browser";
import { buildImport, type ImportPreview } from "@/lib/guestImport";
import { Button } from "@/components/ui/button";
import { ExtraPanel } from "../../extra-panel";
import { EXTRA_HUE } from "../../palette";

const REASONS: Record<ImportPreview["skipped"][number]["reason"], string> = {
  no_name: "no name",
  duplicate: "repeated in the file",
  already_invited: "already on your list",
  bad_email: "email doesn't look right",
};

// Import guests from a CSV (any spreadsheet, or Google Contacts' "Export >
// Google CSV"). The file is read in the browser and never uploaded; the host
// sees a preview, then the chosen rows go through the normal add-guests path
// (which dedupes again) — so, exactly like typing them in, guests with an
// address are invited (the hourly job finishes what the daily limit can't).
export function GuestImport({
  eventId,
  existing,
  onImported,
  onGuestCap,
  sendInvites = true,
}: {
  eventId: string;
  existing: GuestRow[];
  /** False on the new-invite Guests step: save the list, contact nobody
   *  (only the Send step sends). The event page keeps inviting on import. */
  sendInvites?: boolean;
  onImported: (msg: string) => void;
  /** The API refused new guests over the free cap (402 guest_cap, paid upgrades). */
  onGuestCap?: () => void;
}) {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setError(null);
    if (f.size > 2_000_000) return setError("That file is too big — export just the contacts you want (under 2 MB).");
    const text = await f.text();
    const p = buildImport(text, existing.map((g) => g.email).filter((e): e is string => Boolean(e)));
    setFileName(f.name);
    setPreview(p);
    setSelected(new Set(p.rows.map((_, i) => i))); // all checked by default
    if (p.rows.length === 0) setError("No guests found in that file. It needs a Name (or First/Last name) column, and optionally Email and Phone.");
  }

  async function confirm() {
    const chosen = preview ? preview.rows.filter((_, i) => selected.has(i)) : [];
    if (!chosen.length) return;
    setBusy(true);
    try {
      let added = 0;
      let emailed = 0;
      for (let i = 0; i < chosen.length; i += 500) {
        const r = await addGuests(eventId, chosen.slice(i, i + 500), { sendInvites });
        added += r.added;
        emailed += r.emailed;
      }
      onImported(
        sendInvites
          ? `Imported ${added} guest${added === 1 ? "" : "s"}, ${emailed} emailed so far.`
          : `Imported ${added} guest${added === 1 ? "" : "s"}. Nobody has been contacted.`,
      );
      setPreview(null);
      setSelected(new Set());
      if (input.current) input.current.value = "";
    } catch (err) {
      if (err instanceof ApiError && err.code === "guest_cap") {
        setError("That would take this event past the free guest list. See the upgrade offer under Invite guests.");
        onGuestCap?.();
        return;
      }
      setError("Couldn't import. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const total = preview?.rows.length ?? 0;
  const selectedCount = selected.size;
  const allSelected = total > 0 && selectedCount === total;
  const toggle = (i: number) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(preview?.rows.map((_, i) => i)));

  return (
    <ExtraPanel title="Import from a file" icon={FileUp} hue={EXTRA_HUE.import} description="A CSV from a spreadsheet or Google Contacts.">
      <p className="mb-4 text-sm text-zinc-500">Google Contacts: Export → Google CSV. Columns: name (or first/last), email, phone. Optional: address, city, state, zip.</p>
      <input ref={input} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <Button variant="outline" size="sm" className="rounded-full" onClick={() => input.current?.click()}>
        <Upload className="size-4" /> Choose a CSV file
      </Button>
      <p className="mt-2 text-xs text-zinc-500">The file stays on your device; only the guests you confirm are added.</p>
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}

      {preview && preview.rows.length ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-zinc-700">
            <strong>{preview.rows.length}</strong> guest{preview.rows.length === 1 ? "" : "s"} from {fileName}
            {preview.skipped.length ? `, ${preview.skipped.length} skipped` : ""}. Untick anyone you don&apos;t want to add.
          </p>
          <div className="max-h-64 overflow-auto rounded-xl border border-zinc-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-zinc-50 text-left text-xs text-zinc-500 uppercase">
                <tr>
                  <th scope="col" className="w-10 px-3 py-2">
                    <label className="flex min-h-11 cursor-pointer items-center justify-center">
                      <input
                        ref={(el) => {
                          if (el) el.indeterminate = selectedCount > 0 && !allSelected;
                        }}
                        type="checkbox"
                        className="size-4 accent-emerald-600"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label={allSelected ? "Clear all" : "Select all"}
                      />
                    </label>
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">Name</th>
                  <th scope="col" className="px-3 py-2 font-medium">Email</th>
                  <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">Phone</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 200).map((r, i) => (
                  <tr key={i} className="border-t border-zinc-100">
                    <td className="px-3 py-1.5">
                      <label className="flex min-h-11 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          className="size-4 accent-emerald-600"
                          checked={selected.has(i)}
                          onChange={() => toggle(i)}
                          aria-label={`Add ${r.name}`}
                        />
                      </label>
                    </td>
                    <td className="max-w-[9rem] truncate px-3 py-1.5">{r.name}</td>
                    <td className="max-w-[10rem] truncate px-3 py-1.5 text-zinc-600">{r.email ?? "—"}</td>
                    <td className="hidden px-3 py-1.5 text-zinc-600 sm:table-cell">{r.phone ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.rows.length > 200 ? <p className="text-xs text-zinc-500">Showing the first 200.</p> : null}
          {preview.skipped.length ? (
            <details className="text-xs text-zinc-500">
              <summary className="cursor-pointer">Why {preview.skipped.length} were skipped</summary>
              <ul className="mt-1 space-y-0.5">
                {preview.skipped.slice(0, 50).map((s) => (
                  <li key={s.line}>
                    Line {s.line}: {REASONS[s.reason]}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {preview.hasAddressColumns ? (
            <p className="text-xs text-zinc-500">
              {preview.rows.filter((r) => r.addressLine1).length} with a mailing address.
              {preview.badAddress?.length
                ? ` Address left out on line${preview.badAddress.length === 1 ? "" : "s"} ${preview.badAddress.slice(0, 10).join(", ")}${preview.badAddress.length > 10 ? "…" : ""} (incomplete or not US); the guest is still added.`
                : ""}
            </p>
          ) : null}
          <p className="text-xs text-zinc-500">
            Guests with an email are sent their invitation, like adding them by hand. Past today&apos;s email limit, the rest go out automatically over the next days.
          </p>
          <div className="flex gap-2">
            <Button size="sm" className="rounded-full" disabled={busy || selectedCount === 0} onClick={confirm}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Add {selectedCount} guest{selectedCount === 1 ? "" : "s"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setPreview(null); setSelected(new Set()); }}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </ExtraPanel>
  );
}
