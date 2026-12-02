-- Panda video greetings: one row per exported MP4 (free edge-tts voiceover
-- over a panda clip). Idempotent, like every migration here — a crash-looping
-- re-run must be a no-op.
CREATE TABLE IF NOT EXISTS "panda_videos" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "host_id" uuid NOT NULL,
    "video_key" text NOT NULL,
    "category" text NOT NULL,
    "clip" text NOT NULL,
    "voice" text NOT NULL,
    "speak_text" text NOT NULL,
    "card_text" text,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "panda_videos_video_key_unique" UNIQUE("video_key")
);
--> statement-breakpoint
DO $$ BEGIN
    ALTER TABLE "panda_videos" ADD CONSTRAINT "panda_videos_host_id_users_id_fk"
        FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_panda_videos_host" ON "panda_videos" ("host_id", "created_at");
