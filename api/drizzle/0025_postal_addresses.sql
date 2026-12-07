-- Printed cards, PR 1 (infra/plans/printed-cards.md): postal addresses.
-- Guest mailing address (all nullable), the host's own address (one row per
-- user), and the per-event "ask guests for a mailing address" switch.
-- Idempotent, like every migration here: a crash-looping re-run is a no-op.
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "address_line1" text;
--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "address_line2" text;
--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "city" text;
--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "region" text;
--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "postal_code" text;
--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "country" text;
--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "address_verified_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "address_deliverable" boolean;
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "ask_mailing_address" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "host_addresses" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"line1" text NOT NULL,
	"line2" text,
	"city" text NOT NULL,
	"region" text NOT NULL,
	"postal_code" text NOT NULL,
	"country" text DEFAULT 'US' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "host_addresses" ADD CONSTRAINT "host_addresses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
