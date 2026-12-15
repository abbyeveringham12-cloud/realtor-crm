-- Weekly backups to Google Drive (Admin > Backups).
CREATE TABLE IF NOT EXISTS "backups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trigger" text NOT NULL,
	"status" text NOT NULL,
	"file_name" text,
	"drive_file_id" text,
	"drive_link" text,
	"bytes" integer,
	"row_count" integer,
	"error" text,
	"user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "backups_started_at_idx" ON "backups" ("started_at");--> statement-breakpoint
ALTER TABLE "backups" ENABLE ROW LEVEL SECURITY;
