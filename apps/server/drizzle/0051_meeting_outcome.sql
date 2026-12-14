ALTER TABLE "meetings" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "outcome_note" text;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "outcome_at" timestamp with time zone;