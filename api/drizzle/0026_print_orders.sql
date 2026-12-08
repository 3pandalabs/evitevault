-- Printed cards, PR 4 (infra/plans/printed-cards.md): print orders.
-- One row per checkout in print_orders; one row per guest (mail to guests,
-- Lob postcards) in print_order_items. Addresses are SNAPSHOTS copied at
-- checkout: a guest editing their address later never changes what was paid
-- for. Idempotent, like every migration here: a crash-looping re-run is a no-op.
CREATE TABLE IF NOT EXISTS "print_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"host_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"delivery_mode" text NOT NULL,
	"product" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_cents" integer NOT NULL,
	"retail_cents" integer NOT NULL,
	"charge_cents" integer NOT NULL,
	"provider_cost_cents" integer,
	"currency" text DEFAULT 'usd' NOT NULL,
	"status" text DEFAULT 'pending_payment' NOT NULL,
	"send_date" date NOT NULL,
	"back_message" text,
	"ship_to" jsonb,
	"shipment_method_uid" text,
	"stripe_session_id" text,
	"stripe_payment_intent_id" text,
	"test_mode" boolean DEFAULT false NOT NULL,
	"front_key" text,
	"back_key" text,
	"provider_order_id" text,
	"tracking_url" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"last_error" text,
	"refund_needed" boolean DEFAULT false NOT NULL,
	"notified" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"paid_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "print_orders_stripe_session_id_unique" UNIQUE("stripe_session_id"),
	CONSTRAINT "print_orders_provider_check" CHECK ("print_orders"."provider" in ('lob','gelato')),
	CONSTRAINT "print_orders_mode_check" CHECK ("print_orders"."delivery_mode" in ('mail_to_guests','ship_to_host')),
	CONSTRAINT "print_orders_status_check" CHECK ("print_orders"."status" in ('pending_payment','paid','submitting','submitted','printed','shipped','delivered','failed','cancelled','returned','refund_needed')),
	CONSTRAINT "print_orders_quantity_check" CHECK ("print_orders"."quantity" > 0),
	CONSTRAINT "print_orders_ship_to_check" CHECK ("print_orders"."delivery_mode" <> 'ship_to_host' or "print_orders"."ship_to" is not null)
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_print_orders_event" ON "print_orders" USING btree ("event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_print_orders_status" ON "print_orders" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_print_orders_provider_order" ON "print_orders" USING btree ("provider_order_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "print_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"guest_id" uuid,
	"name" text NOT NULL,
	"line1" text NOT NULL,
	"line2" text,
	"city" text NOT NULL,
	"region" text NOT NULL,
	"postal_code" text NOT NULL,
	"country" text DEFAULT 'US' NOT NULL,
	"provider_piece_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"tracking_url" text,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "print_order_items_status_check" CHECK ("print_order_items"."status" in ('pending','submitted','printed','shipped','delivered','failed','cancelled','returned'))
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "print_order_items" ADD CONSTRAINT "print_order_items_order_id_print_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."print_orders"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "print_order_items" ADD CONSTRAINT "print_order_items_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_print_order_items_order" ON "print_order_items" USING btree ("order_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_print_order_items_order_guest" ON "print_order_items" USING btree ("order_id","guest_id") WHERE "print_order_items"."guest_id" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_print_order_items_piece" ON "print_order_items" USING btree ("provider_piece_id") WHERE "print_order_items"."provider_piece_id" is not null;
