CREATE TABLE "nos_cb_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"cycle" text NOT NULL,
	"row" integer NOT NULL,
	"nif" text NOT NULL,
	"company_id" uuid,
	"name" text,
	"dc" text,
	"movement" text NOT NULL,
	"kind" text,
	"percent" numeric(6, 4),
	"origin_cycle" text,
	"monthly_before" numeric(12, 2),
	"monthly_now" numeric(12, 2),
	"reduction" numeric(12, 2),
	"type" text,
	"multiple" numeric(8, 4),
	"amount" numeric(12, 2),
	"check_status" text NOT NULL,
	"check_messages" jsonb NOT NULL,
	"earned" numeric(12, 2),
	"returned" numeric(12, 2)
);
--> statement-breakpoint
CREATE TABLE "nos_run_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" serial NOT NULL,
	"cycle" text NOT NULL,
	"file_name" text NOT NULL,
	"file_sha256" text NOT NULL,
	"file_data" "bytea" NOT NULL,
	"provisional" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'committed' NOT NULL,
	"summary" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reverted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "nos_run_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"cycle" text NOT NULL,
	"row" integer NOT NULL,
	"nif" text NOT NULL,
	"company_id" uuid,
	"name" text,
	"dc" text,
	"movement" text NOT NULL,
	"kind" text,
	"revenue_start" numeric(12, 2),
	"revenue_end" numeric(12, 2),
	"revenue_net" numeric(12, 2),
	"weighted" numeric(12, 2),
	"permanence_end" numeric(8, 2),
	"permanence_factor" numeric(8, 4),
	"client_value" numeric(12, 2),
	"not_paid" boolean DEFAULT false NOT NULL,
	"multiple" numeric(8, 4),
	"commission" numeric(12, 2),
	"sale_line_id" uuid,
	"previous_value" numeric(12, 2),
	"created_opportunity_id" uuid,
	"created_company" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "nos_cb_lines" ADD CONSTRAINT "nos_cb_lines_import_id_nos_run_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."nos_run_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nos_cb_lines" ADD CONSTRAINT "nos_cb_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nos_run_imports" ADD CONSTRAINT "nos_run_imports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nos_run_lines" ADD CONSTRAINT "nos_run_lines_import_id_nos_run_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."nos_run_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nos_run_lines" ADD CONSTRAINT "nos_run_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nos_run_lines" ADD CONSTRAINT "nos_run_lines_sale_line_id_sale_lines_id_fk" FOREIGN KEY ("sale_line_id") REFERENCES "public"."sale_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nos_cb_lines_origin_idx" ON "nos_cb_lines" USING btree ("nif","origin_cycle");--> statement-breakpoint
CREATE INDEX "nos_cb_lines_import_idx" ON "nos_cb_lines" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "nos_run_lines_nif_idx" ON "nos_run_lines" USING btree ("nif","cycle");--> statement-breakpoint
CREATE INDEX "nos_run_lines_import_idx" ON "nos_run_lines" USING btree ("import_id");