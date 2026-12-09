-- Business cards (PRINTING.md "Business cards"): admins order 3PandaLabs'
-- own printed business cards through the print pipeline (Gelato, ship to one
-- address). A business-card order is a print_orders row with
--   source         'business_card' (no event, no greeting)
--   business_card  the card as printed: {name, title, company, email, phone,
--                  website, addressLine, template, logoKey}
--
-- Idempotent, like every migration here: a crash-looping re-run is a no-op.
ALTER TABLE "print_orders" ADD COLUMN IF NOT EXISTS "business_card" jsonb;
--> statement-breakpoint
ALTER TABLE "print_orders" DROP CONSTRAINT IF EXISTS "print_orders_source_check";
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_source_check" CHECK ("print_orders"."source" in ('event','greeting','business_card'));
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
