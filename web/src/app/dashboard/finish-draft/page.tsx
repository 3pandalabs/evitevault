"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { createGreeting, uploadGreetingPhoto } from "@/lib/api/host";
import {
  clearDraft,
  clearPendingTry,
  isTryKind,
  loadDraftPhoto,
  parseGreetingDraft,
  readDraftRaw,
  type TryKind,
} from "@/lib/tryDraft";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { STICKER } from "../palette";

// After sign-up or login from a /try editor (/login sends new sessions here
// while `ev_pending_try` is set): replay the local draft through the normal
// signed-in API, then open it. The dashboard layout has already checked the
// token, so every call below is an ordinary host request.

/** Saves the draft and answers where to go next. */
async function replayDraft(kind: TryKind): Promise<string> {
  clearPendingTry();
  if (kind === "quick") {
    // Quick share saves nothing; its screen restores the draft itself.
    return "/dashboard/quick";
  }
  const fallback = kind === "holiday" ? "/dashboard/greetings/new?holiday=1" : "/dashboard/greetings/new";
  const draft = parseGreetingDraft(readDraftRaw(kind));
  if (!draft || !draft.input.title.trim()) return fallback;

  const created = await createGreeting(draft.input);
  // Clear the text draft at once: a retry must never make a second greeting.
  const photo = draft.hasPhoto ? await loadDraftPhoto(kind) : null;
  clearDraft(kind);
  if (photo) {
    try {
      await uploadGreetingPhoto(created.id, new File([photo], "photo", { type: photo.type }));
    } catch {
      // The card is saved; the host can add the photo again on the edit page.
    }
  }
  return `/dashboard/greetings/${created.id}/edit`;
}

// One replay per page load, even when React runs the effect twice in dev.
let inFlight: { kind: TryKind; promise: Promise<string> } | null = null;

export default function FinishDraftPage() {
  return (
    <Suspense>
      <FinishDraft />
    </Suspense>
  );
}

function FinishDraft() {
  const router = useRouter();
  const kind = useSearchParams()?.get("kind") ?? null;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isTryKind(kind)) {
      router.replace("/dashboard");
      return;
    }
    if (!inFlight || inFlight.kind !== kind) inFlight = { kind, promise: replayDraft(kind) };
    let alive = true;
    const mine = inFlight;
    mine.promise
      .then((path) => {
        if (alive) router.replace(path);
      })
      .catch(() => {
        if (alive) setFailed(true);
      })
      .finally(() => {
        if (inFlight === mine) inFlight = null;
      });
    return () => {
      alive = false;
    };
  }, [kind, router, attempt]);

  if (failed) {
    return (
      <div className={cn(STICKER, "mx-auto max-w-md p-6 text-center")}>
        <h1 className="text-lg font-bold text-zinc-900">We couldn&apos;t save your design</h1>
        <p className="mt-2 text-sm text-zinc-700">
          You&apos;re signed in, and your design is still kept in this browser. Try again, or start a new card.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            className="min-h-11 rounded-full"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </Button>
          <Link href="/dashboard/greetings/new">
            <Button type="button" variant="outline" className="min-h-11 rounded-full">
              Start a new card
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 py-16 text-sm text-zinc-700">
      <Loader2 className="size-6 animate-spin text-violet-500" />
      Saving your design to your account…
    </div>
  );
}
