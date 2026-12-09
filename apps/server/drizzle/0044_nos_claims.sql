ALTER TABLE "nos_cb_lines" ADD COLUMN "claim_status" text;--> statement-breakpoint
ALTER TABLE "nos_cb_lines" ADD COLUMN "claim_note" text;--> statement-breakpoint
ALTER TABLE "nos_cb_lines" ADD COLUMN "claim_resolved_at" timestamp with time zone;