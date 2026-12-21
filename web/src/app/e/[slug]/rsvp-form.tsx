"use client";

import { CalendarOff, CalendarPlus, Check, Hourglass, HelpCircle, Loader2, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ApiError, submitRsvp, type RsvpResult } from "@/lib/api/browser";
import { Turnstile, type TurnstileHandle } from "@/components/Turnstile";
import type { PublicEvent } from "@/lib/api/public";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { cn, formatEventDate, formatEventTime } from "@/lib/utils";
import { Confetti } from "./confetti";
import { HostingCta } from "./hosting-cta";
import { missingRequired, RsvpQuestions } from "./rsvp-questions";
import { ADDRESS_PROBLEM_TEXT, normalizeUsAddress } from "@/lib/mailingAddress";

type Status = "attending" | "declined" | "maybe";

// Raw statuses read badly quoted back at someone ("recorded as declined").
const STATUS_LABELS: Record<string, string> = {
  attending: "Going",
  maybe: "Maybe",
  declined: "Can't make it",
  waitlisted: "On the waitlist",
};

const CHOICES: { value: Status; label: string; icon: typeof Check }[] = [
  { value: "attending", label: "Going", icon: Check },
  { value: "maybe", label: "Maybe", icon: HelpCircle },
  { value: "declined", label: "Can't make it", icon: X },
];

const ERROR_COPY: Record<string, string> = {
  at_capacity: "This event just reached capacity.",
  // Free guest cap (paid upgrades): the host's list is full for open replies.
  guest_list_full:
    "This invitation's guest list is full, so new replies can't be added. Please contact the host directly.",
  rsvp_closed: "RSVPs for this event have closed.",
  // The tab was open across the end of the event and the answer arrived too
  // late. Says what happened rather than "try again", which would be a lie.
  event_ended: "This event has already ended, so your response wasn't recorded.",
  already_invited:
    "That email address already has an invitation. Please use the personal link you were sent.",
  email_already_used: "Another guest is already using that email address.",
  invitation_required: "This event is invitation only — please use the link you were sent.",
  name_required: "Please tell us your name.",
  request_declined: "The host wasn't able to confirm a place for you this time.",
  answer_required: "Please answer the required questions.",
  invalid_answer: "One of your answers isn't one of the options — please pick again.",
  address_incomplete: ADDRESS_PROBLEM_TEXT.address_incomplete,
  invalid_state: ADDRESS_PROBLEM_TEXT.invalid_state,
  invalid_zip: ADDRESS_PROBLEM_TEXT.invalid_zip,
  unsupported_country: ADDRESS_PROBLEM_TEXT.unsupported_country,
};

export function RsvpForm({
  slug,
  token,
  rsvp,
  you,
  calendar,
  timezone,
  giftsAvailable = false,
  extras,
  hostingCta = false,
}: {
  slug: string;
  token?: string;
  rsvp: PublicEvent["rsvp"];
  you: PublicEvent["you"];
  calendar: PublicEvent["calendar"];
  /** The event's own zone, so "ended at" is written on the same clock as the
      rest of the invitation rather than the reader's. */
  timezone: string;
  /** The host takes cash gifts: after answering, point the guest at the gift card. */
  giftsAvailable?: boolean;
  /** Free host features: custom questions, waitlist / approval mode. */
  extras?: PublicEvent["extras"];
  /** Show "Hosting something? Make your own free invite" under the
   *  confirmation (off on host previews; hidden for signed-in hosts). */
  hostingCta?: boolean;
}) {
  const router = useRouter();

  const responded = you && you.rsvpStatus !== "pending";

  const [status, setStatus] = useState<Status | null>(
    // A waitlisted guest asked to go: reopening the form starts from "going".
    responded ? (you.rsvpStatus === "waitlisted" ? "attending" : (you.rsvpStatus as Status)) : null,
  );
  const [name, setName] = useState(you?.name ?? "");
  const [email, setEmail] = useState(you?.email ?? "");
  const [phone, setPhone] = useState("");
  const [plusOnes, setPlusOnes] = useState(you?.plusOnes ?? 0);
  const [plusOneNames, setPlusOneNames] = useState<string[]>(you?.plusOneNames ?? []);
  const [dietaryNotes, setDietaryNotes] = useState(you?.dietaryNotes ?? "");
  const [message, setMessage] = useState(you?.message ?? "");
  // Mailing address (only when the host asks). Never prefilled: a stored
  // address is not sent back to the page. Blank keeps what the host has.
  const [mail, setMail] = useState({ addressLine1: "", addressLine2: "", city: "", region: "", postalCode: "" });
  const questions = extras?.questions ?? [];
  const [answers, setAnswers] = useState<Record<string, string>>(extras?.mine?.answers ?? {});
  // A full event with the waitlist on still takes "going" (as a waitlist
  // request); approval mode turns every "going" into a request.
  const waitlistOpen = rsvp.atCapacity && (extras?.waitlistEnabled ?? false);
  const goingIsRequest = waitlistOpen || (extras?.approvalRequired ?? false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Turnstile only gates the OPEN-public path (no invite token). An invited
  // guest arrives with a token, so they're never challenged.
  const isPublic = !token;
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);
  // Set once a response lands in this session. Distinct from `responded`, which
  // reflects what the server already knew on page load — the confirmation
  // should show for both, but only this one means "you just did that".
  const [confirmed, setConfirmed] = useState<RsvpResult | null>(null);
  // Lets someone who already replied reopen the form deliberately, rather than
  // landing on it and wondering whether their answer was recorded.
  const [editing, setEditing] = useState(false);
  // Timestamp doubling as a replay key for the confetti burst; null means no
  // burst. Set only when an answer *becomes* "attending" — see onSubmit.
  const [celebrate, setCelebrate] = useState<number | null>(null);

  // The event itself is over. Checked before the deadline branch below, so a
  // guest arriving a week late is told the party has happened rather than the
  // less useful "the host closed replies" — and never sees a live form. The API
  // refuses the write regardless; this is what makes the page honest about it.
  if (rsvp.ended) {
    return (
      <div className="ev-surface rounded-2xl p-6 text-center shadow-sm">
        <div
          className="mx-auto mb-3 flex size-9 items-center justify-center rounded-full"
          style={{ backgroundColor: "var(--ev-accent)", color: "var(--ev-accent-text)" }}
        >
          <CalendarOff className="size-4" />
        </div>
        <p className="font-medium">This event has ended</p>
        <p className="ev-muted mt-1 text-sm">
          It finished on {formatEventDate(rsvp.endedAt, timezone)} at{" "}
          {formatEventTime(rsvp.endedAt, timezone)}, so responses are no longer being collected.
        </p>
        {responded ? (
          <p className="ev-muted mt-2 text-sm">
            Your response was recorded as &ldquo;{STATUS_LABELS[you.rsvpStatus] ?? you.rsvpStatus}
            &rdquo;.
          </p>
        ) : null}
      </div>
    );
  }

  if (rsvp.closed) {
    return (
      <div className="ev-surface rounded-2xl p-6 text-center shadow-sm">
        <p className="font-medium">RSVPs are closed</p>
        <p className="ev-muted mt-1 text-sm">
          {responded
            ? `Your response was recorded as "${you.rsvpStatus}".`
            : "The host is no longer collecting responses."}
        </p>
      </div>
    );
  }

  if (!rsvp.canRespond && rsvp.requiresToken) {
    return (
      <div className="ev-surface rounded-2xl p-6 text-center shadow-sm">
        <p className="font-medium">This invitation is personal</p>
        <p className="ev-muted mt-1 text-sm">
          Please open the link sent to you directly to respond.
        </p>
      </div>
    );
  }

  // --- confirmation ---------------------------------------------------------
  const showConfirmation = (confirmed || responded) && !editing;

  if (showConfirmation) {
    const finalStatus = (confirmed?.status ?? you!.rsvpStatus) as Status | "waitlisted";
    const waitlisted = finalStatus === "waitlisted";
    const waitReason = confirmed?.waitlistReason ?? extras?.mine?.waitlistReason ?? null;
    const finalPlusOnes = confirmed?.plusOnes ?? you!.plusOnes;
    const finalNames = confirmed?.plusOneNames ?? you?.plusOneNames ?? [];
    const finalName = confirmed?.name ?? you!.name;
    const going = finalStatus === "attending";
    // Email is optional, so only promise one to a guest who left an address.
    const hearBack = (confirmed ? confirmed.email : you?.email)
      ? "We'll email you when they do."
      : "Check back on this page for their answer.";

    return (
      <div className="ev-surface rounded-2xl p-6 shadow-sm sm:p-8">
        {/* Rendered here rather than in the form, because saying yes swaps the
            form out for this panel — mounted on the form it would unmount on
            the same render that triggered it. The key replays the burst if
            someone switches to yes a second time. */}
        {celebrate ? <Confetti key={celebrate} /> : null}
        <div className="flex items-start gap-3">
          <span
            className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: "var(--ev-accent)", color: "var(--ev-accent-text)" }}
          >
            {going ? <Check className="size-4" /> : waitlisted ? <Hourglass className="size-4" /> : finalStatus === "maybe" ? <HelpCircle className="size-4" /> : <X className="size-4" />}
          </span>
          <div className="min-w-0">
            <h2 className="ev-heading text-xl font-semibold sm:text-2xl">
              {going
                ? "You're going"
                : waitlisted
                  ? waitReason === "approval"
                    ? "Waiting for the host"
                    : "You're on the waitlist"
                  : finalStatus === "maybe"
                    ? "You're a maybe"
                    : "You've declined"}
            </h2>
            <p className="ev-muted mt-1 text-sm">
              {waitlisted
                ? waitReason === "approval"
                  ? `The host confirms each reply. ${hearBack}`
                  : `The event is full right now, so the host will confirm you if a place opens. ${hearBack}`
                : confirmed
                  ? "Thanks — your response has been saved."
                  : "Your response is recorded."}
            </p>
            {giftsAvailable ? (
              <p className="mt-2 text-sm">
                <a href="#gift" className="font-medium underline underline-offset-2">
                  Want to send a gift too?
                </a>
              </p>
            ) : null}
          </div>
        </div>

        <dl className="mt-6 space-y-2 border-t border-black/5 pt-5 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="ev-muted">Name</dt>
            <dd className="text-right font-medium">{finalName}</dd>
          </div>
          {going ? (
            <div className="flex justify-between gap-4">
              <dt className="ev-muted">Party size</dt>
              <dd className="text-right font-medium">
                {1 + finalPlusOnes} {1 + finalPlusOnes === 1 ? "person" : "people"}
              </dd>
            </div>
          ) : null}
          {going && finalNames.length > 0 ? (
            <div className="flex justify-between gap-4">
              <dt className="ev-muted">Bringing</dt>
              <dd className="text-right font-medium">{finalNames.join(", ")}</dd>
            </div>
          ) : null}
          {going && dietaryNotes.trim() ? (
            <div className="flex justify-between gap-4">
              <dt className="ev-muted">Dietary</dt>
              <dd className="text-right font-medium">{dietaryNotes}</dd>
            </div>
          ) : null}
        </dl>

        {/* Only offered to people actually coming — prompting someone who just
            declined to save the date is tone-deaf. */}
        {going ? (
          <div className="mt-6 border-t border-black/5 pt-5">
            <p className="ev-muted mb-3 text-sm">Don&apos;t forget:</p>
            <div className="flex flex-wrap gap-2">
              <a href={calendar.googleUrl} target="_blank" rel="noopener noreferrer">
                <Button type="button" variant="themed" size="sm">
                  <CalendarPlus className="size-4" />
                  Google Calendar
                </Button>
              </a>
              {calendar.outlookUrl ? (
                <a href={calendar.outlookUrl} target="_blank" rel="noopener noreferrer">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-black/15 bg-transparent text-[color:var(--ev-text)] hover:bg-black/5"
                  >
                    <CalendarPlus className="size-4" />
                    Outlook
                  </Button>
                </a>
              ) : null}
              <a href={calendar.icsUrl}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-black/15 bg-transparent text-[color:var(--ev-text)] hover:bg-black/5"
                >
                  <CalendarPlus className="size-4" />
                  {calendar.outlookUrl ? "Apple (.ics)" : "Apple / Outlook"}
                </Button>
              </a>
            </div>
          </div>
        ) : null}

        <div className="mt-6 border-t border-black/5 pt-5">
          <button
            type="button"
            onClick={() => {
              setEditing(true);
              setConfirmed(null);
            }}
            className="inline-flex items-center gap-1.5 text-sm underline underline-offset-4"
            style={{ color: "var(--ev-accent)" }}
          >
            <Pencil className="size-3.5" />
            Change your response
          </button>
          <p className="ev-muted mt-2 text-xs">
            {/* Anyone who came through the shared link now holds a personal one,
                so tell them plainly that this page is how they get back in. */}
            You can come back to this page any time to update it.
          </p>
          {hostingCta ? <HostingCta /> : null}
        </div>
      </div>
    );
  }

  // --- the form -------------------------------------------------------------
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!status) return;
    const missing = missingRequired(questions, answers, status === "attending");
    if (missing) {
      setError(`Please answer: ${missing.label}`);
      return;
    }
    const mailing = rsvp.askMailingAddress ? normalizeUsAddress(mail) : null;
    if (mailing && !mailing.ok) {
      setError(ADDRESS_PROBLEM_TEXT[mailing.error]);
      return;
    }

    // Captured before the request: what the server last had on record, which is
    // this session's confirmation if there was one, otherwise what the page
    // loaded with.
    const previousStatus = confirmed?.status ?? you?.rsvpStatus ?? null;

    setSubmitting(true);
    setError(null);
    try {
      const result = await submitRsvp(slug, {
        token,
        name: name.trim() || undefined,
        email: email.trim() || null,
        ...(isPublic && phone.trim() ? { phone: phone.trim() } : {}),
        status,
        plusOnes: status === "attending" ? plusOnes : 0,
        plusOneNames: status === "attending" ? plusOneNames : undefined,
        dietaryNotes: rsvp.collectDietary ? dietaryNotes.trim() || null : null,
        message: message.trim() || null,
        ...(questions.length ? { answers } : {}),
        ...(mailing?.ok && mailing.address ? mailing.address : {}),
        ...(isPublic && turnstileToken ? { "cf-turnstile-response": turnstileToken } : {}),
      });

      // A public responder gets a token back — their only way to return and
      // amend the answer, so put it in the URL rather than relying on them
      // keeping the tab open.
      if (result.inviteToken && !token) {
        router.replace(`/e/${slug}?t=${result.inviteToken}`);
      }
      // Only when the answer *becomes* yes: a first "going", or a switch to it
      // from maybe/declined. Someone already coming who reopens the form to fix
      // a dietary note has not just accepted an invitation, and confetti every
      // time they save would turn a celebration into a tic.
      // A waitlisted "going" is not a yes yet, so no confetti for it.
      if (result.status === "attending" && previousStatus !== "attending") {
        setCelebrate(Date.now());
      }

      setConfirmed(result);
      setEditing(false);
      router.refresh();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "request_failed";
      setError(ERROR_COPY[code] ?? "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
      // A Turnstile token is single-use. Reset after every submit so a retry or
      // a later edit (the form stays mounted) always has a fresh one.
      turnstileRef.current?.reset();
    }
  }

  return (
    <form onSubmit={onSubmit} className="ev-surface rounded-2xl p-5 shadow-sm sm:p-8">
      <h2 className="ev-heading text-xl font-semibold sm:text-2xl">
        {editing ? "Change your response" : "Will you be there?"}
      </h2>

      <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {CHOICES.map(({ value, label, icon: Icon }) => {
          const selected = status === value;
          const disabled = value === "attending" && rsvp.atCapacity && !waitlistOpen && !selected;
          return (
            <button
              key={value}
              type="button"
              disabled={disabled}
              onClick={() => setStatus(value)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl border-2 px-4 py-3 text-sm font-medium transition",
                "disabled:cursor-not-allowed disabled:opacity-40",
                selected ? "border-[var(--ev-accent)]" : "border-black/10 hover:border-black/25",
              )}
              style={
                selected
                  ? { backgroundColor: "var(--ev-accent)", color: "var(--ev-accent-text)" }
                  : undefined
              }
              aria-pressed={selected}
            >
              <Icon className="size-4" />
              {value === "attending" && waitlistOpen ? "Join the waitlist" : label}
            </button>
          );
        })}
      </div>

      {rsvp.atCapacity && status !== "attending" && !waitlistOpen ? (
        <p className="ev-muted mt-2 text-xs">This event is at capacity.</p>
      ) : null}
      {goingIsRequest ? (
        <p className="ev-muted mt-2 text-xs">
          {waitlistOpen
            ? "This event is full — say you're going to join the waitlist, and the host can confirm you if a place opens."
            : "The host confirms each \u201cgoing\u201d. Add your email to hear by email, or check back here."}
        </p>
      ) : null}

      {status ? (
        <div className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rsvp-name">Your name</Label>
            <Input
              id="rsvp-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
            />
          </div>

          {/* Optional: a guest without an email can still reply. */}
          <div className="space-y-1.5">
            <Label htmlFor="rsvp-email">Email (optional)</Label>
            <Input
              id="rsvp-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
            />
            <p className="ev-muted text-xs">
              Add it to get your confirmation and any updates by email.
            </p>
          </div>

          {/* Only on the open link: the host already knows who they invited. */}
          {isPublic ? (
            <div className="space-y-1.5">
              <Label htmlFor="rsvp-phone">Phone (optional)</Label>
              <Input
                id="rsvp-phone"
                type="tel"
                maxLength={40}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
              />
              <p className="ev-muted text-xs">Only the host sees this, in case they need to reach you.</p>
            </div>
          ) : null}

          {status === "attending" && rsvp.allowPlusOnes && rsvp.maxPlusOnes > 0 ? (
            <div className="space-y-1.5">
              <Label htmlFor="rsvp-plus-ones">
                Bringing anyone? (up to {rsvp.maxPlusOnes})
              </Label>
              <Input
                id="rsvp-plus-ones"
                type="number"
                min={0}
                max={rsvp.maxPlusOnes}
                value={plusOnes}
                onChange={(e) => {
                  const next = Math.max(0, Math.min(rsvp.maxPlusOnes, Number(e.target.value) || 0));
                  setPlusOnes(next);
                  // Keep the name inputs in step with the count, preserving what
                  // has already been typed when the number goes up.
                  setPlusOneNames((prev) =>
                    Array.from({ length: next }, (_, i) => prev[i] ?? ""),
                  );
                }}
              />

              {plusOnes > 0 ? (
                <div className="space-y-2 pt-2">
                  <p className="ev-muted text-xs">
                    Who&apos;s coming with you? Helps the host with place cards — leave blank if
                    you&apos;re not sure yet.
                  </p>
                  {Array.from({ length: plusOnes }, (_, i) => (
                    <Input
                      key={i}
                      value={plusOneNames[i] ?? ""}
                      onChange={(e) =>
                        setPlusOneNames((prev) => {
                          const next = [...prev];
                          next[i] = e.target.value;
                          return next;
                        })
                      }
                      placeholder={`Guest ${i + 2}`}
                      aria-label={`Name of guest ${i + 2}`}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {status === "attending" && rsvp.collectDietary ? (
            <div className="space-y-1.5">
              <Label htmlFor="rsvp-dietary">Dietary requirements</Label>
              <Input
                id="rsvp-dietary"
                value={dietaryNotes}
                onChange={(e) => setDietaryNotes(e.target.value)}
                placeholder="Vegetarian, nut allergy, …"
              />
              <p className="ev-muted text-xs">For everyone in your party.</p>
            </div>
          ) : null}

          {status !== "declined" ? (
            <RsvpQuestions questions={questions} answers={answers} onChange={setAnswers} attending={status === "attending"} />
          ) : null}

          {rsvp.askMailingAddress ? (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Mailing address (optional)</legend>
              <p className="ev-muted text-xs">The host wants to mail you a printed card. US addresses only.</p>
              <Input
                aria-label="Street address"
                placeholder="Street address"
                autoComplete="address-line1"
                maxLength={200}
                value={mail.addressLine1}
                onChange={(e) => setMail((m) => ({ ...m, addressLine1: e.target.value }))}
              />
              <Input
                aria-label="Apt, suite (optional)"
                placeholder="Apt, suite (optional)"
                autoComplete="address-line2"
                maxLength={200}
                value={mail.addressLine2}
                onChange={(e) => setMail((m) => ({ ...m, addressLine2: e.target.value }))}
              />
              <div className="grid grid-cols-[1fr_4.5rem_6.5rem] gap-2">
                <Input
                  aria-label="City"
                  placeholder="City"
                  autoComplete="address-level2"
                  maxLength={100}
                  className="min-w-0"
                  value={mail.city}
                  onChange={(e) => setMail((m) => ({ ...m, city: e.target.value }))}
                />
                <Input
                  aria-label="State"
                  placeholder="State"
                  autoComplete="address-level1"
                  maxLength={2}
                  className="min-w-0"
                  value={mail.region}
                  onChange={(e) => setMail((m) => ({ ...m, region: e.target.value.toUpperCase() }))}
                />
                <Input
                  aria-label="ZIP"
                  placeholder="ZIP"
                  autoComplete="postal-code"
                  inputMode="numeric"
                  maxLength={10}
                  className="min-w-0"
                  value={mail.postalCode}
                  onChange={(e) => setMail((m) => ({ ...m, postalCode: e.target.value }))}
                />
              </div>
            </fieldset>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="rsvp-message">A note for the host (optional)</Label>
            <Textarea
              id="rsvp-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
            />
          </div>
        </div>
      ) : null}

      {/* Bot protection on the open-public RSVP only; an invited guest (token
          in the URL) is never challenged. Renders nothing without a sitekey. */}
      {isPublic && status ? (
        <div className="mt-4">
          <Turnstile ref={turnstileRef} action="rsvp" onToken={setTurnstileToken} />
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      ) : null}

      <div className="mt-6 flex gap-2">
        <Button type="submit" variant="themed" size="lg" className="flex-1" disabled={!status || submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
          {editing ? "Update response" : "Send response"}
        </Button>
        {editing ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => setEditing(false)}
            className="border-black/15 bg-transparent text-[color:var(--ev-text)] hover:bg-black/5"
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
