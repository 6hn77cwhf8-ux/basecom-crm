-- 15/12/2026 (decisão do Leonardo): venda toda apagada = «a venda não existiu». As oportunidades Ganhas cuja venda foi
-- apagada (nota «Linha de venda apagada … a venda ficou sem linhas») e que voltaram a «Por registar» são anuladas.
INSERT INTO "company_notes" ("company_id", "kind", "text")
SELECT o."company_id", 'note', 'Oportunidade ganha anulada: a venda tinha sido apagada (a venda não existiu)' || COALESCE(' · OP ' || o."nos_op", '')
FROM "opportunities" o
WHERE o."stage" = 'won'
  AND NOT EXISTS (SELECT 1 FROM "sales" s WHERE s."opportunity_id" = o."id")
  AND EXISTS (SELECT 1 FROM "company_notes" n WHERE n."company_id" = o."company_id" AND n."text" LIKE 'Linha de venda apagada:%a venda ficou sem linhas%' AND n."at" >= o."closed_at");
--> statement-breakpoint
DELETE FROM "opportunities" o
WHERE o."stage" = 'won'
  AND NOT EXISTS (SELECT 1 FROM "sales" s WHERE s."opportunity_id" = o."id")
  AND EXISTS (SELECT 1 FROM "company_notes" n WHERE n."company_id" = o."company_id" AND n."text" LIKE 'Linha de venda apagada:%a venda ficou sem linhas%' AND n."at" >= o."closed_at");
