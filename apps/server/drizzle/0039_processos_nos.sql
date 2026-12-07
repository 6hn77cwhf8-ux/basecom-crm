ALTER TABLE "sale_lines" ADD COLUMN "nos_process" text;--> statement-breakpoint
CREATE INDEX "sale_lines_nos_process_idx" ON "sale_lines" USING btree ("nos_process");