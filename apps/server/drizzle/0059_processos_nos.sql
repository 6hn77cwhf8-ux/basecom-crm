CREATE TABLE "nos_process_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"process" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid,
	"changes" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nos_process_records" (
	"process" text PRIMARY KEY NOT NULL,
	"nif" text,
	"fields" jsonb NOT NULL,
	"deals" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
ALTER TABLE "nos_process_history" ADD CONSTRAINT "nos_process_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nos_process_records" ADD CONSTRAINT "nos_process_records_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nos_process_history_process_idx" ON "nos_process_history" USING btree ("process","at");--> statement-breakpoint
CREATE INDEX "nos_process_records_nif_idx" ON "nos_process_records" USING btree ("nif");