"use client";

import { Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { listPublicTemplates, type GreetingInput } from "@/lib/api/host";
import {
  deleteDraftPhoto,
  loadDraftPhoto,
  parseGreetingDraft,
  readDraftRaw,
  saveDraftPhoto,
  writeDraft,
  type TryKind,
} from "@/lib/tryDraft";
import { GreetingForm, greetingFormValues } from "../../dashboard/greetings/greeting-form";
import { PageHeader } from "../../dashboard/ui";
import { SavedDraftNotice, SignedOutOnly, TryHeader, useSignUpGate } from "../try-shell";

// useSearchParams needs a Suspense boundary on a prerendered page.
export default function TryGreetingPage() {
  return (
    <Suspense>
      <TryGreeting />
    </Suspense>
  );
}

function TryGreeting() {
  const holiday = useSearchParams()?.get("holiday") === "1";
  const kind: TryKind = holiday ? "holiday" : "greeting";
  return (
    <SignedOutOnly signedInHref={holiday ? "/dashboard/greetings/new?holiday=1" : "/dashboard/greetings/new"}>
      <TryHeader kind={kind} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-10">
        <PageHeader
          back={{ href: "/try", label: "All free designs" }}
          eyebrow="Try it free"
          title={holiday ? "Make a holiday card" : "Make a greeting card"}
          description="Design it here, no account needed. Sign up free to download, share or email it: your design comes with you."
        />
        <SavedDraftNotice key={`notice-${kind}`} kind={kind} className="mb-4" />
        <GreetingEditor key={kind} kind={kind} />
      </main>
    </SignedOutOnly>
  );
}

/** Mounted only on the client (SignedOutOnly), so the draft is read while
 *  rendering. The photo lives in IndexedDB and arrives asynchronously, so
 *  the form waits for it: GreetingForm reads initialPhotoUrl once. */
function GreetingEditor({ kind }: { kind: TryKind }) {
  const [draft] = useState(() => parseGreetingDraft(readDraftRaw(kind)));
  const [photoUrl, setPhotoUrl] = useState<string | null | undefined>(draft?.hasPhoto ? undefined : null);
  const gate = useSignUpGate(kind);

  // The latest request body and photo flag, written together as the draft.
  const lastInput = useRef<GreetingInput | null>(draft?.input ?? null);
  const hasPhoto = useRef(Boolean(draft?.hasPhoto));
  // The form reports its body on mount and when designs load; only keep a
  // draft once the visitor has done something (or one was restored), so an
  // untouched visit leaves nothing to "continue" next time.
  const touched = useRef(Boolean(draft));
  const save = useCallback(() => {
    if (lastInput.current && touched.current) {
      writeDraft(kind, { v: 1, input: lastInput.current, hasPhoto: hasPhoto.current, savedAt: Date.now() });
    }
  }, [kind]);

  useEffect(() => {
    if (!draft?.hasPhoto) return;
    let alive = true;
    loadDraftPhoto(kind).then((blob) => {
      if (!alive) return;
      if (!blob) hasPhoto.current = false;
      setPhotoUrl(blob ? URL.createObjectURL(blob) : null);
    });
    return () => {
      alive = false;
    };
  }, [draft, kind]);

  const onDraftChange = useCallback(
    (input: GreetingInput) => {
      lastInput.current = input;
      save();
    },
    [save],
  );

  const onPhotoFile = useCallback(
    (file: File | null) => {
      if (!file) {
        hasPhoto.current = false;
        save();
        void deleteDraftPhoto(kind);
        return;
      }
      void saveDraftPhoto(kind, file).then((ok) => {
        hasPhoto.current = ok;
        save();
      });
    },
    [kind, save],
  );

  if (photoUrl === undefined) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="size-5 animate-spin text-slate-400" />
      </div>
    );
  }

  const touch = () => {
    touched.current = true;
  };
  return (
    <div onClickCapture={touch} onChangeCapture={touch} onKeyDownCapture={touch}>
      <GreetingForm
        initial={draft ? greetingFormValues(draft.input) : undefined}
        initialPhotoUrl={photoUrl}
        submitLabel="Save: sign up free"
        cancelHref="/try"
        failureMessage="Couldn't keep your design. Try again."
        loadTemplates={listPublicTemplates}
        onSignUpGate={gate.show}
        onDraftChange={onDraftChange}
        onPhotoFile={onPhotoFile}
        onSubmit={async (input) => {
          lastInput.current = input;
          save();
          gate.show();
        }}
      />
      {gate.modal}
    </div>
  );
}
