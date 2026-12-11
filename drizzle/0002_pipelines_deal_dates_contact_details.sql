-- Buyers / Sellers / NDAs pipelines, realtor deal dates, and profile detail fields.
ALTER TABLE "stages" ADD COLUMN IF NOT EXISTS "pipeline" text DEFAULT 'buyers' NOT NULL;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "price" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "earnest_money_due" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "mutual_acceptance" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "due_diligence" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "final_walkthrough" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "possession" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "agent_split" text;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "team_split" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "price" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "timeframe" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "financing" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "background" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "occupation" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "birthday" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "kids_names" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "pets" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "referred_by" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "referred_deals" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "google_photo_url" text;--> statement-breakpoint
UPDATE "stages" SET "label" = 'Showings' WHERE "label" = 'Showings / Listed' AND "pipeline" = 'buyers';--> statement-breakpoint
INSERT INTO "stages" ("label", "position", "probability", "kind", "hidden", "pipeline")
SELECT v.label, v.position, v.probability, v.kind::stage_kind, v.hidden, v.pipeline FROM (VALUES
  ('Listing appointment', 100, 0.2, 'open', false, 'sellers'),
  ('Signed listing', 101, 0.4, 'open', false, 'sellers'),
  ('Listed', 102, 0.5, 'open', false, 'sellers'),
  ('Conditional', 103, 0.75, 'open', false, 'sellers'),
  ('Pending', 104, 0.95, 'open', false, 'sellers'),
  ('Closed', 105, 1.0, 'won', false, 'sellers'),
  ('Expired', 106, 0, 'lost', true, 'sellers'),
  ('NDA sent', 200, 0.3, 'open', false, 'ndas'),
  ('NDA signed', 201, 0.6, 'open', false, 'ndas'),
  ('Closed', 202, 1.0, 'won', false, 'ndas'),
  ('Inactive', 203, 0, 'lost', true, 'ndas')
) AS v(label, position, probability, kind, hidden, pipeline)
WHERE NOT EXISTS (SELECT 1 FROM "stages" WHERE "pipeline" IN ('sellers', 'ndas'));
