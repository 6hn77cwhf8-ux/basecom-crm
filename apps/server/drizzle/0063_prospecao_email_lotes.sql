CREATE TABLE "email_batch_items" (
	"batch_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"signer_id" text NOT NULL,
	CONSTRAINT "email_batch_items_batch_id_company_id_pk" PRIMARY KEY("batch_id","company_id")
);
--> statement-breakpoint
CREATE TABLE "email_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" serial NOT NULL,
	"sequence" text NOT NULL,
	"district" text,
	"sector" text,
	"quantity" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"counts" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "email_prospects" ADD COLUMN "signer_id" text;--> statement-breakpoint
ALTER TABLE "email_batch_items" ADD CONSTRAINT "email_batch_items_batch_id_email_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."email_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_batch_items" ADD CONSTRAINT "email_batch_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_batches" ADD CONSTRAINT "email_batches_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_batches" ADD CONSTRAINT "email_batches_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_batch_items_company_idx" ON "email_batch_items" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "email_batches_status_idx" ON "email_batches" USING btree ("status");