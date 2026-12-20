"use client";

import { ArrowLeft, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { WordmarkName } from "@/components/Wordmark";
import { ApiError } from "@/lib/api/browser";
import { getEvent, type EventSummary, type ThemeOverrides } from "@/lib/api/host";
import type { AnimatedBgChoice } from "@/lib/animatedBg";
import { FLOW_STEPS, STEP_LABELS, stepNumber, type FlowStep } from "@/lib/newFlow";
import { parseInviteDraft, readDraftRaw, writeDraft, type InviteDraft } from "@/lib/tryDraft";
import { cn } from "@/lib/utils";
import { HEADER_BG, HUES } from "../dashboard/palette";
import { TryHeader } from "../try/try-shell";

// The shell every /new step shares: a header, the progress bar with
// "Step N of 4", the step's heading, then the step itself. Each step owns its
// one primary "Next: ..." button (and Back), so a step can decide what Next
// has to save first.

const HEADINGS: Record<FlowStep, { title: string; blurb: string }> = {
  details: { title: "What's the occasion?", blurb: "The basics. Everything else can wait." },
  card: { title: "Pick your card", blurb: "The picture your guests get, with your RSVP link." },
  guests: { title: "Who's invited?", blurb: "Optional. Nobody is contacted until you send." },
  send: { title: "Your invite is ready", blurb: "Send it on WhatsApp, text or email." },
};

export function FlowShell({
  step,
  signedIn,
  children,
}: {
  step: FlowStep;
  signedIn: boolean;
  children: React.ReactNode;
}) {
  const n = stepNumber(step);
  return (
    <>
      {signedIn ? <SignedInHeader /> : <TryHeader kind="invite" />}
      <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-5 sm:py-8">
        <div className="mx-auto max-w-2xl">
          <div className="flex gap-1.5" aria-hidden>
            {FLOW_STEPS.map((s, i) => (
              <span
                key={s}
                className={cn("h-1.5 flex-1 rounded-full", i < n ? HUES.violet.dot : "bg-zinc-200")}
              />
            ))}
          </div>
          <p className="mt-2 text-sm font-medium text-zinc-700">
            Step {n} of {FLOW_STEPS.length} · {STEP_LABELS[step]}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl">{HEADINGS[step].title}</h1>
          <p className="mt-1 text-sm text-zinc-700">{HEADINGS[step].blurb}</p>
        </div>
        <div className="mt-5">{children}</div>
      </main>
    </>
  );
}

function SignedInHeader() {
  return (
    <header className={cn("sticky top-0 z-30", HEADER_BG)}>
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
        <Link href="/dashboard" className="inline-flex min-h-11 items-center text-lg font-semibold">
          <WordmarkName />
        </Link>
        <Link
          href="/dashboard"
          className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
        >
          <X className="size-4" aria-hidden />
          Exit
        </Link>
      </div>
    </header>
  );
}

/** Back to the previous step: a plain link, 44px tall. */
export function BackButton({ href, label = "Back" }: { href: string; label?: string }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold text-zinc-700 hover:bg-white/70 hover:text-zinc-900"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {label}
    </Link>
  );
}

/** The step's one primary button style (violet, full width on phones). */
export const NEXT_BUTTON = cn("min-h-11 w-full rounded-full px-6 font-bold sm:w-auto", HUES.violet.solid);

// --- the signed-out draft --------------------------------------------------

export function readInviteDraft(): InviteDraft | null {
  return parseInviteDraft(readDraftRaw("invite"));
}

/**
 * Merge into the stored draft and write it back. Needs an event (Details has
 * been filled in) unless the patch carries one.
 */
export function saveInviteDraft(patch: Partial<Omit<InviteDraft, "v" | "savedAt">>): InviteDraft | null {
  const current = readInviteDraft();
  const event = patch.event ?? current?.event;
  if (!event) return null;
  const next: InviteDraft = {
    v: 1,
    event,
    design: patch.design !== undefined ? patch.design : (current?.design ?? null),
    step: patch.step ?? current?.step ?? "details",
    hasPhoto: patch.hasPhoto ?? current?.hasPhoto ?? false,
    ...((patch.guests ?? current?.guests) ? { guests: patch.guests ?? current?.guests } : {}),
    savedAt: Date.now(),
  };
  writeDraft("invite", next);
  return next;
}

/** themeOverrides with the background clip set (object/null) or reset to the
 *  design's own (undefined = the key removed). */
export function withAnimatedBg(o: ThemeOverrides | null | undefined, next: AnimatedBgChoice | undefined): ThemeOverrides {
  const rest: ThemeOverrides = { ...(o ?? {}) };
  delete rest.animatedBg;
  return next === undefined ? rest : { ...rest, animatedBg: next };
}

export function Spinner() {
  return (
    <div className="flex flex-1 justify-center py-24">
      <Loader2 className="size-6 animate-spin text-violet-500" aria-label="Loading" />
    </div>
  );
}

export type FlowEvent = EventSummary & Record<string, unknown>;

/** The signed-in host's event for this step (null while loading). A 401 goes
 *  to /login; anything else is `failed`. */
export function useHostEvent(eventId: string | null) {
  const router = useRouter();
  const [event, setEvent] = useState<FlowEvent | null>(null);
  const [failed, setFailed] = useState(false);
  const onError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) router.replace("/login");
      else setFailed(true);
    },
    [router],
  );
  useEffect(() => {
    if (!eventId) return;
    let alive = true;
    getEvent(eventId)
      .then((e) => {
        if (alive) setEvent(e);
      })
      .catch((err) => {
        if (alive) onError(err);
      });
    return () => {
      alive = false;
    };
  }, [eventId, onError]);
  /** Re-read after a change (awaitable). */
  const reload = useCallback(async () => {
    if (!eventId) return;
    await getEvent(eventId).then(setEvent, onError);
  }, [eventId, onError]);
  return { event, failed, reload };
}

export function LoadFailed() {
  return (
    <p className="mx-auto max-w-2xl rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      This invitation couldn&apos;t be loaded. Refresh to try again, or{" "}
      <Link href="/dashboard" className="font-semibold underline">
        go to your events
      </Link>
      .
    </p>
  );
}
