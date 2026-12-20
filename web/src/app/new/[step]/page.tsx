"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { parseEventId, parseStep, stepRedirect } from "@/lib/newFlow";
import { useSignedIn } from "../../try/try-shell";
import { CardStep } from "../card-step";
import { DetailsStep } from "../details-step";
import { FlowShell, readInviteDraft, Spinner } from "../flow";
import { GuestsStep } from "../guests-step";
import { SendStep } from "../send-step";

/**
 * /new/<step>: the four steps (lib/newFlow). One page for every step so the
 * shell, the signed-in check and the "can you be here yet" redirect live in
 * one place. Signed in, the event rides along as ?event=<id>; signed out,
 * there is only the local draft.
 */
export default function NewInviteStepPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <NewInviteStep />
    </Suspense>
  );
}

function NewInviteStep() {
  const router = useRouter();
  const step = parseStep(useParams<{ step: string }>()?.step);
  const eventId = parseEventId(useSearchParams()?.get("event"));
  const signedIn = useSignedIn();
  // signedIn is null on the server and while hydrating, so the draft
  // (localStorage) is only read once the client knows.
  const redirect =
    signedIn === null
      ? null
      : !step
        ? "/new/details"
        : stepRedirect(step, { signedIn, eventId, hasDraft: !signedIn && readInviteDraft() !== null });

  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  if (signedIn === null || !step || redirect) return <Spinner />;

  const id = signedIn ? eventId : null;
  return (
    <FlowShell step={step} signedIn={signedIn}>
      {step === "details" ? (
        <DetailsStep eventId={id} signedIn={signedIn} />
      ) : step === "card" ? (
        <CardStep eventId={id} />
      ) : step === "guests" ? (
        <GuestsStep eventId={id} />
      ) : (
        <SendStep eventId={id} />
      )}
    </FlowShell>
  );
}
