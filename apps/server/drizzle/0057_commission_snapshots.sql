CREATE TABLE "commission_snapshots" (
	"cycle" text PRIMARY KEY NOT NULL,
	"frozen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"people" jsonb NOT NULL,
	"plan" jsonb NOT NULL,
	"field_plan" jsonb NOT NULL,
	"field_ids" jsonb NOT NULL
);
