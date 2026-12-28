ALTER TABLE "email_batch_items" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "email_batch_items" ADD COLUMN "contact_name" text;--> statement-breakpoint
ALTER TABLE "email_batches" ADD COLUMN "config_hash" text;--> statement-breakpoint
ALTER TABLE "email_batches" ADD COLUMN "approved_config" jsonb;--> statement-breakpoint
ALTER TABLE "email_prospects" ADD COLUMN "email_company_name" text;