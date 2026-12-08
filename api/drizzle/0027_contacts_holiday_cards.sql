-- Holiday cards (PRINTING.md "Holiday cards"): a host's personal address book,
-- and print orders that come from a greeting instead of an event.
--
--   contacts                  one row per person the host mails cards to.
--                             Host-only: returned to their owner, never by a
--                             public route. Deleted with the account.
--   print_orders.source       'event' (the invitation) or 'greeting' (holiday cards)
--   print_orders.event_id     now nullable: a greeting order has no event
--   print_orders.greeting_id  the greeting printed (set null if it is deleted:
--                             a paid order stays on record)
--   print_order_items.contact_id  the contact mailed (alongside guest_id; never both)
--
-- Idempotent, like every migration here: a crash-looping re-run is a no-op.
CREATE TABLE IF NOT EXISTS "contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"host_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"address_line1" text,
	"address_line2" text,
	"city" text,
	"region" text,
	"postal_code" text,
	"country" text DEFAULT 'US',
	"address_verified_at" timestamp with time zone,
	"address_deliverable" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "contacts" ADD CONSTRAINT "contacts_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_contacts_host" ON "contacts" USING btree ("host_id");
--> statement-breakpoint
-- The same person at the same ZIP once per host (case-insensitive name).
CREATE UNIQUE INDEX IF NOT EXISTS "uq_contacts_host_name_zip" ON "contacts" USING btree ("host_id", lower("name"), coalesce("postal_code", ''));
--> statement-breakpoint
ALTER TABLE "print_orders" ALTER COLUMN "event_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "print_orders" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'event' NOT NULL;
--> statement-breakpoint
ALTER TABLE "print_orders" ADD COLUMN IF NOT EXISTS "greeting_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_greeting_id_greetings_id_fk" FOREIGN KEY ("greeting_id") REFERENCES "public"."greetings"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_source_check" CHECK ("print_orders"."source" in ('event','greeting'));
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- An event order always has its event (the event cascade-deletes its orders).
DO $$ BEGIN
 ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_event_source_check" CHECK ("print_orders"."source" <> 'event' or "print_orders"."event_id" is not null);
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_print_orders_greeting" ON "print_orders" USING btree ("greeting_id");
--> statement-breakpoint
ALTER TABLE "print_order_items" ADD COLUMN IF NOT EXISTS "contact_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "print_order_items" ADD CONSTRAINT "print_order_items_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- A piece is for a guest or a contact, never both (both null once the person
-- is deleted: the snapshot stays).
DO $$ BEGIN
 ALTER TABLE "print_order_items" ADD CONSTRAINT "print_order_items_one_person_check" CHECK ("print_order_items"."guest_id" is null or "print_order_items"."contact_id" is null);
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_print_order_items_order_contact" ON "print_order_items" USING btree ("order_id","contact_id") WHERE "print_order_items"."contact_id" is not null;
