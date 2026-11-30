export type SentRecipient = { email: string; name: string | null; sentAt: string };

/**
 * Appends a batch of recipients to a greeting's send history, deduped by
 * lowercased email with the newest send time kept. Shared by the immediate
 * send route and the scheduled-send job so "who has this card" means the
 * same thing regardless of which path delivered it — a scheduled send that
 * only updated its own row and never touched this list is what left a
 * dispatched card invisible in both the "Scheduled" and "Already sent to"
 * views once it went out.
 */
export function mergeSentRecipients(
  existing: SentRecipient[],
  newRecipients: { email: string; name?: string | null }[],
  sentAt: string = new Date().toISOString(),
): SentRecipient[] {
  const byEmail = new Map(existing.map((r) => [r.email.toLowerCase(), r]));
  for (const r of newRecipients) {
    byEmail.set(r.email.toLowerCase(), { email: r.email, name: r.name ?? null, sentAt });
  }
  return Array.from(byEmail.values());
}
