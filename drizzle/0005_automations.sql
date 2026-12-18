-- Templates > Automations: when a deal moves into a stage, add a task or send an email or text.
CREATE TABLE IF NOT EXISTS "automations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"active" boolean DEFAULT true NOT NULL,
	"stage_id" uuid REFERENCES "public"."stages"("id") ON DELETE cascade,
	"deal_id" uuid REFERENCES "public"."deals"("id") ON DELETE cascade,
	"action" text DEFAULT 'task' NOT NULL,
	"template_id" uuid REFERENCES "public"."templates"("id") ON DELETE set null,
	"subject" text,
	"body" text,
	"task_type" text DEFAULT 'todo' NOT NULL,
	"priority" text DEFAULT 'medium' NOT NULL,
	"due_days" integer DEFAULT 0 NOT NULL,
	"due_time" text DEFAULT '09:00' NOT NULL,
	"calendar" text,
	"created_by" uuid REFERENCES "public"."users"("id") ON DELETE set null,
	"armed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "automation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"automation_id" uuid NOT NULL REFERENCES "public"."automations"("id") ON DELETE cascade,
	"deal_id" uuid NOT NULL REFERENCES "public"."deals"("id") ON DELETE cascade,
	"stage_id" uuid NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"detail" text,
	"activity_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "automation_runs_once_idx" ON "automation_runs" USING btree ("automation_id","deal_id","stage_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "automation_runs_at_idx" ON "automation_runs" USING btree ("at");--> statement-breakpoint
-- Supabase: Row Level Security on (the app connects as the database owner, so it is unaffected).
ALTER TABLE "automations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "automation_runs" ENABLE ROW LEVEL SECURITY;
