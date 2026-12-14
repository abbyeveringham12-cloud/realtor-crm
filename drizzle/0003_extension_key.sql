-- Chrome extension key (Settings > Gmail): SHA-256 of the key the Gmail tracker extension sends.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "extension_key_hash" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_extension_key_hash_idx" ON "users" ("extension_key_hash");
