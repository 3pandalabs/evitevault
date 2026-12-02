import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/index.js";
import { eventTemplates, greetings } from "../db/schema.js";
import { animatedBgKey, animatedBgSeed, pickAnimatedBgVariant, presignDownload } from "../plugins/r2.js";

// ---------------------------------------------------------------------------
// The one public page a greeting has: a link the host can send instead of (or
// alongside) the emailed static image, so a recipient can see the card the
// way the host actually designed it — including the moving backdrop, which a
// flattened PNG/GIF attachment can never carry. No RSVP, no guest list, no
// reply: a greeting has none of those, same as the dashboard preview.
//
// The credential is the greeting's own id. That's deliberately the same
// security shape as an event's slug (CLAUDE.md: "a random UUID string") — a
// greeting has no separate slug column because its id already has the same
// entropy, so reusing it costs nothing and adds no second identifier to keep
// in step.
// ---------------------------------------------------------------------------

const paramsSchema = z.object({ greetingId: z.string().uuid() });

export async function publicGreetingRoutes(app: FastifyInstance) {
  app.get(
    "/public/greetings/:greetingId",
    { schema: { params: paramsSchema } },
    async (req, reply) => {
      const { greetingId } = req.params as z.infer<typeof paramsSchema>;

      const [row] = await db
        .select({
          greeting: greetings,
          templateTheme: eventTemplates.theme,
          templateCategory: eventTemplates.category,
          templateAnimated: eventTemplates.animated,
        })
        .from(greetings)
        .leftJoin(eventTemplates, eq(eventTemplates.id, greetings.templateId))
        .where(eq(greetings.id, greetingId))
        .limit(1);

      if (!row) return reply.code(404).send({ error: "not_found" });
      const { greeting } = row;

      return {
        title: greeting.title,
        message: greeting.message,
        hostDisplayName: greeting.hostDisplayName,
        // The web page resolves this the same way the dashboard form does
        // (resolveCardDesign in web/src/lib/card/spec.ts) — raw template theme
        // plus the greeting's own overrides, never merged server-side, so
        // there is exactly one place that merge logic lives.
        template: row.templateTheme ? { theme: row.templateTheme } : null,
        themeOverrides: greeting.themeOverrides,
        photoUrl: greeting.photoKey ? await presignDownload(greeting.photoKey) : null,
        animatedBackgroundUrl:
          row.templateAnimated && row.templateCategory
            ? await presignDownload(
                animatedBgKey(
                  row.templateCategory,
                  pickAnimatedBgVariant(
                    row.templateCategory,
                    animatedBgSeed(greeting.id, greeting.templateId),
                  ),
                ),
              ).catch(() => null)
            : null,
      };
    },
  );
}
