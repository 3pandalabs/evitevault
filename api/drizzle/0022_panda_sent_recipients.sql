-- Who a panda video has been emailed to, accumulated like a greeting card's
-- sent_recipients. Idempotent.
ALTER TABLE "panda_videos" ADD COLUMN IF NOT EXISTS "sent_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL;
