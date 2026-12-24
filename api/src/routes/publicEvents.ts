import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { verifyPreviewToken } from "../auth/jwt.js";
import { db } from "../db/index.js";
import {
  eventTemplates,
  eventViews,
  events,
  gifts,
  guestbookPosts,
  guests,
  rsvpLog,
  users,
  videoInvites,
  type Event,
  type Guest,
} from "../db/schema.js";
import { isEnabled as videoInvitesEnabled } from "../lib/videoInvites/policy.js";
import { clientIp, currentHour, visitorHash } from "../lib/analytics.js";
import { verifyTurnstile } from "../lib/turnstile.js";
import { eventAcceptsGifts } from "../lib/gifts/access.js";
import { amountProblem, CAP_STATUSES, cleanText, feeConfigFrom, giftBreakdown, limitsFrom, overDailyCap, overEventCap } from "../lib/gifts/policy.js";
import { createGiftCheckout } from "../lib/gifts/stripe.js";
import { rateLimiter } from "../lib/rateLimit.js";
import { eventEndsAt, hasEventEnded } from "../lib/eventTime.js";
import { buildIcs, googleCalendarUrl, outlookCalendarUrl } from "../lib/ics.js";
import { cleanAnswers, parseQuestions } from "../lib/features/questions.js";
import { decideRsvp } from "../lib/features/rsvpRules.js";
import { eventGuestCap } from "../lib/upgrades/access.js";
import { freeOnlyUser } from "../lib/market/access.js";
import { guestCapExceeded } from "../lib/upgrades/policy.js";
import {
  addressFieldsSchema,
  fromBody,
  guestAddressColumns,
  normalizeUsAddress,
  type AddressBody,
} from "../lib/print/address.js";
import { publicExtras } from "./publicExtras.js";
import { buildRsvpConfirmationEmail } from "../lib/emails/rsvpConfirmation.js";
import { mailerConfigured, sendMail } from "../lib/mailer.js";
import { resolveTheme } from "../lib/theme.js";
import { env } from "../env.js";
import { recordRsvp } from "../lib/referrals/index.js";
import {
  animatedBgSeed,
  eventIdForKey,
  extForType,
  guestbookImageKey,
  isAllowedImageType,
  presignDownload,
  presignUpload,
  resolveAnimatedBgUrl,
} from "../plugins/r2.js";

// ---------------------------------------------------------------------------
// EVERY route in this file is anonymous. The only credentials are the event
// slug (unguessable, in the URL) and an optional per-guest invite token.
//
// Rules, all of which have a matching note in CLAUDE.md:
//   1. Look events up by slug, never by id, and only where status='published'.
//   2. Never emit a host's email, another guest's contact details, or any
//      invite token other than the one the caller already presented.
//   3. Shape every response through toPublicEvent() — no ad-hoc serialisation.
// ---------------------------------------------------------------------------

const slugParams = z.object({ slug: z.string().min(12).max(200) });
const tokenQuery = z.object({ t: z.string().uuid().optional() });

type EventWithTemplate = {
  event: Event;
  templateTheme: unknown;
  templateCategory: string | null;
  templateAnimated: boolean | null;
  hostName: string | null;
};

async function loadPublishedEvent(slug: string): Promise<EventWithTemplate | null> {
  const [row] = await db
    .select({
      event: events,
      templateTheme: eventTemplates.theme,
      templateCategory: eventTemplates.category,
      templateAnimated: eventTemplates.animated,
      hostName: users.displayName,
    })
    .from(events)
    .leftJoin(eventTemplates, eq(eventTemplates.id, events.templateId))
    .leftJoin(users, eq(users.id, events.hostId))
    .where(and(eq(events.slug, slug), eq(events.status, "published")))
    .limit(1);

  return row ?? null;
}

// Same lookup without the status filter — for the preview path only, where the
// caller has already proved with a signed token that they are the host of this
// particular event. Never call it without that check.
async function loadEventBySlug(slug: string): Promise<EventWithTemplate | null> {
  const [row] = await db
    .select({
      event: events,
      templateTheme: eventTemplates.theme,
      templateCategory: eventTemplates.category,
      templateAnimated: eventTemplates.animated,
      hostName: users.displayName,
    })
    .from(events)
    .leftJoin(eventTemplates, eq(eventTemplates.id, events.templateId))
    .leftJoin(users, eq(users.id, events.hostId))
    .where(eq(events.slug, slug))
    .limit(1);

  return row ?? null;
}

// A cancelled or draft event is indistinguishable from a nonexistent one, so a
// harvested slug can't confirm an event ever existed.
async function loadGuestByToken(eventId: string, token: string | undefined): Promise<Guest | null> {
  if (!token) return null;
  const [g] = await db
    .select()
    .from(guests)
    .where(and(eq(guests.eventId, eventId), eq(guests.inviteToken, token)))
    .limit(1);
  return g ?? null;
}

// The host's own uploaded card art, presigned, only when its key sits under
// this event's prefix (the PATCH already enforces that; checked again because
// a presigned URL for the wrong object would be a read primitive).
async function ownCardImageUrl(overrides: unknown, eventId: string): Promise<string | null> {
  const key = (overrides as { ownCard?: { key?: unknown } | null } | null)?.ownCard?.key;
  if (typeof key !== "string" || eventIdForKey(key) !== eventId) return null;
  return presignDownload(key);
}

async function publicVideoUrl(eventId: string): Promise<string | null> {
  if (!videoInvitesEnabled(env.VIDEO_INVITES)) return null;
  const [v] = await db
    .select({ key: videoInvites.videoKey })
    .from(videoInvites)
    .where(and(eq(videoInvites.eventId, eventId), eq(videoInvites.status, "ready")))
    .orderBy(desc(videoInvites.finishedAt))
    .limit(1);
  return v?.key ? presignDownload(v.key) : null;
}

async function publicGifts(event: Event) {
  const account = await eventAcceptsGifts(event);
  if (!account) return null;
  const limits = limitsFrom(process.env);
  return {
    suggestedCents: (event.giftSuggestedCents as number[] | null) ?? [],
    message: event.giftMessage,
    minCents: limits.minCents,
    maxCents: limits.maxCents,
    fees: feeConfigFrom(process.env),
    // A test-mode host's gifts run in Stripe TEST mode (no real money).
    testMode: account.mode === "test",
  };
}

// A guest has no account, so gift checkouts are limited per IP: a burst of
// sessions against a card is how card testing looks.
const giftPerIp = rateLimiter(10, 60 * 60_000);

// Who answered (lib/referrals): the device hash for the "no_real_guests"
// check, and activation for the responder's own account (a signed-in browser,
// or an account with the reply's email), never for a reply to their own event.
// Fire-and-forget: the guest's answer is already saved.
function noteResponder(
  req: FastifyRequest,
  event: { id: string; hostId: string },
  guest: { id: string; email: string | null },
  deviceId: string | undefined,
) {
  recordRsvp({
    guestId: guest.id,
    eventId: event.id,
    hostId: event.hostId,
    signedInUserId: req.userId,
    email: guest.email,
    deviceId,
  }).catch((err) => req.log.warn({ err: String(err) }, "rsvp responder not recorded"));
}

async function toPublicEvent(row: EventWithTemplate, guest: Guest | null) {
  const { event } = row;
  // The OWNER's market (lib/market): a free-only owner (India) gets no money
  // links and no mailing-address ask on their guest page.
  const freeOnly = await freeOnlyUser(event.hostId);

  const [tally] = await db
    .select({
      attending: sql<number>`count(*) filter (where ${guests.rsvpStatus} = 'attending')::int`,
      headcount: sql<number>`coalesce(sum(1 + ${guests.plusOnes}) filter (where ${guests.rsvpStatus} = 'attending'), 0)::int`,
    })
    .from(guests)
    .where(eq(guests.eventId, event.id));

  // The attendee list is opt-in per event and carries first names only — a
  // full guest list with surnames on a link-shareable page is a privacy leak
  // the host almost never intends.
  const attendees = event.showGuestList
    ? (
        await db
          .select({ name: guests.name, plusOnes: guests.plusOnes })
          .from(guests)
          .where(and(eq(guests.eventId, event.id), eq(guests.rsvpStatus, "attending")))
          .orderBy(guests.name)
          .limit(300)
      ).map((g) => ({ name: g.name.split(" ")[0], plusOnes: g.plusOnes }))
    : null;

  // Two separate reasons a response can no longer be accepted, kept apart so
  // the page can say which one it is. "The host stopped collecting replies" and
  // "the party is over" are not the same message to a guest.
  const ended = hasEventEnded(event);
  const deadlinePassed =
    event.rsvpDeadline !== null && event.rsvpDeadline.getTime() < Date.now();
  const rsvpClosed = ended || deadlinePassed;
  const atCapacity =
    event.capacity !== null && (tally?.headcount ?? 0) >= event.capacity;

  const invitationUrl = `${env.WEB_ORIGIN}/e/${event.slug}`;
  const icsInput = { ...event, url: invitationUrl, organizerName: event.hostDisplayName ?? row.hostName };

  return {
    slug: event.slug,
    title: event.title,
    description: event.description,
    hostName: event.hostDisplayName ?? row.hostName,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    timezone: event.timezone,
    location: {
      name: event.locationName,
      address: event.locationAddress,
      mapUrl: event.locationMapUrl,
    },
    coverImageUrl: event.coverImageKey ? await presignDownload(event.coverImageKey) : null,
    // The flattened designer card, used as the link-preview image. Presigned
    // like every other object here, which means the URL expires — see the note
    // in web/src/app/e/[slug]/page.tsx about why that is survivable for a
    // crawler and not for anything a guest is expected to keep.
    cardImageUrl: event.cardImageKey ? await presignDownload(event.cardImageKey) : null,
    // "Upload your own card": the host's artwork as uploaded, shown at its own
    // aspect ratio at the top of the page in place of the cover. Only set while
    // the event's card is the host's own (themeOverrides.ownCard); the page
    // already carries the RSVP buttons, so it shows the art without our strip.
    ownCardImageUrl: await ownCardImageUrl(event.themeOverrides, event.id),
    // The host's paid video invite (newest ready one), shown at the top of the
    // page. Null while the feature is off, so turning it off hides them all.
    videoInviteUrl: await publicVideoUrl(event.id),
    // Host-supplied and http(s)-validated on the way in (routes/events.ts).
    // Safe to hand to every visitor: it is the same link the host mails out,
    // and an album's own sharing settings decide what it opens onto.
    photoAlbumUrl: event.photoAlbumUrl,
    // Cash gifts: only whether a guest may send one, and how (suggested
    // amounts, the host's note, limits, the fee rates for the breakdown).
    // NEVER who gave or how much: amounts are host-only.
    gifts: await publicGifts(event),
    theme: resolveTheme(row.templateTheme, event.themeOverrides),
    // A looping background video, only when the host explicitly picked a
    // clip (themeOverrides.animatedBg) — designs themselves are static.
    animatedBackgroundUrl: await resolveAnimatedBgUrl(event.themeOverrides),
    rsvp: {
      deadline: event.rsvpDeadline,
      closed: rsvpClosed,
      // The event's effective finish — the host's own end time, or start + 3h
      // when they never set one. Sent so the page can name the moment rather
      // than just asserting it's passed.
      endedAt: eventEndsAt(event),
      ended,
      // Which of the two closed it. `ended` wins: once the day is gone, an
      // earlier RSVP deadline is the less interesting fact.
      closedReason: ended ? ("event_ended" as const) : deadlinePassed ? ("deadline" as const) : null,
      atCapacity,
      allowPlusOnes: event.allowPlusOnes,
      maxPlusOnes: event.maxPlusOnes,
      collectDietary: event.collectDietary,
      // Printed cards (migration 0025): show optional address fields. Only the
      // switch: a stored address is NEVER sent back to anyone on this route.
      // Never for a free-only (India) owner: printed cards are US only.
      askMailingAddress: event.askMailingAddress && !freeOnly,
      // An open event lets a stranger holding the link respond; otherwise a
      // valid invite token is the only way in.
      canRespond: !rsvpClosed && (event.allowPublicRsvp || guest !== null),
      requiresToken: !event.allowPublicRsvp,
    },
    guestbook: {
      enabled: event.guestbookEnabled,
      photosEnabled: event.guestPhotosEnabled,
    },
    attending: { count: tally?.attending ?? 0, headcount: tally?.headcount ?? 0, attendees },
    calendar: {
      icsUrl: `${invitationUrl}/calendar.ics`,
      googleUrl: googleCalendarUrl(icsInput),
      outlookUrl: outlookCalendarUrl(icsInput),
    },
    // Free host features (migration 0017): registry/playlist/chip-in links,
    // co-host names, custom questions, waitlist mode, potluck, date poll,
    // album. Shaped only by publicExtras() in routes/publicExtras.ts.
    extras: await publicExtras(event, guest, { freeOnly }),
    // Only ever the caller's own guest record, only when they presented its
    // token. Contact details are echoed back because the guest supplied them.
    you: guest
      ? {
          id: guest.id,
          name: guest.name,
          email: guest.email,
          rsvpStatus: guest.rsvpStatus,
          plusOnes: guest.plusOnes,
          plusOneNames: guest.plusOneNames,
          dietaryNotes: guest.dietaryNotes,
          message: guest.message,
          respondedAt: guest.respondedAt,
        }
      : null,
  };
}

// Confirmation to the guest, after they respond.
//
// Fire-and-forget on purpose: a guest tapping "Going" should not wait on an
// outbound HTTP call, and a mail failure must never turn a recorded RSVP into
// an error they'd retry. The RSVP is already committed by this point.
//
// Only sent when the STATUS changed. A guest nudging their party size from two
// to three doesn't need another email, and someone toggling while they make up
// their mind shouldn't get one per tap.
//
// And only to guests who are coming. A confirmation email exists to give an
// attendee the details and a way back to the page; someone who just declined
// has nothing to be reminded of, and mailing them a receipt for saying no is
// closer to nagging than service. The page already told them their answer was
// saved, which is the whole of what a decline needs.
//
// This is also the quota lever with the best ratio in the product. RSVP
// confirmations are the one send path no host controls or sees — a guest list
// shared entirely over WhatsApp, with not one invitation emailed, still spends
// the day's allowance one confirmation at a time as replies arrive. Roughly
// two in five responses are maybe-or-no, so skipping them stretches the number
// of guests an event can carry by about that much, for nothing.
function sendRsvpConfirmation(
  req: FastifyRequest,
  event: Event,
  guest: Guest,
  previousStatus: string | null,
) {
  if (!guest.email || guest.rsvpStatus === previousStatus) return;
  if (guest.rsvpStatus !== "attending") return;
  if (!mailerConfigured()) return;

  sendMail([buildRsvpConfirmationEmail(event, guest)], (m) =>
    req.log.info({ eventId: event.id }, m),
  ).catch((err) => req.log.warn({ err }, "rsvp confirmation not sent"));
}

// Fire-and-forget so a slow analytics write never delays the invitation
// render. Deduped to one row per visitor per hour by uq_event_views_hourly.
function recordView(req: FastifyRequest, eventId: string, guestId: string | null) {
  const now = new Date();
  db.insert(eventViews)
    .values({
      eventId,
      guestId,
      visitorHash: visitorHash(req),
      viewedAt: now,
      viewedHour: currentHour(now),
    })
    .onConflictDoNothing()
    .catch((err) => req.log.warn({ err }, "event view not recorded"));
}

export async function publicEventRoutes(app: FastifyInstance) {
  // --- the invitation -------------------------------------------------------
  app.get(
    "/public/events/:slug",
    { schema: { params: slugParams, querystring: tokenQuery.extend({ p: z.string().max(1000).optional() }) } },
    async (req, reply) => {
      const { slug } = req.params as z.infer<typeof slugParams>;
      const { t, p } = req.query as z.infer<typeof tokenQuery> & { p?: string };

      // The one route where an unpublished event may be served, and only to a
      // caller holding a signed, event-scoped, two-hour preview token minted by
      // the event's own host. Everything else about the response is identical —
      // the point of a preview is to be the real page, not a mock-up of it.
      const preview = p ? verifyPreviewToken(p) : null;
      const row = preview ? await loadEventBySlug(slug) : await loadPublishedEvent(slug);
      if (!row) return reply.code(404).send({ error: "not_found" });

      // A token for one event must not unlock another. Without this check any
      // host could preview every draft on the platform by pairing their own
      // token with someone else's slug.
      const previewing = preview !== null && preview.eventId === row.event.id;
      if (!previewing && row.event.status !== "published") {
        return reply.code(404).send({ error: "not_found" });
      }

      const guest = await loadGuestByToken(row.event.id, t);

      // A host checking their own draft is not a guest visit, and counting it
      // would put views on the analytics card before anyone was invited.
      if (!previewing) recordView(req, row.event.id, guest?.id ?? null);
      if (guest && !previewing) {
        const now = new Date();
        db.update(guests)
          .set({ firstViewedAt: guest.firstViewedAt ?? now, lastViewedAt: now })
          .where(eq(guests.id, guest.id))
          .catch((err) => req.log.warn({ err }, "guest view timestamps not updated"));
      }

      const body = await toPublicEvent(row, guest);
      // Tells the page to put a banner up and stop pretending the RSVP button
      // does anything. Absent (rather than false) on a normal guest visit.
      return previewing ? { ...body, preview: { status: row.event.status } } : body;
    },
  );

  // --- RSVP -----------------------------------------------------------------
  app.post(
    "/public/events/:slug/rsvp",
    {
      schema: {
        params: slugParams,
        body: z.object({
          token: z.string().uuid().optional(),
          // Required only on the open-RSVP path, checked below rather than in
          // the schema so the error is specific.
          name: z.string().min(1).max(200).optional(),
          // Optional: guests who come from WhatsApp often have no email to
          // give, and a reply matters more than a way to email them.
          email: z.string().email().max(320).nullish(),
          // Optional, and read only on the open-RSVP path: a way for the host
          // to reach someone they didn't add themselves.
          phone: z.string().max(40).nullish(),
          status: z.enum(["attending", "declined", "maybe"]),
          plusOnes: z.number().int().min(0).max(20).default(0),
          // Names of the people they're bringing. Trimmed and blank-filtered
          // below — a guest who fills two of three boxes shouldn't be rejected,
          // they just don't know the third name yet.
          plusOneNames: z.array(z.string().max(200)).max(20).optional(),
          dietaryNotes: z.string().max(1000).nullish(),
          message: z.string().max(2000).nullish(),
          // Answers to the host's custom questions (lib/features/questions.ts).
          answers: z.record(z.string().max(40), z.string().max(1000)).optional(),
          // Mailing address, only read when the host switched on "Ask guests
          // for a mailing address". Optional: blank keeps what is stored.
          ...addressFieldsSchema,
          // Turnstile token — required only on the open-public path, checked below.
          "cf-turnstile-response": z.string().max(2048).optional(),
          // The browser's random device id (lib/referrals), stored only as a
          // salted hash so the host's own test replies don't count as guests.
          deviceId: z.string().max(128).optional(),
        }),
      },
    },
    async (req, reply) => {
      const { slug } = req.params as z.infer<typeof slugParams>;
      const body = req.body as {
        answers?: Record<string, string>;
        token?: string;
        name?: string;
        email?: string | null;
        phone?: string | null;
        status: "attending" | "declined" | "maybe";
        plusOnes: number;
        plusOneNames?: string[];
        dietaryNotes?: string | null;
        message?: string | null;
        "cf-turnstile-response"?: string;
        deviceId?: string;
      } & AddressBody;

      const row = await loadPublishedEvent(slug);
      if (!row) return reply.code(404).send({ error: "not_found" });
      const event = row.event;

      // Checked before the deadline, and before anything is written: a reply to
      // an event that already happened is never recorded, whatever the host
      // configured. Enforced here and not only in the UI — the page's own guard
      // is cosmetic, and a stale tab left open across the event would otherwise
      // post straight past it.
      if (hasEventEnded(event)) {
        return reply.code(409).send({ error: "event_ended" });
      }

      if (event.rsvpDeadline && event.rsvpDeadline.getTime() < Date.now()) {
        return reply.code(409).send({ error: "rsvp_closed" });
      }

      const plusOnes = event.allowPlusOnes ? Math.min(body.plusOnes, event.maxPlusOnes) : 0;

      // Names are only meaningful for people actually coming, and never more of
      // them than the (already clamped) count — otherwise a caller could store
      // an arbitrary-length array by declaring one plus-one and sending fifty
      // names.
      const plusOneNames =
        body.status === "attending" && plusOnes > 0
          ? (body.plusOneNames ?? [])
              .map((n) => n.trim())
              .filter(Boolean)
              .slice(0, plusOnes)
          : null;

      const guest = await loadGuestByToken(event.id, body.token);

      if (!guest && !event.allowPublicRsvp) {
        // No token and the event isn't open: refuse rather than silently
        // creating a guest, which would let anyone with the slug pad the list.
        return reply.code(403).send({ error: "invitation_required" });
      }

      // Bot gate the OPEN-public path only: a stranger creating a new guest row
      // with no invite token. An invited guest presenting a valid token has
      // already proved they were invited, so they're never challenged.
      if (!guest) {
        if (!(await verifyTurnstile(body["cf-turnstile-response"], clientIp(req), "rsvp"))) {
          return reply.code(403).send({ error: "turnstile_failed" });
        }
      }

      // Capacity is checked before the write and again by nothing else — two
      // simultaneous RSVPs can both pass here and overshoot by one. That is
      // deliberate: a hard DB-level cap would need a serialisable transaction
      // per RSVP, and a host would rather have 51 guests than a stranger's
      // browser showing an error at the moment they say yes. The dashboard
      // shows the overage.
      //
      // Since migration 0017 a full event (with the waitlist on) or an event
      // in approval mode stores the "going" as 'waitlisted' instead
      // (lib/features/rsvpRules.ts). A waitlisted guest is never counted.
      let headcount = 0;
      if (body.status === "attending" && event.capacity !== null) {
        const [tally] = await db
          .select({
            headcount: sql<number>`coalesce(sum(1 + ${guests.plusOnes}) filter (where ${guests.rsvpStatus} = 'attending'), 0)::int`,
          })
          .from(guests)
          .where(eq(guests.eventId, event.id));
        headcount = tally?.headcount ?? 0;
      }
      const decision = decideRsvp({
        requested: body.status,
        approvalRequired: event.approvalRequired,
        waitlistEnabled: event.waitlistEnabled,
        capacity: event.capacity,
        headcount,
        alreadyCounted: guest?.rsvpStatus === "attending" ? 1 + guest.plusOnes : 0,
        partySize: 1 + plusOnes,
        approvalStatus: guest?.approvalStatus ?? null,
      });
      if (!decision.ok) return reply.code(409).send({ error: decision.error });

      const answered = cleanAnswers(parseQuestions(event.rsvpQuestions), body.answers, body.status === "attending");
      if (!answered.ok) return reply.code(400).send({ error: answered.error, questionId: answered.questionId });
      // Mailing address (printed cards): read only while the host asks for
      // it. Blank = leave whatever is stored (never clear the host's copy);
      // partial or malformed = a specific 400 the form shows.
      let mailing: ReturnType<typeof guestAddressColumns> | Record<string, never> = {};
      if (event.askMailingAddress && !(await freeOnlyUser(event.hostId))) {
        const addr = normalizeUsAddress(fromBody(body));
        if (!addr.ok) return reply.code(400).send({ error: addr.error });
        if (addr.address) mailing = guestAddressColumns(addr.address);
      }

      const extra = {
        rsvpStatus: decision.status,
        approvalStatus: decision.approvalStatus,
        waitlistReason: decision.waitlistReason,
        answers: Object.keys(answered.answers).length ? answered.answers : null,
        ...mailing,
      };

      const now = new Date();

      if (guest) {
        // A guest may now set or correct their own email — hosts want a way to
        // reach them, and many invited rows start with a name only. Guarded
        // against colliding with another invitee on this event: the partial
        // unique index enforces it regardless, this just turns a 500 into a
        // usable message.
        const email = body.email?.trim().toLowerCase() || null;
        if (email && email !== guest.email) {
          const [clash] = await db
            .select({ id: guests.id })
            .from(guests)
            .where(
              and(
                eq(guests.eventId, event.id),
                sql`lower(${guests.email}) = ${email}`,
                sql`${guests.id} <> ${guest.id}`,
              ),
            )
            .limit(1);
          if (clash) return reply.code(409).send({ error: "email_already_used" });
        }

        const [updated] = await db
          .update(guests)
          .set({
            ...extra,
            plusOnes,
            plusOneNames,
            dietaryNotes: event.collectDietary ? body.dietaryNotes ?? null : null,
            message: body.message ?? null,
            // The guest may correct the name on their own invitation.
            name: body.name?.trim() || guest.name,
            // Never clear an address the host already has by omitting it.
            email: email ?? guest.email,
            respondedAt: now,
            updatedAt: now,
          })
          .where(eq(guests.id, guest.id))
          .returning();

        await db.insert(rsvpLog).values(rsvpLogValues(updated.id, event.id, guest.rsvpStatus, updated));
        sendRsvpConfirmation(req, event, updated, guest.rsvpStatus);
        noteResponder(req, event, updated, body.deviceId);
        return {
          ok: true,
          status: updated.rsvpStatus,
          waitlistReason: updated.waitlistReason,
          plusOnes: updated.plusOnes,
          plusOneNames: updated.plusOneNames,
          name: updated.name,
          email: updated.email,
        };
      }

      // Open RSVP: a brand-new guest row.
      if (!body.name?.trim()) {
        return reply.code(400).send({ error: "name_required" });
      }

      const email = body.email?.trim().toLowerCase() || null;

      // If the address already exists on this event, the caller is someone who
      // was invited but is using the generic link. Do NOT overwrite that row —
      // that would let anyone who guesses an invitee's email change their
      // response. Point them at their own invitation instead.
      if (email) {
        const [clash] = await db
          .select({ id: guests.id })
          .from(guests)
          .where(and(eq(guests.eventId, event.id), sql`lower(${guests.email}) = ${email}`))
          .limit(1);
        if (clash) {
          return reply.code(409).send({ error: "already_invited" });
        }
      }

      // Free guest cap (PAID_UPGRADES on for the host, event not upgraded):
      // an open RSVP is a new guest row, so it can't take the list past the
      // cap. Invited guests answering with their token are never affected.
      const cap = await eventGuestCap(event);
      if (cap !== null) {
        const [{ n }] = await db
          .select({ n: sql<number>`count(*)::int` })
          .from(guests)
          .where(eq(guests.eventId, event.id));
        if (guestCapExceeded({ existing: n, adding: 1, cap, upgraded: false })) {
          return reply.code(409).send({ error: "guest_list_full" });
        }
      }

      const [created] = await db
        .insert(guests)
        .values({
          eventId: event.id,
          name: body.name.trim(),
          email,
          phone: body.phone?.trim() || null,
          ...extra,
          plusOnes,
          plusOneNames,
          dietaryNotes: event.collectDietary ? body.dietaryNotes ?? null : null,
          message: body.message ?? null,
          source: "public",
          respondedAt: now,
        })
        .returning();

      await db.insert(rsvpLog).values(rsvpLogValues(created.id, event.id, null, created));
      sendRsvpConfirmation(req, event, created, null);
      noteResponder(req, event, created, body.deviceId);

      // The new guest gets their own token back so they can return and amend
      // their answer — it is the only way an open-RSVP responder can edit.
      return reply.code(201).send({
        ok: true,
        status: created.rsvpStatus,
        waitlistReason: created.waitlistReason,
        plusOnes: created.plusOnes,
        plusOneNames: created.plusOneNames,
        name: created.name,
        email: created.email,
        inviteToken: created.inviteToken,
      });
    },
  );

  // --- calendar -------------------------------------------------------------
  app.get(
    "/public/events/:slug/calendar.ics",
    { schema: { params: slugParams } },
    async (req, reply) => {
      const { slug } = req.params as z.infer<typeof slugParams>;
      const row = await loadPublishedEvent(slug);
      if (!row) return reply.code(404).send({ error: "not_found" });

      const ics = buildIcs({
        ...row.event,
        url: `${env.WEB_ORIGIN}/e/${row.event.slug}`,
        organizerName: row.event.hostDisplayName ?? row.hostName,
      });

      return reply
        .header("content-type", "text/calendar; charset=utf-8")
        .header("content-disposition", `attachment; filename="${row.event.slug}.ics"`)
        .send(ics);
    },
  );

  // --- guestbook ------------------------------------------------------------
  app.get(
    "/public/events/:slug/guestbook",
    { schema: { params: slugParams } },
    async (req, reply) => {
      const { slug } = req.params as z.infer<typeof slugParams>;
      const row = await loadPublishedEvent(slug);
      if (!row) return reply.code(404).send({ error: "not_found" });
      if (!row.event.guestbookEnabled) return { posts: [] };

      const rows = await db
        .select({
          id: guestbookPosts.id,
          authorName: guestbookPosts.authorName,
          body: guestbookPosts.body,
          imageKey: guestbookPosts.imageKey,
          createdAt: guestbookPosts.createdAt,
        })
        .from(guestbookPosts)
        .where(and(eq(guestbookPosts.eventId, row.event.id), eq(guestbookPosts.status, "visible")))
        .orderBy(desc(guestbookPosts.createdAt))
        .limit(200);

      return {
        posts: await Promise.all(
          rows.map(async ({ imageKey, ...p }) => ({
            ...p,
            imageUrl: imageKey ? await presignDownload(imageKey) : null,
          })),
        ),
      };
    },
  );

  app.post(
    "/public/events/:slug/guestbook",
    {
      schema: {
        params: slugParams,
        body: z.object({
          token: z.string().uuid().optional(),
          authorName: z.string().min(1).max(120).optional(),
          body: z.string().max(2000).nullish(),
          imageKey: z.string().max(300).nullish(),
          // Optional contact address, so a host can reach someone who left a
          // message. Attendance is NOT collected here — the RSVP form owns
          // that, and asking twice produced two write paths into the same
          // guest data for no benefit.
          email: z.string().email().max(320).nullish(),
          "cf-turnstile-response": z.string().max(2048).optional(),
        }),
      },
    },
    async (req, reply) => {
      const { slug } = req.params as z.infer<typeof slugParams>;
      const body = req.body as {
        token?: string;
        authorName?: string;
        body?: string | null;
        imageKey?: string | null;
        email?: string | null;
        plusOnes?: number;
        plusOneNames?: string[];
        "cf-turnstile-response"?: string;
      };

      const row = await loadPublishedEvent(slug);
      if (!row) return reply.code(404).send({ error: "not_found" });
      if (!row.event.guestbookEnabled) return reply.code(403).send({ error: "guestbook_disabled" });

      // Bot gate the public post before any write (disabled when no secret set).
      if (!(await verifyTurnstile(body["cf-turnstile-response"], clientIp(req), "guestbook"))) {
        return reply.code(403).send({ error: "turnstile_failed" });
      }

      const event = row.event;
      let guest = await loadGuestByToken(event.id, body.token);
      const authorName = guest?.name ?? body.authorName?.trim();
      if (!authorName) return reply.code(400).send({ error: "author_name_required" });

      if (!body.body?.trim() && !body.imageKey) {
        return reply.code(400).send({ error: "empty_post" });
      }
      if (body.imageKey && !row.event.guestPhotosEnabled) {
        return reply.code(403).send({ error: "photos_disabled" });
      }
      // The key must be one this API minted for this event's guestbook prefix.
      // Without this a caller could attach any object in the bucket to their
      // post and have the API presign a read of it for everyone.
      if (body.imageKey && !body.imageKey.startsWith(`events/${row.event.id}/guestbook/`)) {
        return reply.code(400).send({ error: "invalid_image_key" });
      }

      const email = body.email?.trim().toLowerCase() || null;

      // If the poster came through their own link and the host has no address
      // for them, fill it in. Deliberately the only guest-record write this
      // route makes: it never changes an RSVP, never creates a guest, and never
      // overwrites an address already on file. Leaving a message is not
      // responding to an invitation.
      if (guest && email && !guest.email) {
        const [clash] = await db
          .select({ id: guests.id })
          .from(guests)
          .where(and(eq(guests.eventId, event.id), sql`lower(${guests.email}) = ${email}`))
          .limit(1);
        if (!clash) {
          await db
            .update(guests)
            .set({ email, updatedAt: new Date() })
            .where(eq(guests.id, guest.id));
        }
      }

      const [created] = await db
        .insert(guestbookPosts)
        .values({
          eventId: event.id,
          guestId: guest?.id ?? null,
          authorName,
          // Stored on the post, not as a new guest row. An anonymous
          // well-wisher isn't an invitee, and adding them to the guest list as
          // "pending" would both imply they were invited and skew the host's
          // response-rate figure.
          authorEmail: email,
          body: body.body?.trim() || null,
          imageKey: body.imageKey ?? null,
        })
        .returning({
          id: guestbookPosts.id,
          authorName: guestbookPosts.authorName,
          body: guestbookPosts.body,
          createdAt: guestbookPosts.createdAt,
        });

      return reply.code(201).send(created);
    },
  );

  // Presigned upload for a guest photo. Gated on the event allowing photos, so
  // an anonymous caller can't use a published invitation as free object
  // storage; the key is server-generated and scoped to the event's prefix.
  app.post(
    "/public/events/:slug/guestbook/presign-upload",
    {
      schema: {
        params: slugParams,
        body: z.object({ contentType: z.string().max(100) }),
      },
    },
    async (req, reply) => {
      const { slug } = req.params as z.infer<typeof slugParams>;
      const { contentType } = req.body as { contentType: string };

      const row = await loadPublishedEvent(slug);
      if (!row) return reply.code(404).send({ error: "not_found" });
      if (!row.event.guestbookEnabled || !row.event.guestPhotosEnabled) {
        return reply.code(403).send({ error: "photos_disabled" });
      }
      if (!isAllowedImageType(contentType)) {
        return reply.code(400).send({ error: "unsupported_content_type" });
      }

      const key = guestbookImageKey(row.event.id, extForType(contentType));
      return { key, uploadUrl: await presignUpload(key, contentType) };
    },
  );
}

// --- Cash gift (Stripe Connect destination charge) ---------------------------
// Slug only, published only, like every public route. The guest pays gift +
// card fee + our cut on Stripe Checkout; the host's Express account receives
// exactly the gift. Rules in lib/gifts/policy.ts.
export async function publicGiftRoutes(app: FastifyInstance) {
  app.post(
    "/public/events/:slug/gift",
    {
      schema: {
        params: slugParams,
        body: z.object({
          amountCents: z.number().int(),
          name: z.string().max(120).nullish(),
          message: z.string().max(500).nullish(),
        }),
      },
    },
    async (req, reply) => {
      const { slug } = req.params as z.infer<typeof slugParams>;
      const body = req.body as { amountCents: number; name?: string | null; message?: string | null };
      if (!giftPerIp(clientIp(req))) return reply.code(429).send({ error: "too_many_requests" });

      const row = await loadPublishedEvent(slug);
      if (!row) return reply.code(404).send({ error: "not_found" });
      const account = await eventAcceptsGifts(row.event);
      if (!account || !account.accountId) return reply.code(404).send({ error: "gifts_not_available" });

      const limits = limitsFrom(process.env);
      const problem = amountProblem(body.amountCents, limits);
      if (problem) return reply.code(400).send({ error: problem, minCents: limits.minCents, maxCents: limits.maxCents });

      // Per-event daily cap over gifts paid or still in checkout today (UTC).
      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const [today] = await db
        .select({ cents: sql<number>`coalesce(sum(${gifts.amountCents}), 0)::int` })
        .from(gifts)
        .where(
          and(
            eq(gifts.eventId, row.event.id),
            inArray(gifts.status, [...CAP_STATUSES]),
            sql`${gifts.createdAt} >= ${dayStart.toISOString()}`,
          ),
        );
      if (overDailyCap(today?.cents ?? 0, body.amountCents, limits)) {
        return reply.code(429).send({ error: "event_daily_cap" });
      }
      // Per-event all-time cap over the same statuses.
      const [allTime] = await db
        .select({ cents: sql<number>`coalesce(sum(${gifts.amountCents}), 0)::int` })
        .from(gifts)
        .where(and(eq(gifts.eventId, row.event.id), inArray(gifts.status, [...CAP_STATUSES])));
      if (overEventCap(allTime?.cents ?? 0, body.amountCents, limits)) {
        return reply.code(429).send({ error: "event_cap" });
      }

      const b = giftBreakdown(body.amountCents, feeConfigFrom(process.env));
      const [gift] = await db
        .insert(gifts)
        .values({
          eventId: row.event.id,
          hostId: row.event.hostId,
          guestName: cleanText(body.name, 120),
          guestMessage: cleanText(body.message, 500),
          amountCents: b.giftCents,
          platformFeeCents: b.platformCents,
          cardFeeCents: b.cardFeeCents,
          totalCents: b.totalCents,
          testMode: account.mode === "test",
          destinationAccount: account.accountId,
        })
        .returning({ id: gifts.id });

      const back = `${env.WEB_ORIGIN}/e/${row.event.slug}`;
      try {
        const session = await createGiftCheckout(account.mode, {
          giftId: gift.id,
          eventId: row.event.id,
          eventTitle: row.event.title,
          destination: account.accountId,
          giftCents: b.giftCents,
          feesCents: b.totalCents - b.giftCents,
          applicationFeeCents: b.applicationFeeCents,
          successUrl: `${back}?gift=thanks`,
          cancelUrl: `${back}?gift=cancelled`,
          testMode: account.mode === "test",
        });
        await db.update(gifts).set({ stripeSessionId: session.id, updatedAt: new Date() }).where(eq(gifts.id, gift.id));
        return { checkoutUrl: session.url, breakdown: b };
      } catch (err) {
        req.log.error({ err }, "gift checkout failed");
        await db.update(gifts).set({ status: "expired", updatedAt: new Date() }).where(eq(gifts.id, gift.id));
        return reply.code(502).send({ error: "checkout_failed" });
      }
    },
  );
}

// Small helper so the two RSVP paths can't drift on what gets logged.
function rsvpLogValues(
  guestId: string,
  eventId: string,
  previousStatus: string | null,
  updated: Guest,
) {
  return {
    guestId,
    eventId,
    previousStatus,
    newStatus: updated.rsvpStatus,
    plusOnes: updated.plusOnes,
  };
}
