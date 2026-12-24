import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  type AnyPgColumn,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Enum-ish columns are `text` + a CHECK constraint rather than pgEnum, matching
// the RentVault schema. Adding a value to a pgEnum needs its own migration and
// can't run inside a transaction with other DDL; a CHECK is a one-line ALTER.

// ---------------------------------------------------------------------------
// Identity — hosts/organizers only. Guests are never users: they are rows in
// `guests`, authenticated (such as it is) by an unguessable invite token.
// ---------------------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    displayName: text("display_name"),
    // "admin" sees the internal ops dashboard (all events, platform analytics);
    // "host" only ever sees their own rows.
    role: text("role").notNull().default("host"),

    // --- Admin tools (migration 0011, lib/testMode; same model as AdVault) ---
    // An admin with this on is treated EXACTLY like a host in host flows
    // (paid video invites at the 50-cent test price, tagged test_mode=1), and
    // email to guests is suppressed except to the admin's own address.
    // Meaningless on a non-admin. Admin pages keep reading the real role.
    testAsHost: boolean("test_as_host").notNull().default(false),
    // A TEST HOST an admin created and switches into: non-null = always test
    // mode, *.invalid email, random password (login refused). Deleted with
    // its admin.
    testOwnerId: uuid("test_owner_id").references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    // 3PandaLabs' own account (e.g. inviting people to our own events). Real
    // prices and real email; only excluded from customer counts and revenue.
    isInternal: boolean("is_internal").notNull().default(false),
    internalLabel: text("internal_label"),
    // An ordinary sign-up that is really ours (Play reviewer login, QA): works
    // exactly like a host, only excluded from customer counts and revenue.
    markedTest: boolean("marked_test").notNull().default(false),

    // --- Where the sign-up came from (migration 0031, lib/attribution.ts) ---
    // First-touch utm_source / utm_medium / utm_campaign from the link that
    // brought the browser to the site (kept in the browser for 30 days and
    // sent with POST /auth/register). Null = direct / unknown. Admin
    // "Marketing" counts real sign-ups per source.
    signupSource: text("signup_source"),
    signupMedium: text("signup_medium"),
    signupCampaign: text("signup_campaign"),

    // --- Market (migration 0032, lib/market) ---
    // ISO-2, from the sign-up country (CF-IPCountry; only IN maps to IN),
    // editable on the account page (PATCH /auth/me, US | IN). IN = free only:
    // every paid access check answers "off" for an IN event owner.
    market: text("market").notNull().default("US"),

    // --- Referrals + nudges (migration 0034, lib/referrals) ---
    // Ambassador code the sign-up came with: set once at POST /auth/register,
    // never changed or set later. Users never get a reward for it.
    refCode: text("ref_code"),
    refTaggedAt: timestamp("ref_tagged_at", { withTimezone: true }),
    // Fraud flag (same_device | ip_burst | no_real_guests); flagged = never qualified.
    refFlag: boolean("ref_flag").notNull().default(false),
    refFlagReason: text("ref_flag_reason"),
    // Salted hashes only (lib/referrals hashDevice / hashNetwork).
    deviceHash: text("device_hash"),
    signupNetHash: text("signup_net_hash"),
    // First event created or first RSVP to someone else's invite; set once.
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    activatedVia: text("activated_via"),
    // Last authenticated request (at most one write per UTC day), and the
    // first one on day 23..37 after a referred sign-up.
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    refReturnedAt: timestamp("ref_returned_at", { withTimezone: true }),
    // In-app "make a new invite" nudge.
    nudgedAt: timestamp("nudged_at", { withTimezone: true }),
    nudgeDismissedAt: timestamp("nudge_dismissed_at", { withTimezone: true }),
    nudgeConvertedAt: timestamp("nudge_converted_at", { withTimezone: true }),

    // --- Cash gifts (migration 0012, lib/gifts) ---
    // The host's Stripe Express connected account, one per Stripe mode: live
    // for real hosts, test for an admin in test mode / a test host (test-mode
    // gifts never touch live money). Status mirrors the Stripe account
    // (lib/gifts/policy.ts accountStatus), refreshed by account.updated and on
    // page load.
    stripeAccountId: text("stripe_account_id"),
    stripeAccountStatus: text("stripe_account_status"),
    stripeTestAccountId: text("stripe_test_account_id"),
    stripeTestAccountStatus: text("stripe_test_account_status"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("users_role_check", sql`${t.role} in ('host','admin')`),
    index("idx_users_test_owner").on(t.testOwnerId),
  ],
);

// Revocable refresh tokens. Only the bcrypt hash is stored, so a DB leak alone
// doesn't yield usable tokens. Token format is `${sessionId}.${secret}` — see
// auth/jwt.ts for why the id is carried in the token.
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    refreshTokenHash: text("refresh_token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_sessions_user").on(t.userId)],
);

// Only the hash is stored, exactly as for refresh tokens: a leaked database
// dump must not hand the reader a working reset link for every account that
// has one outstanding. `usedAt` makes a token single-use — without it, anyone
// who later reads the email (a shared inbox, a forwarded thread) could reset
// the password again inside the validity window.
export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_password_reset_user").on(t.userId)],
);

// ---------------------------------------------------------------------------
// Templates — the preset invitation designs a host starts from.
// ---------------------------------------------------------------------------

// `theme` shape (validated by lib/theme.ts, stored as jsonb so a new design
// knob doesn't need a migration):
//   { palette: { bg, surface, text, muted, accent, accentText },
//     fonts:   { heading, body },
//     layout:  "classic" | "poster" | "minimal" | "photo" }
export const eventTemplates = pgTable(
  "event_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Stable human key ("garden-party") used by seeds and the web picker, so
    // re-seeding is idempotent and templates can be referenced in code.
    key: text("key").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category").notNull().default("general"),
    // Editorial tag, not a technical one — every card can be given motion
    // regardless (lib/card/motion.ts picks a default per cover art), this
    // marks the templates curated to be shown off animated, so the picker
    // can filter to them per category. Set in db/seed.ts; false by default.
    animated: boolean("animated").notNull().default(false),
    theme: jsonb("theme").notNull(),
    previewImageKey: text("preview_image_key"),
    // System templates ship with the product and are visible to every host.
    // A host-authored template (createdBy set) is visible only to its author.
    isSystem: boolean("is_system").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_event_templates_created_by").on(t.createdBy),
    check(
      "event_templates_ownership_check",
      sql`(${t.isSystem} and ${t.createdBy} is null) or (not ${t.isSystem} and ${t.createdBy} is not null)`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    // PUBLIC identifier, used in /e/:slug. Defaults to a random UUID rendered
    // as text: unguessable, so possession of the link is what grants access.
    // A host may set a custom slug, but the CHECK below keeps it long enough
    // that the URL space stays impractical to enumerate. Never derive this
    // from the title — a guessable slug leaks every unlisted invitation.
    slug: text("slug")
      .notNull()
      .unique()
      .default(sql`gen_random_uuid()::text`),

    title: text("title").notNull(),
    description: text("description"),
    hostDisplayName: text("host_display_name"),

    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    // IANA zone (e.g. "Asia/Kolkata"). Stored alongside the absolute timestamps
    // because an invitation must render in the event's local time for every
    // guest, not in each guest's browser zone.
    timezone: text("timezone").notNull().default("UTC"),

    locationName: text("location_name"),
    locationAddress: text("location_address"),
    locationMapUrl: text("location_map_url"),

    coverImageKey: text("cover_image_key"),
    // The flattened invitation card the host exported from the designer: the
    // link-preview image, and the file they send to WhatsApp. Derived entirely
    // from this row plus `theme_overrides.card`, so it is safe to drop and
    // re-render; null simply means they never opened the designer.
    cardImageKey: text("card_image_key"),
    // Fingerprint of the event fields the card was drawn from, written when the
    // image is. Stale when it no longer matches the row — see lib/cardSource.ts
    // for why this exists rather than a comparison against updated_at.
    cardSourceHash: text("card_source_hash"),
    templateId: uuid("template_id").references(() => eventTemplates.id, { onDelete: "set null" }),
    // Per-event overrides merged over the template's theme. Same shape,
    // every key optional.
    themeOverrides: jsonb("theme_overrides"),

    status: text("status").notNull().default("draft"),

    // RSVP configuration
    rsvpDeadline: timestamp("rsvp_deadline", { withTimezone: true }),
    allowPlusOnes: boolean("allow_plus_ones").notNull().default(true),
    maxPlusOnes: integer("max_plus_ones").notNull().default(2),
    capacity: integer("capacity"),
    collectDietary: boolean("collect_dietary").notNull().default(false),
    // Open RSVP: anyone holding the slug may respond, creating a guest row.
    // Off means only holders of an invite token can respond.
    allowPublicRsvp: boolean("allow_public_rsvp").notNull().default(true),

    // Guest-facing feature switches
    guestbookEnabled: boolean("guestbook_enabled").notNull().default(true),
    guestPhotosEnabled: boolean("guest_photos_enabled").notNull().default(true),
    // Whether the public page lists who else is attending.
    showGuestList: boolean("show_guest_list").notNull().default(false),

    // Where the photos live afterwards — a Google Photos shared album in
    // practice, but any http(s) album link works (iCloud, Drive, a folder on
    // someone's own site).
    //
    // Deliberately a link the host pastes rather than a Google Photos API
    // integration. Since 2025 that API only lets an application touch media it
    // uploaded itself, so an album RsvpVault created would sit empty beside the
    // one the host is actually filling from their phone — and it would cost an
    // OAuth consent screen, Google verification and a stored refresh token per
    // host to get there. Creating a shared album is three taps in Google
    // Photos; what this product adds is getting the link to everyone who came.
    photoAlbumUrl: text("photo_album_url"),

    // When the host last looked at this event's responses. Everything with a
    // later responded_at counts as new to them.
    //
    // A single column on events rather than its own table: an event has exactly
    // one host, so there is no per-viewer dimension to model. Null means never
    // looked, so every response so far is new — which is the right answer for a
    // host opening an event for the first time.
    responsesSeenAt: timestamp("responses_seen_at", { withTimezone: true }),

    // Cash gifts (migration 0012): the host's per-event switch, up to four
    // suggested amounts (whole-dollar cents) and an optional note to guests.
    giftsEnabled: boolean("gifts_enabled").notNull().default(false),
    giftSuggestedCents: jsonb("gift_suggested_cents"),
    giftMessage: text("gift_message"),

    // --- Free host features (migration 0017) ---
    // Day-before reminder email to guests who said yes (and, optionally,
    // maybe). Default on; jobs/reminders.ts, lib/features/reminders.ts.
    remindersEnabled: boolean("reminders_enabled").notNull().default(true),
    reminderIncludeMaybe: boolean("reminder_include_maybe").notNull().default(false),
    // [{ label, url }] (http(s) only, max 5) and one playlist link.
    registryLinks: jsonb("registry_links").$type<{ label: string; url: string }[]>(),
    playlistUrl: text("playlist_url"),
    // { venmo?, cashapp?, paypal? } handles; the guest page builds the deep
    // links (lib/features/chipIn.ts). No money touches us.
    chipIn: jsonb("chip_in").$type<{ venmo?: string | null; cashapp?: string | null; paypal?: string | null }>(),
    // Every "going" waits for the host's OK (lib/features/rsvpRules.ts).
    approvalRequired: boolean("approval_required").notNull().default(false),
    // At capacity: a "going" joins the waitlist instead of being refused.
    waitlistEnabled: boolean("waitlist_enabled").notNull().default(true),
    // Host-defined questions (lib/features/questions.ts).
    rsvpQuestions: jsonb("rsvp_questions"),
    potluckEnabled: boolean("potluck_enabled").notNull().default(false),
    // null = no poll; 'open' = guests vote; 'closed' = a date was picked.
    datePollStatus: text("date_poll_status"),
    datePollClosedAt: timestamp("date_poll_closed_at", { withTimezone: true }),
    // Shared photo album stored by us (album_photos), distinct from the
    // pasted photoAlbumUrl link above.
    albumEnabled: boolean("album_enabled").notNull().default(false),
    albumGuestUploads: boolean("album_guest_uploads").notNull().default(true),
    // Printed cards (migration 0025): the RSVP form asks guests for a mailing
    // address. Off by default; the address is optional for the guest.
    askMailingAddress: boolean("ask_mailing_address").notNull().default(false),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_events_host").on(t.hostId),
    index("idx_events_starts_at").on(t.startsAt),
    check("events_status_check", sql`${t.status} in ('draft','published','cancelled','archived')`),
    check("events_slug_length_check", sql`length(${t.slug}) >= 12`),
    check("events_max_plus_ones_check", sql`${t.maxPlusOnes} >= 0`),
    check("events_capacity_check", sql`${t.capacity} is null or ${t.capacity} > 0`),
    check("events_ends_after_starts_check", sql`${t.endsAt} is null or ${t.endsAt} >= ${t.startsAt}`),
  ],
);

// ---------------------------------------------------------------------------
// Guests (invitations). One row per invited person per event; also the RSVP
// record, because a guest has exactly one current response and history lives
// in `rsvp_log`.
// ---------------------------------------------------------------------------

export const guests = pgTable(
  "guests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    // The guest's personal credential: /e/:slug?t=:inviteToken. Possession
    // proves nothing about identity, only that the host sent them the link —
    // which is exactly the trust level a paper invitation carries.
    inviteToken: uuid("invite_token").notNull().unique().defaultRandom(),

    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),

    rsvpStatus: text("rsvp_status").notNull().default("pending"),
    // Additional people the guest is bringing; total headcount is 1 + plusOnes
    // when attending. Kept separate from a "party size" so the host can see who
    // the named invitee is versus how many they added.
    plusOnes: integer("plus_ones").notNull().default(0),
    // Names of those additional people, in order. jsonb rather than its own
    // table: they are not invitees in their own right — no invite token, no
    // RSVP, no login — so a row per person would imply a lifecycle they don't
    // have. A host needs them for place cards and a door list, nothing more.
    // May be shorter than plusOnes when a guest doesn't know yet who they're
    // bringing; the count is authoritative for headcount, not the array length.
    plusOneNames: jsonb("plus_one_names").$type<string[]>(),
    dietaryNotes: text("dietary_notes"),
    // Free-text message from guest to host, shown in the RSVP list, not public.
    message: text("message"),

    // How this guest came to exist: "invited" (host added them),
    // "public" (self-registered through an open RSVP link).
    source: text("source").notNull().default("invited"),

    invitedAt: timestamp("invited_at", { withTimezone: true }),
    // Set when a HOST send included this guest (migration 0033). The pending-
    // invitations job only finishes queued guests; a guest saved on a draft or
    // from the Guests step is never emailed until the host presses Send.
    inviteQueuedAt: timestamp("invite_queued_at", { withTimezone: true }),
    firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    respondedAt: timestamp("responded_at", { withTimezone: true }),

    // --- Free host features (migration 0017) ---
    // Set from the send result of the day-before reminder: never twice.
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    // Answers to the event's custom questions: { [questionId]: string }.
    answers: jsonb("answers").$type<Record<string, string>>(),
    // Approval / waitlist: null = not involved; 'pending' while waitlisted.
    approvalStatus: text("approval_status"),
    // Why they are waitlisted: 'capacity' | 'approval'.
    waitlistReason: text("waitlist_reason"),
    approvalNotifiedAt: timestamp("approval_notified_at", { withTimezone: true }),

    // --- Mailing address (migration 0025, printed cards) ---
    // Host-only: returned by the host guest routes and the CSV export, NEVER
    // by a public route (toPublicEvent does not read them). Used only to mail
    // a card the host orders. country is ISO-2; null until an address is set.
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    region: text("region"),
    postalCode: text("postal_code"),
    country: text("country"),
    // Set by the address check (a later PR); cleared whenever the address changes.
    addressVerifiedAt: timestamp("address_verified_at", { withTimezone: true }),
    addressDeliverable: boolean("address_deliverable"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_guests_event").on(t.eventId),
    index("idx_guests_event_status").on(t.eventId, t.rsvpStatus),
    // One invitation per email per event. Partial so multiple email-less
    // guests (name-only, invited by hand) can coexist. lower() so
    // "A@b.com" can't be added twice — enforced in the DB rather than only in
    // the route, since bulk import and single-add are separate code paths.
    uniqueIndex("uq_guests_event_email")
      .on(t.eventId, sql`lower(${t.email})`)
      .where(sql`${t.email} is not null`),
    check("guests_rsvp_status_check", sql`${t.rsvpStatus} in ('pending','attending','declined','maybe','waitlisted')`),
    check("guests_source_check", sql`${t.source} in ('invited','public')`),
    check("guests_plus_ones_check", sql`${t.plusOnes} >= 0`),
  ],
);

// Append-only audit of RSVP changes. A guest who flips attending → declined the
// night before matters to a host planning catering, and the current-state
// column alone can't tell them that happened.
export const rsvpLog = pgTable(
  "rsvp_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guestId: uuid("guest_id")
      .notNull()
      .references(() => guests.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    previousStatus: text("previous_status"),
    newStatus: text("new_status").notNull(),
    plusOnes: integer("plus_ones").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_rsvp_log_event").on(t.eventId, t.createdAt)],
);

// ---------------------------------------------------------------------------
// Guestbook — the public comment/photo wall on an invitation.
// ---------------------------------------------------------------------------

export const guestbookPosts = pgTable(
  "guestbook_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    // Null when an anonymous visitor posted through an open RSVP event.
    guestId: uuid("guest_id").references(() => guests.id, { onDelete: "set null" }),
    // Denormalised so a post keeps its byline if the guest row is deleted.
    authorName: text("author_name").notNull(),
    // Optional contact address for whoever left the message. Kept here rather
    // than creating a guest row: an anonymous well-wisher is not an invitee,
    // and adding them to the guest list as "pending" would imply they were
    // invited and skew the host's response-rate figure. Never returned by the
    // public read — only the host's moderation view sees it.
    authorEmail: text("author_email"),
    body: text("body"),
    // R2 object key for an attached photo — never a URL. The API mints a
    // short-lived presigned GET when rendering, so an object can't be hotlinked
    // or survive the post being hidden.
    imageKey: text("image_key"),
    // Hosts moderate rather than delete, so a hidden post can be restored and
    // the guest isn't told their message vanished.
    status: text("status").notNull().default("visible"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_guestbook_event").on(t.eventId, t.createdAt),
    check("guestbook_posts_status_check", sql`${t.status} in ('visible','hidden')`),
    // A post with neither text nor a photo is noise.
    check(
      "guestbook_posts_content_check",
      sql`${t.body} is not null or ${t.imageKey} is not null`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Announcements — host-to-guest broadcasts after the invitation goes out.
// ---------------------------------------------------------------------------

export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    // Which slice of the guest list it went to, so "resend to no-shows" is
    // reconstructable later.
    audience: text("audience").notNull().default("all"),
    recipientCount: integer("recipient_count").notNull().default(0),
    // Null until the send actually completes; a row exists first so a partial
    // send is visible rather than silently lost.
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_announcements_event").on(t.eventId, t.createdAt),
    check(
      "announcements_audience_check",
      sql`${t.audience} in ('all','attending','pending','maybe','declined')`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Analytics — invitation page views, for the host's "X views, Y% responded".
// ---------------------------------------------------------------------------

// One row per view, not a counter, so the dashboard can chart views over time
// and distinguish "150 views from 12 people" from "150 people looked once".
// No IP or user agent is stored: `visitorHash` is a salted hash of IP + UA,
// which is enough to dedupe a refresh without retaining anything identifying.
export const eventViews = pgTable(
  "event_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    guestId: uuid("guest_id").references(() => guests.id, { onDelete: "set null" }),
    visitorHash: text("visitor_hash").notNull(),
    viewedAt: timestamp("viewed_at", { withTimezone: true }).notNull().defaultNow(),
    // viewedAt truncated to the hour, written by the app rather than computed
    // in the index: date_trunc() over timestamptz depends on the session
    // TimeZone, so it is STABLE, not IMMUTABLE, and Postgres refuses it in an
    // index expression. The unique below then collapses a refresh-happy
    // visitor into one row per hour (insert uses onConflictDoNothing).
    viewedHour: timestamp("viewed_hour", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("idx_event_views_event").on(t.eventId, t.viewedAt),
    unique("uq_event_views_hourly").on(t.eventId, t.visitorHash, t.viewedHour),
  ],
);

// ---------------------------------------------------------------------------
// Greetings — a designed card with a message and nothing else. Same host, same
// template/theme machinery as events, but no public page, no timing, no
// location, no RSVP and no guests. A greeting is something a host makes and
// keeps (and exports as an image to send); it has no slug because nothing
// fetches it anonymously. Deliberately its own table rather than a `kind`
// column on `events`: every event feature — slug, status, RSVP config, the
// guest/announcement/view children — would be dead weight on a greeting row,
// and every "events but only the real ones" query would have to remember to
// filter it out.
// ---------------------------------------------------------------------------

export const greetings = pgTable(
  "greetings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    title: text("title").notNull(),
    message: text("message"),
    hostDisplayName: text("host_display_name"),

    // The occasion this card is for — thanksgiving, christmas, birthday,
    // thank-you, and so on. Free text (not a CHECK) so a host is never blocked
    // from labelling a greeting the product didn't anticipate; the form offers
    // a known set and the list groups/filters by whatever is stored. Null means
    // untagged.
    occasion: text("occasion"),

    // Same design model as events: a chosen template plus per-greeting
    // overrides merged over its theme. See lib/theme.ts.
    templateId: uuid("template_id").references(() => eventTemplates.id, { onDelete: "set null" }),
    themeOverrides: jsonb("theme_overrides"),

    // R2 object key for the host's uploaded photo (greetings/<id>/photo/...),
    // never a URL — the API mints a short-lived read URL on GET. Null = the
    // greeting shows its design's cover artwork instead. Persisting the photo
    // is what lets a saved greeting reopen with it still in place.
    photoKey: text("photo_key"),

    // Who this greeting has been emailed to, accumulated across every send.
    // Greetings have no guests table, so the record lives here as a plain list
    // — one entry per address, deduped by lowercased email, with the time of
    // the most recent send to it. The host sees it on the edit screen and it
    // grows as they send the card on to more people.
    sentRecipients: jsonb("sent_recipients")
      .$type<{ email: string; name: string | null; sentAt: string }[]>()
      .notNull()
      .default([]),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_greetings_host").on(t.hostId)],
);

// ---------------------------------------------------------------------------
// Scheduled sends — a greeting email queued to go out at a future time
// ("Send later"). A greeting send is otherwise stateless (the card is rendered
// in the browser and inlined on the spot), so scheduling means storing what to
// send: the recipient list, the send options, and the rendered card image in
// R2. The in-container interval job (jobs/scheduledSends.ts) dispatches rows
// whose time has come, the same single-container pattern as pendingInvitations.
// ---------------------------------------------------------------------------

export const scheduledSends = pgTable(
  "scheduled_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Exactly one of these two is set (the routes only ever insert one):
    // a greeting card send, or a panda video send (migration 0021).
    greetingId: uuid("greeting_id").references(() => greetings.id, { onDelete: "cascade" }),
    pandaVideoId: uuid("panda_video_id").references(() => pandaVideos.id, { onDelete: "cascade" }),

    recipients: jsonb("recipients").$type<{ email: string; name: string | null }[]>().notNull(),
    // Overrides for the email; null falls back to the greeting's own title/message
    // at send time, exactly like the immediate send.
    subject: text("subject"),
    message: text("message"),

    // The rendered card, frozen at schedule time: an R2 key under the greeting's
    // own prefix (greetings/<id>/scheduled/...) and its mime type. Null = a
    // text-only greeting. The image is stored, not re-rendered, because
    // rendering only happens in the browser.
    imageKey: text("image_key"),
    imageType: text("image_type"),

    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    // pending → sending → sent | failed; or canceled before it runs.
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_scheduled_sends_due").on(t.status, t.scheduledAt)],
);

// ---------------------------------------------------------------------------
// Video invites — a PAID add-on to an event (lib/videoInvites). One row per
// order. The lifecycle and every rule about it live in
// lib/videoInvites/policy.ts; `status` only reaches `paid` through the
// verified Stripe webhook, and only a `paid` row is ever generated.
// ---------------------------------------------------------------------------

export const videoInvites = pgTable(
  "video_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    tier: text("tier").notNull(),
    occasion: text("occasion").notNull(),
    // Pro: exactly what the voice reads (already cleaned,
    // lib/videoInvites/policy.ts). Simple: the text lines joined with " · ",
    // kept only so lists and ops have something readable.
    script: text("script").notNull(),
    // Simple only: the lines drawn on the template clip
    // ({kicker, headline, when, where}, cleaned). Null for Pro.
    textLines: jsonb("text_lines"),
    // Simple only (migration 0013): which of the occasion's 5 template clips
    // (clip-<occasion>-<n>.mp4), the narrator's "message to read out" (null =
    // no voice), and who spoke it ('google' | 'fal'; null = no voice made).
    variant: integer("variant"),
    narration: text("narration"),
    voiceProvider: text("voice_provider"),
    // Pro only: the host's photo, under events/<eventId>/video-photo/.
    photoKey: text("photo_key"),
    // Pro only: the consent tick, with the exact sentence shown.
    attestedAt: timestamp("attested_at", { withTimezone: true }),
    attestationText: text("attestation_text"),

    status: text("status").notNull().default("pending_payment"),
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull().default("usd"),
    stripeSessionId: text("stripe_session_id").unique(),
    stripePaymentIntent: text("stripe_payment_intent"),
    paidAt: timestamp("paid_at", { withTimezone: true }),

    attempts: integer("attempts").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    // events/<eventId>/video/<uuid>.mp4 once ready.
    videoKey: text("video_key"),
    // Which provider made it: 'vertex' (Google Omni) or 'fal'. Null until ready.
    provider: text("provider"),
    // Internal only, never returned to the host.
    error: text("error"),
    // A paid order that could not be delivered. Ops refunds it in Stripe and
    // sets status = 'refunded'. Counted in /metrics so it can't be forgotten.
    refundNeeded: boolean("refund_needed").notNull().default(false),
    // Made by an admin in test mode or a test host: charged the 50-cent test
    // price, tagged test_mode=1 at Stripe, excluded from revenue.
    testMode: boolean("test_mode").notNull().default(false),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_video_invites_event").on(t.eventId),
    index("idx_video_invites_status").on(t.status),
    check("video_invites_tier_check", sql`${t.tier} in ('simple','pro')`),
    check(
      "video_invites_status_check",
      sql`${t.status} in ('pending_payment','paid','generating','ready','failed','refunded','cancelled')`,
    ),
    check("video_invites_pro_photo_check", sql`${t.tier} <> 'pro' or (${t.photoKey} is not null and ${t.attestedAt} is not null)`),
  ],
);

export type VideoInvite = typeof videoInvites.$inferSelect;

// ---------------------------------------------------------------------------
// Cash gifts — a guest's money gift to the host with the RSVP (lib/gifts).
// Stripe Connect destination charge: the guest pays on the platform, Stripe
// moves `amount_cents` to the host's Express account. Amounts are never shown
// on the public page; only the host (and admins) see this table.
// ---------------------------------------------------------------------------

export const gifts = pgTable(
  "gifts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    guestName: text("guest_name"),
    guestMessage: text("guest_message"),
    // From Stripe Checkout (customer_details.email) once paid: where the receipt goes,
    // and the record a dispute needs. Never shown on a public page.
    guestEmail: text("guest_email"),

    // What the host receives, our cut, the card fee the guest covered, the total charged.
    amountCents: integer("amount_cents").notNull(),
    platformFeeCents: integer("platform_fee_cents").notNull(),
    cardFeeCents: integer("card_fee_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    currency: text("currency").notNull().default("usd"),

    status: text("status").notNull().default("pending"),
    // Made in Stripe TEST mode (the host was an admin in test mode or a test host).
    testMode: boolean("test_mode").notNull().default(false),
    destinationAccount: text("destination_account").notNull(),
    stripeSessionId: text("stripe_session_id").unique(),
    stripePaymentIntent: text("stripe_payment_intent"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    disputedAt: timestamp("disputed_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_gifts_event").on(t.eventId),
    index("idx_gifts_payment_intent").on(t.stripePaymentIntent),
    check(
      "gifts_status_check",
      sql`${t.status} in ('pending','paid','expired','refunded','disputed','dispute_lost')`,
    ),
    check("gifts_amount_check", sql`${t.amountCents} > 0 and ${t.totalCents} >= ${t.amountCents}`),
  ],
);

export type Gift = typeof gifts.$inferSelect;

// ---------------------------------------------------------------------------
// Free host features (migration 0017). Everything below cascades with its
// event. Pure rules in lib/features/*.ts (tested); routes in routes/extras.ts
// (host) and routes/publicExtras.ts (guest, slug + invite token only).
// ---------------------------------------------------------------------------

// A co-host manages the event and its guests, but cannot delete it, transfer
// it, manage other co-hosts, or touch paid features (lib/features/cohosts.ts).
export const eventCohosts = pgTable(
  "event_cohosts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    // Null until accepted by a signed-in account whose email matches.
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    inviteToken: uuid("invite_token").notNull().unique().defaultRandom(),
    status: text("status").notNull().default("invited"),
    invitedAt: timestamp("invited_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_event_cohosts_email").on(t.eventId, sql`lower(${t.email})`),
    index("idx_event_cohosts_user").on(t.userId),
    check("event_cohosts_status_check", sql`${t.status} in ('invited','accepted')`),
  ],
);

export const potluckItems = pgTable(
  "potluck_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    note: text("note"),
    quantity: integer("quantity").notNull().default(1),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_potluck_items_event").on(t.eventId),
    check("potluck_items_quantity_check", sql`${t.quantity} between 1 and 100`),
  ],
);

export const potluckClaims = pgTable(
  "potluck_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => potluckItems.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    guestId: uuid("guest_id")
      .notNull()
      .references(() => guests.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_potluck_claims_item_guest").on(t.itemId, t.guestId),
    index("idx_potluck_claims_event").on(t.eventId),
    check("potluck_claims_quantity_check", sql`${t.quantity} >= 1`),
  ],
);

export const datePollOptions = pgTable(
  "date_poll_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_date_poll_options_event").on(t.eventId)],
);

export const datePollVotes = pgTable(
  "date_poll_votes",
  {
    optionId: uuid("option_id")
      .notNull()
      .references(() => datePollOptions.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    guestId: uuid("guest_id")
      .notNull()
      .references(() => guests.id, { onDelete: "cascade" }),
    answer: text("answer").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "date_poll_votes_pk", columns: [t.optionId, t.guestId] }),
    index("idx_date_poll_votes_event").on(t.eventId),
    check("date_poll_votes_answer_check", sql`${t.answer} in ('yes','maybe','no')`),
  ],
);

// Photos stored in R2 under events/<id>/album/. Only people holding the
// invitation link see them (presigned, 10-minute URLs).
export const albumPhotos = pgTable(
  "album_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    imageKey: text("image_key").notNull().unique(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    guestId: uuid("guest_id").references(() => guests.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    uploaderName: text("uploader_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_album_photos_event").on(t.eventId, t.createdAt)],
);

// Panda video greetings (migration 0020, lib/pandaVoice/*): one row per
// exported MP4, written after the export succeeds. The row is what makes the
// public /p/<id> link work (the id is the only credential — random uuid, same
// boundary as event slugs), counts the free daily cap, and lets account
// deletion find the host's objects (video_key = panda-videos/<hostId>/<id>.mp4).
export const pandaVideos = pgTable(
  "panda_videos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    videoKey: text("video_key").notNull().unique(),
    category: text("category").notNull(),
    clip: text("clip").notNull(),
    voice: text("voice").notNull(),
    speakText: text("speak_text").notNull(),
    cardText: text("card_text"),
    // The sender's own name ("Your name" in the maker, optional, migration
    // 0023): drives the share email's subject and signs its body.
    fromName: text("from_name"),
    // Who this video has been emailed to, accumulated across sends like a
    // greeting card's list (migration 0022; lib/greetingRecipients.ts merge).
    sentRecipients: jsonb("sent_recipients")
      .$type<{ email: string; name: string | null; sentAt: string }[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_panda_videos_host").on(t.hostId, t.createdAt)],
);

export type EventCohost = typeof eventCohosts.$inferSelect;
export type PotluckItem = typeof potluckItems.$inferSelect;
export type AlbumPhoto = typeof albumPhotos.$inferSelect;

export type User = typeof users.$inferSelect;
export type Event = typeof events.$inferSelect;
export type Greeting = typeof greetings.$inferSelect;
export type Guest = typeof guests.$inferSelect;
export type GuestbookPost = typeof guestbookPosts.$inferSelect;
export type EventTemplate = typeof eventTemplates.$inferSelect;
export type Announcement = typeof announcements.$inferSelect;

// ---------------------------------------------------------------------------
// Paid upgrades (migration 0024, lib/upgrades): what a host bought. A row is
// created `pending` with its Checkout session and only the signed Stripe
// webhook moves it to `active` (with its window). festival_pack = 60 days,
// yearly = 365 days (every event), event_upgrade = one event, no end date.
// Ops refunds in Stripe and sets the row `refunded`.
export const entitlements = pgTable(
  "entitlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    stripeSessionId: text("stripe_session_id").unique(),
    stripePaymentIntent: text("stripe_payment_intent"),
    amountCents: integer("amount_cents").notNull(),
    testMode: boolean("test_mode").notNull().default(false),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_entitlements_host").on(t.hostId, t.status),
    check("entitlements_kind_check", sql`${t.kind} in ('festival_pack','event_upgrade','yearly')`),
    check("entitlements_status_check", sql`${t.status} in ('pending','active','refunded')`),
    check("entitlements_event_check", sql`${t.kind} <> 'event_upgrade' or ${t.eventId} is not null`),
  ],
);

export type Entitlement = typeof entitlements.$inferSelect;

// ---------------------------------------------------------------------------
// Printed cards (migration 0025): the host's own postal address, one row per
// user. Where ship-to-host print orders go; never shown to guests.
export const hostAddresses = pgTable("host_addresses", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  line1: text("line1").notNull(),
  line2: text("line2"),
  city: text("city").notNull(),
  region: text("region").notNull(),
  postalCode: text("postal_code").notNull(),
  country: text("country").notNull().default("US"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type HostAddress = typeof hostAddresses.$inferSelect;

// ---------------------------------------------------------------------------
// Holiday cards (migration 0027): the host's personal address book. Host-only:
// returned to their owner by /me/contacts, never by a public route. The
// address is all blank or a complete US address (lib/print/address.ts).
export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    region: text("region"),
    postalCode: text("postal_code"),
    country: text("country").default("US"),
    addressVerifiedAt: timestamp("address_verified_at", { withTimezone: true }),
    addressDeliverable: boolean("address_deliverable"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_contacts_host").on(t.hostId),
    // The same person at the same ZIP once per host (lib/print/contacts.ts contactKey).
    uniqueIndex("uq_contacts_host_name_zip").on(t.hostId, sql`lower(${t.name})`, sql`coalesce(${t.postalCode}, '')`),
  ],
);

export type Contact = typeof contacts.$inferSelect;

// ---------------------------------------------------------------------------
// Printed cards (migration 0026, lib/print): one row per checkout, and one
// item per guest for mail-to-guests (a Lob postcard each). Addresses are
// snapshots copied at checkout. Nothing reaches a provider until the signed
// Stripe webhook moves an order from pending_payment to paid.
export const printOrders = pgTable(
  "print_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Null for a holiday-card order (source 'greeting', migration 0027).
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    // 'event' = the invitation printed for an event; 'greeting' = holiday
    // cards (a greeting mailed to the host's contacts). Migration 0027.
    source: text("source").notNull().default("event"),
    // The greeting printed (set null if it is deleted: a paid order stays).
    greetingId: uuid("greeting_id").references(() => greetings.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    deliveryMode: text("delivery_mode").notNull(),
    product: text("product").notNull(),
    quantity: integer("quantity").notNull(),
    unitCents: integer("unit_cents").notNull(),
    // What the order is worth at real prices (tax included)...
    retailCents: integer("retail_cents").notNull(),
    // ...and what Stripe charges: retail, or 50 cents in test mode.
    chargeCents: integer("charge_cents").notNull(),
    providerCostCents: integer("provider_cost_cents"),
    currency: text("currency").notNull().default("usd"),
    status: text("status").notNull().default("pending_payment"),
    // Lob: the postcards' send_date. Gelato: the day our job submits the order.
    sendDate: date("send_date", { mode: "string" }).notNull(),
    backMessage: text("back_message"),
    // Ship to host: the host's address at checkout ({ name, line1, ... }).
    shipTo: jsonb("ship_to").$type<PrintAddressSnapshot>(),
    shipmentMethodUid: text("shipment_method_uid"),
    // Business cards (source 'business_card', migration 0028): the card as printed.
    businessCard: jsonb("business_card").$type<BusinessCardSnapshot>(),
    // Mixed orders (migration 0029): the Gelato "cards to hand out myself"
    // part of an order whose postcards go by Lob. Set on the PART only; the
    // order (parent) holds the Stripe session and pays for both.
    parentOrderId: uuid("parent_order_id").references((): AnyPgColumn => printOrders.id, { onDelete: "cascade" }),
    stripeSessionId: text("stripe_session_id").unique(),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    testMode: boolean("test_mode").notNull().default(false),
    // events/<eventId>/print/<orderId>/front.pdf and back.pdf.
    frontKey: text("front_key"),
    backKey: text("back_key"),
    // Gelato: its order id. Lob orders keep one piece id per item instead.
    providerOrderId: text("provider_order_id"),
    trackingUrl: text("tracking_url"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    // Internal only, never returned to the host.
    lastError: text("last_error"),
    // Paid but not (fully) delivered: ops refunds it in Stripe.
    refundNeeded: boolean("refund_needed").notNull().default(false),
    // Host emails already sent ("confirmed", "submitted", "shipped", "problem").
    notified: jsonb("notified").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_print_orders_event").on(t.eventId),
    index("idx_print_orders_greeting").on(t.greetingId),
    check("print_orders_source_check", sql`${t.source} in ('event','greeting','business_card')`),
    check("print_orders_event_source_check", sql`${t.source} <> 'event' or ${t.eventId} is not null`),
    index("idx_print_orders_status").on(t.status),
    index("idx_print_orders_provider_order").on(t.providerOrderId),
    check("print_orders_provider_check", sql`${t.provider} in ('lob','gelato')`),
    check("print_orders_mode_check", sql`${t.deliveryMode} in ('mail_to_guests','ship_to_host')`),
    check(
      "print_orders_status_check",
      sql`${t.status} in ('pending_payment','paid','submitting','submitted','printed','shipped','delivered','failed','cancelled','returned','refund_needed')`,
    ),
    check("print_orders_quantity_check", sql`${t.quantity} > 0`),
    check("print_orders_ship_to_check", sql`${t.deliveryMode} <> 'ship_to_host' or ${t.shipTo} is not null`),
    uniqueIndex("uq_print_orders_parent")
      .on(t.parentOrderId)
      .where(sql`${t.parentOrderId} is not null`),
    check("print_orders_part_no_session_check", sql`${t.parentOrderId} is null or ${t.stripeSessionId} is null`),
  ],
);

export type PrintAddressSnapshot = {
  name: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  email?: string | null;
};

/** A business card as printed (print_orders.business_card, migration 0028). */
export type BusinessCardSnapshot = {
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  website: string;
  addressLine: string;
  /** A template name, or "upload" for a card the admin uploaded. */
  template: string;
  logoKey: string | null;
  /** "upload" = the admin's own files (the text fields are then empty). Missing = a template. */
  design?: "template" | "upload";
  /** R2 keys of the uploaded files: a front image or a 1-2 page PDF, and an optional back image. */
  uploadFrontKey?: string | null;
  uploadBackKey?: string | null;
};

export type PrintOrder = typeof printOrders.$inferSelect;

export const printOrderItems = pgTable(
  "print_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => printOrders.id, { onDelete: "cascade" }),
    // Set null if the guest is deleted later: the paid piece stays on record.
    guestId: uuid("guest_id").references(() => guests.id, { onDelete: "set null" }),
    // Holiday cards: the contact mailed (never together with guestId).
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    line1: text("line1").notNull(),
    line2: text("line2"),
    city: text("city").notNull(),
    region: text("region").notNull(),
    postalCode: text("postal_code").notNull(),
    country: text("country").notNull().default("US"),
    providerPieceId: text("provider_piece_id"),
    status: text("status").notNull().default("pending"),
    trackingUrl: text("tracking_url"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_print_order_items_order").on(t.orderId),
    uniqueIndex("uq_print_order_items_order_guest")
      .on(t.orderId, t.guestId)
      .where(sql`${t.guestId} is not null`),
    uniqueIndex("uq_print_order_items_order_contact")
      .on(t.orderId, t.contactId)
      .where(sql`${t.contactId} is not null`),
    check("print_order_items_one_person_check", sql`${t.guestId} is null or ${t.contactId} is null`),
    uniqueIndex("uq_print_order_items_piece")
      .on(t.providerPieceId)
      .where(sql`${t.providerPieceId} is not null`),
    check(
      "print_order_items_status_check",
      sql`${t.status} in ('pending','submitted','printed','shipped','delivered','failed','cancelled','returned')`,
    ),
  ],
);

export type PrintOrderItem = typeof printOrderItems.$inferSelect;

// ---------------------------------------------------------------------------
// Print "Save for later" (migration 0030, lib/print/drafts.ts): the host's
// unfinished choices on an event's or a greeting's print page, one row per
// host and page, so they can pick it up on any device. Opaque JSON for the
// web (validated there and size-capped here); deleted with the event or
// greeting, and with the account.
export const printDrafts = pgTable(
  "print_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // "event:<id>" or "greeting:<id>".
    target: text("target").notNull(),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    greetingId: uuid("greeting_id").references(() => greetings.id, { onDelete: "cascade" }),
    data: jsonb("data").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("uq_print_drafts_host_target").on(t.hostId, t.target)],
);

// Who answered an RSVP (migration 0034, lib/referrals "no_real_guests"): the
// salted device-id hash the guest page sent and the signed-in account, if the
// browser had one. A side table so the host guest routes, which return whole
// guest rows, can never show it. Read only by the referral flag sweep.
export const guestResponders = pgTable(
  "guest_responders",
  {
    guestId: uuid("guest_id")
      .primaryKey()
      .references(() => guests.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    deviceHash: text("device_hash"),
    responderUserId: uuid("responder_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_guest_responders_event").on(t.eventId)],
);
