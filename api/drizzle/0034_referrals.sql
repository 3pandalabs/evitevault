-- Referral tracking + re-engagement nudges (lib/referrals). All columns are
-- nullable or defaulted, so existing rows need no backfill. Idempotent.
--
-- users.ref_code / ref_tagged_at: the ambassador code a sign-up came with,
-- set once by POST /auth/register and never changed or set later.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ref_code" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ref_tagged_at" timestamp with time zone;
--> statement-breakpoint
-- Fraud flag (same_device | ip_burst | no_real_guests): flagged users never count as qualified.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ref_flag" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ref_flag_reason" text;
--> statement-breakpoint
-- Salted hashes only: the random device id from the browser, and the IPv4 /24
-- or IPv6 /48 of the sign-up. Neither the id nor the address is stored.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "device_hash" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "signup_net_hash" text;
--> statement-breakpoint
-- Activation (first event created or first RSVP to someone else's invite), set once.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "activated_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "activated_via" text;
--> statement-breakpoint
-- Last authenticated request (written at most once a UTC day), and the first
-- one on day 23..37 after a referred sign-up.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_seen_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ref_returned_at" timestamp with time zone;
--> statement-breakpoint
-- In-app nudge ("Planning your next party?").
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nudged_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nudge_dismissed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nudge_converted_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_users_ref_code" ON "users" ("ref_code") WHERE "ref_code" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_users_device_hash" ON "users" ("device_hash") WHERE "device_hash" IS NOT NULL;
--> statement-breakpoint
-- Who answered an RSVP, for the "no_real_guests" check: the salted device-id
-- hash from the guest page, and the signed-in account if the browser had one.
-- A side table rather than guests columns so no host guest route (which
-- returns whole guest rows) can ever show them. One row per guest.
CREATE TABLE IF NOT EXISTS "guest_responders" (
  "guest_id" uuid PRIMARY KEY NOT NULL,
  "event_id" uuid NOT NULL,
  "device_hash" text,
  "responder_user_id" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "guest_responders" ADD CONSTRAINT "guest_responders_guest_id_guests_id_fk"
    FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "guest_responders" ADD CONSTRAINT "guest_responders_event_id_events_id_fk"
    FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "guest_responders" ADD CONSTRAINT "guest_responders_responder_user_id_users_id_fk"
    FOREIGN KEY ("responder_user_id") REFERENCES "public"."users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_guest_responders_event" ON "guest_responders" ("event_id");
