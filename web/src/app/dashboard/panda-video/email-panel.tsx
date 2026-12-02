"use client";

import { CalendarClock, Loader2, Mail, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  cancelPandaScheduledSend,
  listPandaScheduledSends,
  schedulePandaVideo,
  sendPandaVideo,
  type ScheduledSend,
  type SentRecipient,
} from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PRESS, STICKER } from "../palette";

// Email a saved panda video — the greeting card's send / "Send later" flow,
// minus the card image: the email is a message plus a watch button for the
// video's public /p/<id> page. Scheduled rows go through the same
// scheduled_sends table and interval job as greeting cards.

function parseEmails(raw: string): string[] {
  return Array.from(new Set(raw.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)));
}

function formatSchedule(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const FIELD =
  "w-full rounded-2xl border border-zinc-200 bg-white p-3 text-sm text-zinc-900 shadow-sm focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:outline-none";

export function PandaEmailPanel({
  videoId,
  initialSentRecipients = [],
}: {
  videoId: string;
  initialSentRecipients?: SentRecipient[];
}) {
  const [sentTo, setSentTo] = useState<SentRecipient[]>(initialSentRecipients);
  const [recipients, setRecipients] = useState("");
  const [message, setMessage] = useState("");
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scheduled, setScheduled] = useState<ScheduledSend[]>([]);

  // The parent renders this panel with key={videoId}, so switching videos
  // remounts it with fresh state — no synchronous resets needed here.
  useEffect(() => {
    listPandaScheduledSends(videoId)
      .then((r) => setScheduled(r.scheduled))
      .catch(() => undefined);
  }, [videoId]);

  async function submit() {
    const emails = parseEmails(recipients);
    if (!emails.length) return setError("Add at least one email address.");
    const bad = emails.find((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (bad) return setError(`"${bad}" doesn't look like an email address.`);
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      const body = { recipients: emails.map((email) => ({ email })), message: message.trim() || null };
      if (later) {
        if (!when) {
          setError("Pick a date and time first.");
          return;
        }
        const at = new Date(when);
        if (at.getTime() <= Date.now() + 60_000) {
          setError("Pick a time at least a few minutes from now.");
          return;
        }
        const row = await schedulePandaVideo(videoId, { ...body, scheduledAt: at.toISOString() });
        setScheduled((prev) => [...prev, row].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)));
        setDone(`Scheduled for ${formatSchedule(row.scheduledAt)}.`);
        setRecipients("");
      } else {
        const r = await sendPandaVideo(videoId, body);
        setSentTo(r.sentRecipients);
        if (!r.emailConfigured) setError("Email isn't set up on the server yet — nothing was sent.");
        else if (r.testSuppressed > 0 && r.delivered === 0)
          setDone("Test mode: the email only reaches your own admin address — the rest were held back.");
        else if (r.delivered === 0) setError("Couldn't deliver the email. Please try again.");
        else {
          setDone(`Sent to ${r.delivered} ${r.delivered === 1 ? "person" : "people"}.`);
          setRecipients("");
        }
      }
    } catch {
      setError("Couldn't send right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel(sendId: string) {
    await cancelPandaScheduledSend(videoId, sendId).catch(() => undefined);
    setScheduled((prev) => prev.filter((s) => s.id !== sendId));
  }

  return (
    <section className={cn(STICKER, "mt-4 p-4")}>
      <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
        <Mail className="size-4 text-violet-600" /> Email this video
      </h2>
      <label className="mt-3 block text-xs font-medium text-zinc-700">
        To (comma or newline separated)
        <textarea
          value={recipients}
          onChange={(e) => setRecipients(e.target.value)}
          rows={2}
          placeholder="friend@example.com, family@example.com"
          className={cn(FIELD, "mt-1")}
        />
      </label>
      <label className="mt-2 block text-xs font-medium text-zinc-700">
        Message <span className="font-normal text-zinc-500">(optional — the video link rides along)</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={2}
          maxLength={5000}
          placeholder="We made this for you — sound on!"
          className={cn(FIELD, "mt-1")}
        />
      </label>
      <label className="mt-3 flex items-center gap-2 text-sm text-zinc-800">
        <input
          type="checkbox"
          checked={later}
          onChange={(e) => setLater(e.target.checked)}
          className="size-4 accent-violet-600"
        />
        Send later
      </label>
      {later ? (
        <input
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          aria-label="Send at"
          className={cn(FIELD, "mt-2")}
        />
      ) : null}
      {error ? <p className="mt-2 text-sm font-medium text-red-600">{error}</p> : null}
      {done ? <p className="mt-2 text-sm font-medium text-emerald-700">{done}</p> : null}
      <Button
        type="button"
        onClick={submit}
        disabled={busy}
        variant="outline"
        className={cn("mt-3 w-full min-h-10 rounded-full font-bold", PRESS)}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : later ? <CalendarClock className="size-4" /> : <Mail className="size-4" />}
        {later ? "Schedule email" : "Send email"}
      </Button>

      {sentTo.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold text-zinc-700">Already sent to</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {sentTo.map((r) => (
              <li
                key={r.email}
                title={`Sent ${formatSchedule(r.sentAt)}`}
                className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800"
              >
                {r.name ? `${r.name} <${r.email}>` : r.email}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {scheduled.length ? (
        <ul className="mt-3 space-y-2">
          {scheduled.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-zinc-800">{formatSchedule(s.scheduledAt)}</p>
                <p className="truncate text-zinc-500">{s.recipients.map((r) => r.email).join(", ")}</p>
              </div>
              <button
                type="button"
                onClick={() => cancel(s.id)}
                aria-label="Cancel this scheduled email"
                className="shrink-0 rounded-full p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
