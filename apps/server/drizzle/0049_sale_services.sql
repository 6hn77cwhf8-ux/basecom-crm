ALTER TABLE "sales" ADD COLUMN "services" jsonb;--> statement-breakpoint
-- 14/12/2026: o Ganha passa logo a venda registada. As oportunidades ganhas ainda «Por registar» passam já,
-- com uma linha por tipo (valor ponderado do Ganha) e sem serviços indicados.
INSERT INTO "sales" ("opportunity_id", "company_id", "owner_id", "wallet_kind", "nos_op", "created_by", "created_at")
SELECT o."id", o."company_id", o."owner_id", c."wallet_kind"::text, o."nos_op", coalesce(o."closed_by", o."owner_id"), coalesce(o."closed_at", now())
FROM "opportunities" o JOIN "companies" c ON c."id" = o."company_id"
WHERE o."stage" = 'won' AND o."sold_types" IS NOT NULL AND o."sold_types" <> '{}'::jsonb
  AND NOT EXISTS (SELECT 1 FROM "sales" s WHERE s."opportunity_id" = o."id");--> statement-breakpoint
INSERT INTO "sale_lines" ("sale_id", "kind", "product_id", "product_name", "quantity", "monthly", "contract_months", "value", "state", "created_at")
SELECT s."id", t.key, 'global', 'Valor global', 1, (t.value)::numeric, CASE WHEN c."loyalty_months" = 36 THEN 36 ELSE 24 END, (t.value)::numeric, 'sold', s."created_at"
FROM "sales" s JOIN "opportunities" o ON o."id" = s."opportunity_id" JOIN "companies" c ON c."id" = s."company_id", jsonb_each_text(o."sold_types") t
WHERE NOT EXISTS (SELECT 1 FROM "sale_lines" l WHERE l."sale_id" = s."id") AND (t.value)::numeric > 0;--> statement-breakpoint
INSERT INTO "sale_line_events" ("line_id", "to_state", "user_id", "note", "at")
SELECT l."id", 'sold', s."created_by", 'Registada automaticamente a partir do Ganha', l."created_at"
FROM "sale_lines" l JOIN "sales" s ON s."id" = l."sale_id"
WHERE l."product_id" = 'global' AND NOT EXISTS (SELECT 1 FROM "sale_line_events" e WHERE e."line_id" = l."id");--> statement-breakpoint
DELETE FROM "sales" s WHERE NOT EXISTS (SELECT 1 FROM "sale_lines" l WHERE l."sale_id" = s."id");
