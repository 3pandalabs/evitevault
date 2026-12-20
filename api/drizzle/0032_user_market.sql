-- Which market an account is in (lib/market): ISO-2, from the sign-up
-- country (CF-IPCountry, only IN maps to IN), editable on the account page.
-- IN = free only (no paid features). Existing accounts are US. Idempotent.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "market" text DEFAULT 'US' NOT NULL;
--> statement-breakpoint
UPDATE "users" SET "market" = 'US' WHERE "market" IS NULL OR "market" = '';
