import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { auditLog } from "../db/schema.js";
import { AuthError } from "../auth/service.js";
import { enqueueLeads } from "../dialer/service.js";
import { commitBase, previewBase, uploadBase, type SheetAction } from "./base.js";

/**
 * «Carregar Excel» do Carregador de leads (08/12/2026, decisão do Administrador):
 * - exatamente o mesmo ficheiro da importação de empresas (mesmas colunas e mapeamento);
 * - só cria empresas novas: as que já existem no CRM não são alteradas;
 * - entram sem carteira (só o Administrador atribui/transfere carteiras);
 * - ficam logo disponíveis no Ligar, à frente das outras (fila «Leads novos», 16/12/2026), e também nas campanhas ativas onde encaixem;
 * - o Carregador só recebe contagens: nunca vê dados das empresas que já existiam.
 * O lote aparece no ecrã de Importação do Administrador, que o pode anular.
 */
export async function importLeads(db: Db, userId: string, fileName: string, data: Buffer) {
  const up = await uploadBase(db, userId, fileName, data);
  // Folhas: as mesmas por omissão da importação (NC e NN); se o ficheiro não as tiver, todas as folhas com NIF.
  let chosen = up.sheets.filter((sh) => sh.action === "import" && sh.rows > 0);
  if (!chosen.length) chosen = up.sheets.filter((sh) => sh.rows > 0 && sh.headers.some((h) => up.mapping[h] === "nif"));
  if (!chosen.length) throw new AuthError(400, "O ficheiro não tem nenhuma folha com a coluna NIF. Use o mesmo modelo da importação de empresas.");
  const sheets: Record<string, SheetAction> = Object.fromEntries(up.sheets.map((sh) => [sh.name, chosen.includes(sh) ? "import" : "skip"]));
  await previewBase(db, userId, up.id, { sheets, mapping: up.mapping, limit: null });
  // Sem carteira, mesmo que o ficheiro indique Comercial Responsável.
  await db.execute(sql`update import_rows set data = data || '{"ownerId": null, "ownerLabel": "sem carteira"}'::jsonb
    where batch_id = ${up.id} and data ? 'ownerId'`);
  const counts = await db.execute(sql`select result, count(*)::int as n from import_rows where batch_id = ${up.id} group by result`);
  const by = Object.fromEntries((counts.rows as { result: string; n: number }[]).map((r) => [r.result, r.n]));
  const r = await commitBase(db, userId, up.id, { onlyNew: true });
  const result = {
    number: r.number,
    created: r.created,
    existed: (by.update ?? 0) + (by.blocked ?? 0),
    notImported: (by.rejected ?? 0) + (by.review ?? 0),
    toCheck: (by.nif_to_verify ?? 0) + (by.duplicate_review ?? 0),
    inCampaigns: r.inCampaigns,
  };
  await db.insert(auditLog).values({ userId, action: "importacao_leads", entity: "import_batch", entityId: up.id, details: `Lote ${r.number} (Carregador de leads): ${result.created} novas, ${result.existed} já existiam, ${result.notImported} não entraram` });
  // 16/12/2026: entram logo no Ligar, com prioridade (fila «Leads novos»), mesmo sem campanha ativa onde encaixem.
  await enqueueLeads(db, userId);
  return result;
}
