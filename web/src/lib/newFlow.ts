// The guided "New invite" flow (infra/plans/simple-flow.md): four steps,
// Details -> Card -> Guests -> Send, one "Next: ..." button per screen.
//
// Routes are /new/<step>. A signed-in host's event rides along as
// ?event=<id> once the Details step has created it; a signed-out visitor has
// no event, only the local draft (lib/tryDraft "invite"), until they sign up
// at Send. Everything here is pure and tested (newFlow.test.ts).

export const FLOW_STEPS = ["details", "card", "guests", "send"] as const;
export type FlowStep = (typeof FLOW_STEPS)[number];

export const STEP_LABELS: Record<FlowStep, string> = {
  details: "Details",
  card: "Card",
  guests: "Guests",
  send: "Send",
};

/** The primary button on each step (Send has its own share buttons). */
export const NEXT_LABELS: Record<Exclude<FlowStep, "send">, string> = {
  details: "Next: pick a card",
  card: "Next: add guests",
  guests: "Next: send",
};

const EVENT_ID = /^[0-9a-f-]{36}$/i;

export function parseStep(v: unknown): FlowStep | null {
  return typeof v === "string" && (FLOW_STEPS as readonly string[]).includes(v) ? (v as FlowStep) : null;
}

/** A usable event id from the query string, or null. Only ever a UUID, so it
 *  is safe to put back into a path. */
export function parseEventId(v: unknown): string | null {
  return typeof v === "string" && EVENT_ID.test(v) ? v : null;
}

/** 1-based, for "Step 2 of 4". */
export function stepNumber(step: FlowStep): number {
  return FLOW_STEPS.indexOf(step) + 1;
}

export function nextStep(step: FlowStep): FlowStep | null {
  return FLOW_STEPS[FLOW_STEPS.indexOf(step) + 1] ?? null;
}

export function prevStep(step: FlowStep): FlowStep | null {
  const i = FLOW_STEPS.indexOf(step);
  return i > 0 ? FLOW_STEPS[i - 1] : null;
}

export function stepHref(step: FlowStep, eventId?: string | null): string {
  const id = parseEventId(eventId);
  return id ? `/new/${step}?event=${id}` : `/new/${step}`;
}

/**
 * Where to send someone who opened a step they can't be on yet, or null to
 * stay. Every step after Details needs something to work on: the host's event
 * (signed in) or a draft with the details filled in (signed out).
 */
export function stepRedirect(
  step: FlowStep,
  state: { signedIn: boolean; eventId: string | null; hasDraft: boolean },
): string | null {
  if (step === "details") return null;
  if (state.signedIn) return state.eventId ? null : stepHref("details");
  return state.hasDraft ? null : stepHref("details");
}

/**
 * A pasted guest list: one guest per line, the name first, then optionally an
 * email and/or a phone number, separated by commas. Blank lines and lines
 * without a name are dropped. Anything with an @ is the email; anything with
 * at least 7 digits is the phone.
 */
export function parseGuestLines(text: string): { name: string; email: string | null; phone: string | null }[] {
  return text
    .split("\n")
    .map((line) => line.split(",").map((s) => s.trim()))
    .filter((parts) => parts[0])
    .map(([name, ...rest]) => {
      let email: string | null = null;
      let phone: string | null = null;
      for (const part of rest) {
        if (!email && part.includes("@")) email = part;
        else if (!phone && (part.match(/\d/g)?.length ?? 0) >= 7) phone = part;
      }
      return { name: name.slice(0, 200), email, phone };
    });
}

/**
 * The step a signed-out visitor returns to after signing up: the one they
 * were on, but never before Card (the draft already has its details).
 * "design" is what the earlier /try/invite editor stored for the card.
 */
export function resumeStep(draftStep: string | null | undefined): Exclude<FlowStep, "details"> {
  if (draftStep === "guests" || draftStep === "send") return draftStep;
  return "card";
}

/** Valid `then` targets for the designer's ?finish=1 hand-back. */
export function parseFinishThen(v: unknown): Exclude<FlowStep, "details"> | null {
  return v === "card" || v === "guests" || v === "send" ? v : null;
}
