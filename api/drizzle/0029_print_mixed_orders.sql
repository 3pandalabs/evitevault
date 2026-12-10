-- Mixed print orders (PRINTING.md "One order, a choice per person"): in ONE
-- checkout the host mails postcards to the people set to "Mail it" (Lob) AND
-- has a box of cards shipped to themselves to hand out (Gelato).
--
-- A mixed order is two print_orders rows paid by one Stripe Checkout:
--   the order  the Lob postcards (mode mail_to_guests, one item per person),
--              holding the Stripe session; its id is the one the host sees
--   its part   the Gelato packs (mode ship_to_host, quantity = cards, ship_to
--              = the host), with parent_order_id = the order's id and no
--              Stripe session of its own
-- Each row keeps its own status, attempts, idempotency key and provider
-- webhooks, so the order job and webhooks handle each part exactly as a
-- single-mode order. Orders without a part (every row before this migration)
-- are unchanged.
--
-- Idempotent, like every migration here: a crash-looping re-run is a no-op.
ALTER TABLE "print_orders" ADD COLUMN IF NOT EXISTS "parent_order_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_parent_order_id_print_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."print_orders"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- At most one part per order.
CREATE UNIQUE INDEX IF NOT EXISTS "uq_print_orders_parent" ON "print_orders" USING btree ("parent_order_id") WHERE "print_orders"."parent_order_id" is not null;
--> statement-breakpoint
-- A part is paid through its order's checkout, never its own.
DO $$ BEGIN
 ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_part_no_session_check" CHECK ("print_orders"."parent_order_id" is null or "print_orders"."stripe_session_id" is null);
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
