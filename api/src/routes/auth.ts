import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import {
  generateRefreshSecret,
  parseRefreshToken,
  REFRESH_TOKEN_TTL_MS,
  signAccessToken,
} from "../auth/jwt.js";
import { hashSecret, verifySecret } from "../auth/password.js";
import { db } from "../db/index.js";
import { passwordResetTokens, sessions, users } from "../db/schema.js";
import { buildPasswordResetEmail } from "../lib/emails/passwordReset.js";
import { mailerConfigured, sendMail } from "../lib/mailer.js";
import { notifyNewUser } from "../lib/newUserAlert.js";
import { inTestMode, isTestHost, isUndeliverableEmail, mayToggleTestMode } from "../lib/testMode/policy.js";
import { videoInvitesVisible } from "../lib/videoInvites/access.js";
import { businessCardsVisible, printVisible } from "../lib/print/access.js";
import { asMarket, marketFromCountry, paymentsVisible, SUPPORTED_MARKETS } from "../lib/market/policy.js";
import { giftsVisible } from "../lib/gifts/access.js";
import { paidUpgradesOn } from "../lib/upgrades/access.js";
import { clientIp } from "../lib/analytics.js";
import { verifyTurnstile } from "../lib/turnstile.js";
import { signupAttribution } from "../lib/attribution.js";
import { flagSignup, signupReferral } from "../lib/referrals/index.js";

const credentials = z.object({
  email: z.string().email().max(320),
  password: z.string().min(10).max(200),
});

// Short by design: the link is a bearer credential sitting in an inbox, and a
// host who asked for it is reading their mail right now. Long enough to
// survive a slow mail hop, not long enough to be worth stealing later.
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

// The id half of the token is looked up directly; a malformed one would make
// Postgres throw on an invalid uuid rather than return no rows.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Access token for a user row; a test host's carries its owner (testOwner). */
export function accessTokenFor(user: { id: string; role: string; testOwnerId?: string | null }): string {
  return signAccessToken({
    sub: user.id,
    role: user.role as "host" | "admin",
    ...(user.testOwnerId ? { testOwner: user.testOwnerId } : {}),
  });
}

export async function issueSession(userId: string) {
  const secret = generateRefreshSecret();
  const [session] = await db
    .insert(sessions)
    .values({
      userId,
      refreshTokenHash: await hashSecret(secret),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    })
    .returning({ id: sessions.id });
  return `${session.id}.${secret}`;
}

export async function authRoutes(app: FastifyInstance) {
  app.post(
    "/auth/register",
    {
      schema: {
        body: credentials.extend({
          displayName: z.string().min(1).max(120).optional(),
          "cf-turnstile-response": z.string().max(2048).optional(),
          // First-touch link tags (lib/attribution.ts); bad values are dropped, never an error.
          utm_source: z.string().max(200).optional(),
          utm_medium: z.string().max(200).optional(),
          utm_campaign: z.string().max(200).optional(),
          // Ambassador referral code from a ?ref= link (lib/referrals) and the
          // browser's random device id (stored only as a salted hash). Bad
          // values are dropped, never an error. The user gets no reward.
          ref: z.string().max(64).optional(),
          deviceId: z.string().max(128).optional(),
        }),
      },
    },
    async (req, reply) => {
      const { email, password, displayName } = req.body as z.infer<typeof credentials> & {
        displayName?: string;
      };
      const turnstileToken = (req.body as { "cf-turnstile-response"?: string })["cf-turnstile-response"];

      // Bot gate before any DB write (verification disabled when no secret set).
      if (!(await verifyTurnstile(turnstileToken, clientIp(req), "signup"))) {
        return reply.code(403).send({ error: "turnstile_failed" });
      }

      const normalised = email.toLowerCase();
      // Code checked with the counter (fails open), hashes made. Set only
      // here, at sign-up: the tag is never added or changed later.
      const referral = await signupReferral(req.body as Record<string, unknown>, clientIp(req));

      const [user] = await db
        .insert(users)
        .values({
          email: normalised,
          passwordHash: await hashSecret(password),
          displayName,
          ...signupAttribution(req.body as Record<string, unknown>),
          // The sign-up country (Cloudflare's CF-IPCountry): only IN maps to
          // IN today, everything else is US. The host can change it later.
          market: marketFromCountry(req.headers["cf-ipcountry"]),
          ...referral,
        })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id, role: users.role });

      // onConflictDoNothing rather than letting the unique violation surface as
      // a 409: a distinct "email already registered" response is an account
      // enumeration oracle. An existing address gets the same generic answer a
      // caller would get for a rejected registration.
      if (!user) {
        return reply.code(409).send({ error: "registration_failed" });
      }

      // Fraud flags (same device, IP burst) for a referred sign-up. A failure
      // only logs: the account is made either way.
      await flagSignup(user.id, referral).catch((err) => req.log.warn({ err: String(err) }, "referral flag check failed"));

      // Only a row this insert actually created reaches here, so an existing
      // email never alerts. Fire-and-forget: not awaited, cannot fail the sign-up.
      notifyNewUser(
        { email: normalised, userId: user.id, displayName },
        { configured: mailerConfigured, send: sendMail },
        (m) => req.log.warn(m),
      );

      return reply.code(201).send({
        accessToken: signAccessToken({ sub: user.id, role: user.role as "host" | "admin" }),
        refreshToken: await issueSession(user.id),
      });
    },
  );

  app.post("/auth/login", { schema: { body: credentials } }, async (req, reply) => {
    const { email, password } = req.body as z.infer<typeof credentials>;
    const [user] = await db
      .select({ id: users.id, passwordHash: users.passwordHash, role: users.role, testOwnerId: users.testOwnerId })
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);

    // Hash a dummy value when the user doesn't exist so the response time
    // doesn't distinguish "no such account" from "wrong password".
    if (!user) {
      await verifySecret(password, "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidiu");
      return reply.code(401).send({ error: "invalid_credentials" });
    }
    if (!(await verifySecret(password, user.passwordHash))) {
      return reply.code(401).send({ error: "invalid_credentials" });
    }
    // An admin's test host is entered only by switching (routes/testHosts.ts),
    // never by password, even if someone learned it.
    if (user.testOwnerId) return reply.code(401).send({ error: "invalid_credentials" });

    return {
      accessToken: accessTokenFor(user),
      refreshToken: await issueSession(user.id),
    };
  });

  app.post(
    "/auth/refresh",
    { schema: { body: z.object({ refreshToken: z.string().min(1) }) } },
    async (req, reply) => {
      const { refreshToken } = req.body as { refreshToken: string };
      const parsed = parseRefreshToken(refreshToken);
      if (!parsed) return reply.code(401).send({ error: "invalid_refresh_token" });

      const [session] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.id, parsed.sessionId))
        .limit(1);

      if (
        !session ||
        session.expiresAt.getTime() < Date.now() ||
        !(await verifySecret(parsed.secret, session.refreshTokenHash))
      ) {
        return reply.code(401).send({ error: "invalid_refresh_token" });
      }

      const [user] = await db
        .select({ id: users.id, role: users.role, testOwnerId: users.testOwnerId })
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);
      if (!user) return reply.code(401).send({ error: "invalid_refresh_token" });

      // Rotate: the presented token is destroyed and a new one issued, so a
      // stolen refresh token is usable at most once and the theft shows up as
      // the real user being logged out.
      await db.delete(sessions).where(eq(sessions.id, session.id));

      return {
        accessToken: accessTokenFor(user),
        refreshToken: await issueSession(user.id),
      };
    },
  );

  app.post(
    "/auth/logout",
    { schema: { body: z.object({ refreshToken: z.string().min(1) }) } },
    async (req, reply) => {
      const parsed = parseRefreshToken((req.body as { refreshToken: string }).refreshToken);
      if (parsed) {
        await db.delete(sessions).where(eq(sessions.id, parsed.sessionId));
      }
      // Always 204 — whether the token existed is not the caller's business.
      return reply.code(204).send();
    },
  );

  // --- password reset -------------------------------------------------------
  //
  // Both routes answer the same way whether or not the account exists. A
  // "no such email" here would be an account enumeration oracle on an
  // unauthenticated endpoint — the same reason /auth/register returns a
  // generic failure for an address already taken.

  app.post(
    "/auth/forgot-password",
    { schema: { body: z.object({ email: z.string().email().max(320) }) } },
    async (req, reply) => {
      const { email } = req.body as { email: string };

      const [user] = await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(eq(users.email, email.toLowerCase()))
        .limit(1);

      // A test host's *.invalid address can't receive mail; skip it so it
      // spends nothing from the daily allowance (same answer either way).
      if (user && !isUndeliverableEmail(user.email)) {
        // Invalidate any outstanding token first, so asking twice doesn't
        // leave two live links — the newest email is the only one that works.
        await db
          .delete(passwordResetTokens)
          .where(eq(passwordResetTokens.userId, user.id));

        const secret = randomBytes(32).toString("base64url");
        const [row] = await db
          .insert(passwordResetTokens)
          .values({
            userId: user.id,
            tokenHash: await hashSecret(secret),
            expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
          })
          .returning({ id: passwordResetTokens.id });

        // Same id.secret shape as a refresh token: the id finds the row, the
        // secret is verified against the stored hash, so the database never
        // holds anything usable.
        await sendMail(
          [
            buildPasswordResetEmail(
              user.email,
              `${row.id}.${secret}`,
              RESET_TOKEN_TTL_MS / 60_000,
            ),
          ],
          (msg) => req.log.info({ userId: user.id }, msg),
        );
      }

      // 204 regardless — including when the mailer is unconfigured. Whether an
      // email went out is not something an unauthenticated caller may learn.
      return reply.code(204).send();
    },
  );

  app.post(
    "/auth/reset-password",
    {
      schema: {
        body: z.object({
          token: z.string().min(1).max(500),
          password: z.string().min(10).max(200),
        }),
      },
    },
    async (req, reply) => {
      const { token, password } = req.body as { token: string; password: string };

      const [id, secret] = token.split(".");
      const invalid = () => reply.code(400).send({ error: "invalid_or_expired_token" });
      if (!id || !secret || !UUID.test(id)) return invalid();

      const [row] = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.id, id))
        .limit(1);

      if (
        !row ||
        row.usedAt !== null ||
        row.expiresAt.getTime() < Date.now() ||
        !(await verifySecret(secret, row.tokenHash))
      ) {
        return invalid();
      }

      await db
        .update(users)
        .set({ passwordHash: await hashSecret(password) })
        .where(eq(users.id, row.userId));

      // Single-use: burn the token before returning, so a forwarded email or a
      // link left in browser history can't reset the password a second time.
      await db
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(eq(passwordResetTokens.id, row.id));

      // Every existing session dies with the old password. If the reset was
      // the real owner recovering a compromised account, this is what actually
      // evicts whoever was in it.
      await db.delete(sessions).where(eq(sessions.userId, row.userId));

      return reply.code(204).send();
    },
  );

  app.get("/auth/me", { preHandler: requireAuth }, async (req, reply) => {
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        createdAt: users.createdAt,
        testAsHost: users.testAsHost,
        testOwnerId: users.testOwnerId,
        isInternal: users.isInternal,
        internalLabel: users.internalLabel,
        market: users.market,
      })
      .from(users)
      .where(eq(users.id, req.userId!))
      .limit(1);
    if (!user) return reply.code(404).send({ error: "not_found" });
    const { testOwnerId, market: storedMarket, ...rest } = user;
    const market = asMarket(storedMarket);
    const features = {
      videoInvites: await videoInvitesVisible(req.userId!),
      cashGifts: await giftsVisible(req.userId!),
      paidUpgrades: await paidUpgradesOn(req.userId!),
      // Printed cards + holiday cards (PRINT_US); a display hint for the nav.
      printCards: await printVisible(req.userId!),
      // Admin-only business cards (ignore PRINT_US); a display hint for the Create menu.
      businessCards: await businessCardsVisible(req.userId!),
    };
    return {
      ...rest,
      market,
      // The admin tools (lib/testMode). `role` stays the REAL role.
      testHost: isTestHost(user),
      testMode: inTestMode(user),
      // Feature switches decided on the SERVER, so the web never infers them
      // from the role (VIDEO_INVITES=on | admins | off).
      features: {
        ...features,
        // lib/market: the account's market, and whether any purchase may show
        // (false in a free-only market such as India, or when nothing paid is
        // visible). The web hides chip-in, send-money and the mailing-address
        // ask by MARKET (IN), not by `payments`: those are free for US hosts.
        market,
        payments: paymentsVisible(market, features),
      },
    };
  });

  // The account's market (lib/market), from the supported list only. IN =
  // free only: every paid feature answers "off" for this owner's events.
  app.patch(
    "/auth/me",
    { preHandler: requireAuth, schema: { body: z.object({ market: z.enum(SUPPORTED_MARKETS) }) } },
    async (req, reply) => {
      const { market } = req.body as { market: (typeof SUPPORTED_MARKETS)[number] };
      const [row] = await db
        .update(users)
        .set({ market })
        .where(eq(users.id, req.userId!))
        .returning({ market: users.market });
      if (!row) return reply.code(404).send({ error: "not_found" });
      return { market: asMarket(row.market) };
    },
  );

  // Admin "Test as host" switch. Only a real admin (role read from the
  // database, not the JWT) may change it; it means nothing on anyone else.
  app.patch(
    "/auth/me/test-mode",
    { preHandler: requireAuth, schema: { body: z.object({ on: z.boolean() }) } },
    async (req, reply) => {
      const { on } = req.body as { on: boolean };
      const [me] = await db
        .select({ role: users.role, testOwnerId: users.testOwnerId })
        .from(users)
        .where(eq(users.id, req.userId!))
        .limit(1);
      if (!me || !mayToggleTestMode(me.role) || me.testOwnerId) {
        return reply.code(403).send({ error: "admin_role_required" });
      }
      await db.update(users).set({ testAsHost: on }).where(eq(users.id, req.userId!));
      return { testAsHost: on };
    },
  );

  app.delete("/auth/sessions", { preHandler: requireAuth }, async (req, reply) => {
    await db.delete(sessions).where(and(eq(sessions.userId, req.userId!)));
    return reply.code(204).send();
  });
}
