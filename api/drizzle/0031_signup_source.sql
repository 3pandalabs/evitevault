-- Where a sign-up came from (lib/attribution.ts): first-touch utm_* tags sent
-- with POST /auth/register. Null = direct / unknown. Idempotent.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "signup_source" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "signup_medium" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "signup_campaign" text;
