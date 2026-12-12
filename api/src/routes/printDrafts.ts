import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { loadOwnedEvent, loadOwnedGreeting } from "../lib/ownership.js";
import { printVisible } from "../lib/print/access.js";
import { deleteDraft, draftProblem, saveDraft, type DraftTarget } from "../lib/print/drafts.js";

// Print "Save for later" (PRINTING.md): PUT keeps the host's choices on an
// event's or a greeting's print page, DELETE drops them ("Start over", or at
// checkout). They are read back inside GET /events/:id/print and
// GET /greetings/:id/print (`draft`). Owner only, behind the print flags like
// every print route.
export async function printDraftRoutes(app: FastifyInstance) {
  app.register(async (host) => {
    host.addHook("onRequest", requireAuth);
    host.addHook("onRequest", async (req, reply) => {
      if (!req.userId) return;
      if (!(await printVisible(req.userId))) return reply.code(404).send({ error: "not_found" });
    });

    const body = z.object({ draft: z.unknown() });
    const eParams = z.object({ eventId: z.string().uuid() });
    const gParams = z.object({ greetingId: z.string().uuid() });

    async function put(hostId: string, t: DraftTarget, draft: unknown) {
      const problem = draftProblem(draft);
      if (problem) return { code: 400, body: { error: problem } };
      await saveDraft(hostId, t, draft as object);
      return { code: 200, body: { ok: true } };
    }

    host.put("/events/:eventId/print/draft", { schema: { params: eParams, body } }, async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
      const r = await put(req.userId!, { kind: "event", eventId }, (req.body as { draft: unknown }).draft);
      return reply.code(r.code).send(r.body);
    });

    host.delete("/events/:eventId/print/draft", { schema: { params: eParams } }, async (req, reply) => {
      const { eventId } = req.params as { eventId: string };
      if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
      await deleteDraft(req.userId!, { kind: "event", eventId });
      return reply.code(204).send();
    });

    host.put("/greetings/:greetingId/print/draft", { schema: { params: gParams, body } }, async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;
      const r = await put(req.userId!, { kind: "greeting", greetingId }, (req.body as { draft: unknown }).draft);
      return reply.code(r.code).send(r.body);
    });

    host.delete("/greetings/:greetingId/print/draft", { schema: { params: gParams } }, async (req, reply) => {
      const { greetingId } = req.params as { greetingId: string };
      if (!(await loadOwnedGreeting(greetingId, req.userId!, reply))) return;
      await deleteDraft(req.userId!, { kind: "greeting", greetingId });
      return reply.code(204).send();
    });
  });
}
