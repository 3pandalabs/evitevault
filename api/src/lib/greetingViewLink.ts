import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { eventTemplates } from "../db/schema.js";
import { env } from "../env.js";

/**
 * The greeting's public page URL (routes/publicGreetings.ts) — only when the
 * card actually shows a moving backdrop, since that page's whole reason to
 * exist is showing what a flattened email attachment can never carry. That
 * now means exactly one thing: the host explicitly picked a background clip
 * (themeOverrides.animatedBg). Designs themselves are static — the old
 * "curated animated" template flag no longer implies a video. Null
 * otherwise, so the email doesn't link to a page with nothing extra on it.
 */
export async function greetingViewUrl(
  greetingId: string,
  templateId: string | null,
  themeOverrides?: unknown,
): Promise<string | null> {
  const choice = (themeOverrides as { animatedBg?: { slug?: string } | null } | null)?.animatedBg;
  if (choice?.slug) return `${env.WEB_ORIGIN}/g/${greetingId}`;
  return null;
}
