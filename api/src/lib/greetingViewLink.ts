import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { eventTemplates } from "../db/schema.js";
import { env } from "../env.js";

/**
 * The greeting's public page URL (routes/publicGreetings.ts) — only when the
 * card actually shows a moving backdrop, since that page's whole reason to
 * exist is showing what a flattened email attachment can never carry. That is:
 * the host explicitly picked a background clip (themeOverrides.animatedBg), or
 * the template is curated "animated" and the host didn't switch animation off
 * (animatedBg: null). Null otherwise, so the email doesn't link to a page with
 * nothing extra on it for a plain, unanimated card.
 */
export async function greetingViewUrl(
  greetingId: string,
  templateId: string | null,
  themeOverrides?: unknown,
): Promise<string | null> {
  const choice = (themeOverrides as { animatedBg?: { slug?: string } | null } | null)?.animatedBg;
  if (choice === null) return null;
  if (choice?.slug) return `${env.WEB_ORIGIN}/g/${greetingId}`;
  if (!templateId) return null;
  const [t] = await db
    .select({ animated: eventTemplates.animated })
    .from(eventTemplates)
    .where(eq(eventTemplates.id, templateId))
    .limit(1);
  if (!t?.animated) return null;
  return `${env.WEB_ORIGIN}/g/${greetingId}`;
}
