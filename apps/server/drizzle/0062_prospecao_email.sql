CREATE TABLE "email_opt_outs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nif" text NOT NULL,
	"email" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_prospects" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"reserve_email" text,
	"email_valid" boolean,
	"send" boolean NOT NULL,
	"origin" text DEFAULT 'email_campaign' NOT NULL,
	"sequence" text NOT NULL,
	"state" text DEFAULT 'not_started' NOT NULL,
	"step" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "do_not_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "email_prospects" ADD CONSTRAINT "email_prospects_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_opt_outs_nif_email_idx" ON "email_opt_outs" USING btree ("nif","email");--> statement-breakpoint
CREATE INDEX "email_opt_outs_email_idx" ON "email_opt_outs" USING btree ("email");--> statement-breakpoint
CREATE INDEX "email_prospects_email_idx" ON "email_prospects" USING btree ("email");--> statement-breakpoint
CREATE INDEX "email_prospects_state_idx" ON "email_prospects" USING btree ("state","sequence");