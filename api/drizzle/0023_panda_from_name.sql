-- The sender's own name, typed in the maker ("Your name", optional). Drives
-- the share email's subject and signs its body. Idempotent.
ALTER TABLE "panda_videos" ADD COLUMN IF NOT EXISTS "from_name" text;
