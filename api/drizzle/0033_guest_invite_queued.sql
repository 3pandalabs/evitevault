-- Simple flow R3: guests can be added to a DRAFT event and are never contacted
-- until the host presses Send. invite_queued_at marks guests a host send
-- included; the pending-invitations job only finishes those. Idempotent.
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "invite_queued_at" timestamp with time zone;
--> statement-breakpoint
-- Keep today's leftovers: guests on live events the job would have picked up.
UPDATE "guests" g SET "invite_queued_at" = now()
  FROM "events" e
  WHERE e."id" = g."event_id" AND e."status" = 'published'
    AND g."email" IS NOT NULL AND g."invited_at" IS NULL AND g."invite_queued_at" IS NULL;
