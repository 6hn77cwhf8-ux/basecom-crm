CREATE TABLE "commission_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"cb_line_id" uuid,
	"sale_line_id" uuid,
	"nif" text NOT NULL,
	"company_name" text,
	"kind" text,
	"type" text,
	"origin_cycle" text NOT NULL,
	"pay_cycle" text NOT NULL,
	"cycle_total" numeric(12, 2) NOT NULL,
	"cycle_points" numeric(12, 2) NOT NULL,
	"lost_points" numeric(12, 2) NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commission_adjustments" ADD CONSTRAINT "commission_adjustments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_adjustments" ADD CONSTRAINT "commission_adjustments_cb_line_id_nos_cb_lines_id_fk" FOREIGN KEY ("cb_line_id") REFERENCES "public"."nos_cb_lines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_adjustments" ADD CONSTRAINT "commission_adjustments_sale_line_id_sale_lines_id_fk" FOREIGN KEY ("sale_line_id") REFERENCES "public"."sale_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commission_adjustments_user_idx" ON "commission_adjustments" USING btree ("user_id","pay_cycle");