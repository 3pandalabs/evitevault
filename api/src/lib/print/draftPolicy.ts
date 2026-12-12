// Print "Save for later": the pure rules (tested in drafts.test.ts); storage in drafts.ts.

export const PRINT_DRAFT_MAX_BYTES = 32 * 1024;

export type DraftTarget = { kind: "event"; eventId: string } | { kind: "greeting"; greetingId: string };

export function draftTargetKey(t: DraftTarget): string {
  return t.kind === "event" ? `event:${t.eventId}` : `greeting:${t.greetingId}`;
}

/** A plain object, not too big; anything else is refused. */
export function draftProblem(data: unknown): "bad_draft" | "draft_too_large" | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "bad_draft";
  return Buffer.byteLength(JSON.stringify(data), "utf8") > PRINT_DRAFT_MAX_BYTES ? "draft_too_large" : null;
}
