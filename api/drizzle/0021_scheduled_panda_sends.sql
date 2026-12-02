-- "Send later" grows beyond greetings: a scheduled_sends row can now carry a
-- panda video instead. Exactly one of greeting_id / panda_video_id is set
-- (enforced in code — the routes only ever insert one). Idempotent.
ALTER TABLE "scheduled_sends" ALTER COLUMN "greeting_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "scheduled_sends" ADD COLUMN IF NOT EXISTS "panda_video_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
    ALTER TABLE "scheduled_sends" ADD CONSTRAINT "scheduled_sends_panda_video_id_panda_videos_id_fk"
        FOREIGN KEY ("panda_video_id") REFERENCES "public"."panda_videos"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
