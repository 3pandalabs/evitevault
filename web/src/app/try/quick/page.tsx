"use client";

import { QuickShare } from "../../dashboard/quick/quick-share";
import { SavedDraftNotice, SignedOutOnly, TryHeader, useSignUpGate } from "../try-shell";

// Quick greeting (route /try/quick), signed out: the same screen as /dashboard/quick with a
// watermarked card; Share, Download and "Make the video" open the sign-up
// modal, and the choices come back on /dashboard/quick after sign-up.
export default function TryQuickPage() {
  return (
    <SignedOutOnly signedInHref="/dashboard/quick">
      <TryHeader kind="quick" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-10">
        <TryQuick />
      </main>
    </SignedOutOnly>
  );
}

function TryQuick() {
  const gate = useSignUpGate("quick");
  return (
    <>
      <SavedDraftNotice kind="quick" className="mb-4" />
      <QuickShare onSignUpGate={gate.show} />
      {gate.modal}
    </>
  );
}
