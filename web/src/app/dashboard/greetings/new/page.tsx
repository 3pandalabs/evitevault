"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ApiError } from "@/lib/api/browser";
import { createGreeting } from "@/lib/api/host";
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
        submitLabel={holiday ? "Save and choose who gets it" : "Save greeting"}
        cancelHref="/dashboard/greetings"
        failureMessage="Couldn't create the greeting. Check the fields and try again."
        onSubmit={async (input) => {
          try {
            // Land on the saved greeting (not the list) so "Send by email",
            // Download and GIF are right there — a greeting must exist before
            // it can be emailed.
            const created = await createGreeting(input);
            router.push(`/dashboard/greetings/${created.id}/${holiday ? "print" : "edit"}`);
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
