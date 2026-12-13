import { and, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { printDrafts } from "../../db/schema.js";
import { draftTargetKey, type DraftTarget } from "./draftPolicy.js";

// Print "Save for later" (PRINTING.md): the host's unfinished choices on a
// print page, kept per host and page so they can come back on any device.
// The data is the web's own shape (web/src/lib/printDraft.ts validates it on
// read); here it is only an object under a size cap.

export { draftProblem, draftTargetKey, PRINT_DRAFT_MAX_BYTES, type DraftTarget } from "./draftPolicy.js";

export async function loadDraft(hostId: string, t: DraftTarget): Promise<unknown | null> {
  const [row] = await db
    .select({ data: printDrafts.data })
    .from(printDrafts)
    .where(and(eq(printDrafts.hostId, hostId), eq(printDrafts.target, draftTargetKey(t))))
    .limit(1);
  return row?.data ?? null;
}

export async function saveDraft(hostId: string, t: DraftTarget, data: object): Promise<void> {
  const now = new Date();
  await db
    .insert(printDrafts)
    .values({
      hostId,
      target: draftTargetKey(t),
      eventId: t.kind === "event" ? t.eventId : null,
      greetingId: t.kind === "greeting" ? t.greetingId : null,
      data,
      updatedAt: now,
    })
    .onConflictDoUpdate({ target: [printDrafts.hostId, printDrafts.target], set: { data, updatedAt: now } });
}

export async function deleteDraft(hostId: string, t: DraftTarget): Promise<void> {
  await db.delete(printDrafts).where(and(eq(printDrafts.hostId, hostId), eq(printDrafts.target, draftTargetKey(t))));
}
