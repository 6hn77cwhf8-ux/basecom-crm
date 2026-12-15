CREATE TABLE "backoffice_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"line_id" uuid,
	"company_id" uuid NOT NULL,
	"process" text,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"user_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "backoffice_feedback" ADD CONSTRAINT "backoffice_feedback_line_id_sale_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."sale_lines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backoffice_feedback" ADD CONSTRAINT "backoffice_feedback_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backoffice_feedback" ADD CONSTRAINT "backoffice_feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "backoffice_feedback_line_idx" ON "backoffice_feedback" USING btree ("line_id");--> statement-breakpoint
CREATE INDEX "backoffice_feedback_company_idx" ON "backoffice_feedback" USING btree ("company_id");--> statement-breakpoint
-- 15/12/2026 (Leonardo): o feedback da NOS sai do histórico da empresa e passa para o feedback do backoffice.
CREATE TEMP TABLE nos_notes AS
SELECT n.id, n.company_id, n.user_id, n."at", n.text,
  CASE WHEN n.text LIKE 'Comentário da NOS%' THEN 'comment'
       WHEN n.text LIKE 'Pendência da NOS resolvida%' THEN 'pendency_resolved'
       WHEN n.text LIKE 'Pendência aberta na linha%' THEN 'pendency_open'
       ELSE 'state' END AS kind,
  substring(n.text from '[Pp]rocesso ([A-Z]*[0-9][A-Za-z0-9-]*)') AS process
FROM company_notes n
WHERE n.text LIKE 'Comentário da NOS · processo%'
   OR n.text LIKE 'Pendência da NOS resolvida na linha%'
   OR n.text ~ '^Pendência aberta na linha .*: (Pendente na NOS|NOS indica cancelado)'
   OR (n.text LIKE 'Linha %' AND n.text LIKE '%· importação NOS, processo %');
--> statement-breakpoint
INSERT INTO backoffice_feedback (line_id, company_id, process, kind, text, user_id, "at")
SELECT (SELECT l.id FROM sale_lines l JOIN sales s ON s.id = l.sale_id
          WHERE s.company_id = x.company_id AND l.nos_process IS NOT NULL AND (x.process IS NULL OR l.nos_process = x.process)
          ORDER BY l.created_at LIMIT 1),
  x.company_id, x.process, x.kind, x.text, x.user_id, x."at"
FROM nos_notes x;
--> statement-breakpoint
DELETE FROM company_notes WHERE id IN (SELECT id FROM nos_notes);
--> statement-breakpoint
DROP TABLE nos_notes;
