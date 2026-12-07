-- Paid upgrades, Phase 1 (lib/upgrades): one row per purchase. Idempotent,
-- like every migration here: a crash-looping re-run must be a no-op.
CREATE TABLE IF NOT EXISTS "entitlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"host_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"event_id" uuid,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone,
	"stripe_session_id" text,
	"stripe_payment_intent" text,
	"amount_cents" integer NOT NULL,
	"test_mode" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entitlements_stripe_session_id_unique" UNIQUE("stripe_session_id"),
	CONSTRAINT "entitlements_kind_check" CHECK ("entitlements"."kind" in ('festival_pack','event_upgrade','yearly')),
	CONSTRAINT "entitlements_status_check" CHECK ("entitlements"."status" in ('pending','active','refunded')),
	CONSTRAINT "entitlements_event_check" CHECK ("entitlements"."kind" <> 'event_upgrade' or "entitlements"."event_id" is not null)
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_entitlements_host" ON "entitlements" USING btree ("host_id","status");
