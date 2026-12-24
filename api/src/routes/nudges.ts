import type { FastifyInstance } from "fastify";
import { requireAuth } from "../auth/plugin.js";
import { dismissNudge, nudgeForUser } from "../lib/referrals/index.js";

// In-app re-engagement nudge (lib/referrals/policy.ts nudgeDue / showNudge).
// In-app only: no email (US marketing email needs an unsubscribe link and a
// postal address) and no push (the app has no web push). The dashboard asks
// once per visit; the answer stamps nudged_at on a show.
export async function nudgeRoutes(app: FastifyInstance) {
  app.get("/me/nudge", { preHandler: requireAuth }, async (req) => nudgeForUser(req.userId!));

  app.post("/me/nudge/dismiss", { preHandler: requireAuth }, async (req, reply) => {
    await dismissNudge(req.userId!);
    return reply.code(204).send();
  });
}
