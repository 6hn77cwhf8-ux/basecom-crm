import { eq, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { companies, companyAccess, companyNotes, users } from "../db/schema.js";
import { notifyLeadOrAdmin } from "../notifications/service.js";
import { leadsOf } from "../teams/service.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { visibleUserIds } from "../teams/service.js";

/**
 * Carteiras escondidas (decisão do Leonardo, 07/12/2026):
 *  - só o Administrador vê a base de dados inteira;
 *  - o comercial (incluindo o de rua) vê a sua carteira e as empresas sem carteira;
 *  - o Chefe de Equipa vê as carteiras da sua equipa e as empresas sem carteira;
 *  - a carteira de um colega fica escondida, mas se a empresa lhe ligou pode ver tudo.
 * 07/12/2026: «se o comercial viu uma vez, verá sempre» — a ficha fica aberta para sempre (tabela company_access);
 * o comercial dá tratamento e, se for preciso, submete o pedido ao Chefe de Equipa.
 */
export const FOREIGN_WALLET = "Esta empresa está na carteira de outro comercial.";


/** Condição SQL para listas e pesquisas: null = sem restrição (Administrador). */
export async function companyScope(db: Db, user: PublicUser): Promise<SQL | undefined> {
  const ids = await visibleUserIds(db, user);
  if (ids === null) return undefined;
  return sql`(${companies.ownerId} is null or ${companies.ownerId} in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}))`;
}

/**
 * Pode abrir a ficha? Sim, se é dele, da equipa (Chefe) ou sem carteira; ou se tem trabalho seu nessa empresa
 * (chamada recebida nas últimas horas, oportunidade ou tarefa aberta, a empresa que o Ligar lhe deu agora).
 */
export async function canOpenCompany(db: Db, user: PublicUser, companyId: string): Promise<boolean> {
  const ids = await visibleUserIds(db, user);
  if (ids === null) return true;
  const r = await db.execute(sql`select c.owner_id as "ownerId",
      exists (select 1 from company_access a where a.company_id = c.id and a.user_id = ${user.id}::uuid) as seen,
      exists (select 1 from incoming_calls i where i.user_id = ${user.id}::uuid
        and (i.company_id = c.id or i.number in (select cc.value from company_contacts cc where cc.company_id = c.id))) as called,
      exists (select 1 from opportunities o where o.company_id = c.id and o.owner_id = ${user.id}::uuid and o.closed_at is null) as opp,
      exists (select 1 from tasks t where t.company_id = c.id and t.assigned_to = ${user.id}::uuid and t.status = 'open') as task,
      exists (select 1 from campaign_entries e where e.company_id = c.id and e.locked_by = ${user.id}::uuid) as dialer
    from companies c where c.id = ${companyId}::uuid`);
  const row = r.rows[0] as { ownerId: string | null; seen: boolean; called: boolean; opp: boolean; task: boolean; dialer: boolean } | undefined;
  if (!row) return true; // empresa inexistente: o erro «não encontrada» vem a seguir
  if (!row.ownerId || ids.includes(row.ownerId)) return true;
  if (row.seen) return true;
  const why = row.called ? "chamada recebida" : row.opp ? "oportunidade" : row.task ? "tarefa" : row.dialer ? "Ligar" : null;
  if (!why) return false;
  // Viu uma vez, vê sempre.
  await db.insert(companyAccess).values({ companyId, userId: user.id, reason: why }).onConflictDoNothing();
  return true;
}

/**
 * «Submeter ao Chefe de Equipa» (07/12/2026): o comercial deu tratamento a um cliente da carteira de um colega e
 * passa o pedido ao Chefe de Equipa (sem equipa, ao Administrador). Fica a nota na ficha e o Chefe passa a ver a ficha.
 */
export async function submitToLead(db: Db, user: PublicUser, companyId: string, text: string) {
  await assertCanOpenCompany(db, user, companyId);
  const co = await db.query.companies.findFirst({ where: eq(companies.id, companyId) });
  if (!co) throw new AuthError(404, "Empresa não encontrada.");
  const owner = co.ownerId ? (await db.query.users.findFirst({ where: eq(users.id, co.ownerId) }))?.name ?? null : null;
  const t = text.trim();
  if (t.length < 5) throw new AuthError(400, "Descreva o pedido do cliente.");
  await db.insert(companyNotes).values({ companyId, kind: "note", userId: user.id, text: `Pedido submetido ao Chefe de Equipa${owner ? ` (carteira de ${owner})` : ""}: ${t}` });
  await notifyLeadOrAdmin(db, user.id, { kind: "wallet_request", companyId, text: `${user.name} submeteu um pedido de ${co.name}${owner ? ` (carteira de ${owner})` : ""}: ${t}` });
  const leads = await leadsOf(db, user.id);
  if (leads.length) await db.insert(companyAccess).values(leads.map((userId) => ({ companyId, userId, reason: "pedido submetido" }))).onConflictDoNothing();
  return { ok: true, to: leads.length ? "Chefe de Equipa" : "Administrador" };
}

export async function assertCanOpenCompany(db: Db, user: PublicUser, companyId: string) {
  if (!(await canOpenCompany(db, user, companyId))) throw new AuthError(403, FOREIGN_WALLET);
}
