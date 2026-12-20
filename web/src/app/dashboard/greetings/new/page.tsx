"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ApiError } from "@/lib/api/browser";
import { createGreeting } from "@/lib/api/host";
import { usePaymentsAllowed } from "@/lib/appPayments";
import { greetingPrintBlock } from "@/lib/printOrder";
import { useMe } from "../../me-context";
import { PageHeader } from "../../ui";
import { GreetingForm } from "../greeting-form";

// useSearchParams needs a Suspense boundary on a prerendered page.
export default function NewGreetingPage() {
  return (
    <Suspense>
      <NewGreeting />
    </Suspense>
  );
}

function NewGreeting() {
  const router = useRouter();
  // Create > Holiday card: same form, then straight to "Mail as printed cards".
  const holiday = useSearchParams()?.get("holiday") === "1";
  // Print & mail is offered on the form from the start (ticked for a holiday
  // card), only while printing is on for the account and never in the app.
  const me = useMe();
  // Website only, and never in a free-only market (India).
  const paymentsOk = usePaymentsAllowed(me);
  const canPrint = Boolean(me?.features?.printCards) && paymentsOk;
  const [printAfter, setPrintAfter] = useState(holiday);

  return (
    <div>
      <PageHeader
        back={{ href: "/dashboard/greetings", label: "Back to greetings" }}
        eyebrow={holiday ? "Holiday cards" : "Greetings"}
        title={holiday ? "New holiday card" : "New greeting"}
        description={
          holiday
            ? "Design the card and save it. Next you pick who gets it in the mail, and we print and post it."
            : "A designed card with a message — no date, place or RSVP. Save it, then send it."
        }
      />

      <GreetingForm
        submitLabel={canPrint && printAfter ? "Save and choose who gets it" : "Save greeting"}
        print={canPrint ? { checked: printAfter, onChange: setPrintAfter } : undefined}
        cancelHref="/dashboard/greetings"
        failureMessage="Couldn't create the greeting. Check the fields and try again."
        onSubmit={async (input) => {
          try {
            // Land on the saved greeting (not the list) so "Send by email",
            // Download and GIF are right there — a greeting must exist before
            // it can be emailed.
            const created = await createGreeting(input);
            // A card on a video background can't be printed: it lands on the
            // edit page, where the print box explains and offers the fix.
            const toPrint = canPrint && printAfter && !greetingPrintBlock(input.themeOverrides);
            router.push(`/dashboard/greetings/${created.id}/${toPrint ? "print" : "edit"}`);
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
