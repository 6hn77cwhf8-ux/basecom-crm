ALTER TABLE "companies" ADD COLUMN "recontact_at" date;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "recontact_reason" text;--> statement-breakpoint
-- 10/12/2026: os recontactos já marcados como tarefa «Ligar» (recusa com data) passam para a fila «Recontactos».
UPDATE "companies" c SET "recontact_at" = (t."due_at" AT TIME ZONE 'Europe/Lisbon')::date,
  "recontact_reason" = coalesce(substring(t."description" from '«(.*)»'), CASE WHEN t."description" LIKE 'Refidelização%' THEN 'Fidelizado recentemente (NOS)' END, 'Recusa anterior')
FROM "tasks" t WHERE t."company_id" = c."id" AND t."status" = 'open' AND t."origin" = 'call' AND t."type" = 'Ligar' AND t."due_at" > now()
  AND (t."description" LIKE 'Primeiro contacto após «%' OR t."description" LIKE 'Refidelização:%');--> statement-breakpoint
UPDATE "tasks" SET "status" = 'cancelled', "done_at" = now() WHERE "status" = 'open' AND "origin" = 'call' AND "type" = 'Ligar' AND "due_at" > now()
  AND ("description" LIKE 'Primeiro contacto após «%' OR "description" LIKE 'Refidelização:%');--> statement-breakpoint
-- Recusas com prazo ainda por chegar (só ficavam livres para campanhas): também entram na fila nessa data.
UPDATE "companies" SET "recontact_at" = "campaign_eligible_from", "recontact_reason" = 'Recusa anterior'
WHERE "recontact_at" IS NULL AND "campaign_eligible_from" > current_date;
