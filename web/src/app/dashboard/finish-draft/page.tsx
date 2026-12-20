"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import {
  addGuests,
  createEvent,
  createGreeting,
  putEventImage,
  updateEvent,
  uploadCoverImage,
  uploadGreetingPhoto,
  type ThemeOverrides,
} from "@/lib/api/host";
import { parseGuestLines, resumeStep } from "@/lib/newFlow";
import {
  clearDraft,
  clearPendingTry,
  isTryKind,
  loadDraftOwnCard,
  loadDraftPhoto,
  parseGreetingDraft,
  parseInviteDraft,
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
    // Quick greeting saves nothing; its screen restores the draft itself.
    return "/dashboard/quick";
  }
  if (kind === "invite") return replayInvite();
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

/**
 * createEvent, then updateEvent with the card design, then the photo, then
 * the host's own uploaded card when they went on from "Upload my own"
 * (uploaded through the normal own-card path; the designer renders the
 * composite with the real link), then the pasted guest list (sendInvites off; a draft emails nobody anyway). The
 * card image itself is rendered by the designer (design?finish=1), because it
 * prints the invitation's own link and QR code, which only exist now; the
 * designer then hands back to the /new step the visitor signed up from.
 */
async function replayInvite(): Promise<string> {
  const draft = parseInviteDraft(readDraftRaw("invite"));
  if (!draft || !draft.event.title.trim()) return "/new/details";

  // A draft is only ever a draft: never published, no cash gifts, no paid
  // extras. Those are chosen on the event page after sign-up.
  const created = await createEvent(draft.event);
  const photo = draft.hasPhoto ? await loadDraftPhoto("invite") : null;
  const ownCard = draft.ownCard?.use ? await loadDraftOwnCard() : null;
  // Cleared as soon as the event exists: a retry must never make a second one.
  clearDraft("invite");
  if (draft.design) {
    try {
      await updateEvent(created.id, {
        themeOverrides: draft.design.themeOverrides,
        description: draft.design.description,
      });
    } catch {
      // The event is saved; the designer still opens on its template.
    }
  }
  if (photo) {
    try {
      await uploadCoverImage(created.id, new File([photo], "photo", { type: photo.type }));
    } catch {
      // The host can add the photo again in the designer.
    }
  }
  if (ownCard && draft.ownCard) {
    const { width, height, layout, corner, showDate, showTime, showPlace } = draft.ownCard;
    try {
      const key = await putEventImage(created.id, "own-card", ownCard, ownCard.type || "image/jpeg");
      const themeOverrides: ThemeOverrides = {
        ...(draft.design?.themeOverrides ?? draft.event.themeOverrides ?? {}),
        ownCard: { key, width, height, layout, corner, showDate, showTime, showPlace },
      };
      await updateEvent(created.id, { themeOverrides });
    } catch {
      // The event keeps its designed card; the host can upload theirs again.
    }
  }
  const guests = parseGuestLines(draft.guests ?? "").slice(0, 500);
  if (guests.length > 0) {
    try {
      await addGuests(created.id, guests, { sendInvites: false });
    } catch {
      // The event is saved; the host can paste the list again on the Guests step.
    }
  }
  return `/dashboard/events/${created.id}/design?finish=1&then=${resumeStep(draft.step)}`;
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
          <Link href={kind === "invite" ? "/new/details" : "/dashboard/greetings/new"}>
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
