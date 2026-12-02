import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { eventTemplates } from "../db/schema.js";
import { env } from "../env.js";

/**
 * The greeting's public page URL (routes/publicGreetings.ts) — only when its
 * template is curated "animated", since that page's whole reason to exist is
 * showing the moving backdrop a flattened email attachment can never carry.
 * Null otherwise, so the email doesn't link to a page with nothing extra on it
 * for a plain, unanimated card.
 */
export async function greetingViewUrl(
  greetingId: string,
  templateId: string | null,
): Promise<string | null> {
  if (!templateId) return null;
  const [t] = await db
    .select({ animated: eventTemplates.animated })
    .from(eventTemplates)
    .where(eq(eventTemplates.id, templateId))
    .limit(1);
  if (!t?.animated) return null;
  return `${env.WEB_ORIGIN}/g/${greetingId}`;
}
