"use client";

import { Loader2, Printer } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { getGreeting, updateGreeting, type SentRecipient } from "@/lib/api/host";
import { Button } from "@/components/ui/button";
import { usePaymentsAllowed } from "@/lib/appPayments";
import { useMe } from "../../../me-context";
import { PageHeader } from "../../../ui";
import { GreetingForm, greetingFormValues, type GreetingFormValues } from "../../greeting-form";

export default function EditGreetingPage() {
  const router = useRouter();
  const { greetingId } = useParams<{ greetingId: string }>();

  const [initial, setInitial] = useState<GreetingFormValues | null>(null);
  const [recipients, setRecipients] = useState<SentRecipient[]>([]);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Holiday cards: only while printing is on for the account, never in the app.
  const me = useMe();
  // Website only, and never in a free-only market (India).
  const paymentsOk = usePaymentsAllowed(me);
  const canPrint = Boolean(me?.features?.printCards) && paymentsOk;

  useEffect(() => {
    getGreeting(greetingId)
      .then((g) => {
        setRecipients(g.sentRecipients ?? []);
        setPhotoUrl(g.photoUrl ?? null);
        setInitial(greetingFormValues(g));
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError("Couldn't load that greeting.");
      });
  }, [greetingId, router]);

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!initial) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="size-5 animate-spin text-slate-400" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        back={{ href: "/dashboard/greetings", label: "Back to greetings" }}
        eyebrow="Greetings"
        title="Edit greeting"
        description="Change the card or its message, then download, share or email it from the preview."
        actions={
          canPrint ? (
            <Link href={`/dashboard/greetings/${greetingId}/print`}>
              <Button variant="outline" className="min-h-11 rounded-full">
                <Printer className="size-4" />
                Mail as printed cards
              </Button>
            </Link>
          ) : undefined
        }
      />

      <GreetingForm
        initial={initial}
        greetingId={greetingId}
        initialRecipients={recipients}
        initialPhotoUrl={photoUrl}
        print={canPrint ? { href: `/dashboard/greetings/${greetingId}/print` } : undefined}
        submitLabel="Save"
        cancelHref="/dashboard/greetings"
        failureMessage="Couldn't save the greeting. Check the fields and try again."
        onSubmit={async (input) => {
          try {
            // Stay on the editor after saving — the form clears its unsaved
            // banner in place. A 401 still bounces to login; any other error is
            // re-thrown so the form shows its failure message.
            await updateGreeting(greetingId, input);
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
              router.replace("/login");
              return;
            }
            throw err;
          }
        }}
      />
    </div>
  );
}
