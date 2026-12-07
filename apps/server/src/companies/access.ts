import { sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { companies } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { visibleUserIds } from "../teams/service.js";

/**
 * Carteiras escondidas (decisão do Leonardo, 07/12/2026):
 *  - só o Administrador vê a base de dados inteira;
 *  - o comercial (incluindo o de rua) vê a sua carteira e as empresas sem carteira;
 *  - o Chefe de Equipa vê as carteiras da sua equipa e as empresas sem carteira;
 *  - a carteira de um colega fica escondida, mas se a empresa lhe ligou pode ver tudo.
 */
export const FOREIGN_WALLET = "Esta empresa está na carteira de outro comercial.";

/** Horas, depois de uma chamada recebida, em que a ficha da empresa do colega continua aberta. */
export const INCOMING_ACCESS_HOURS = 24;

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
      exists (select 1 from incoming_calls i where i.user_id = ${user.id}::uuid and i.ringing_at > now() - make_interval(hours => ${INCOMING_ACCESS_HOURS}::int)
        and (i.company_id = c.id or i.number in (select cc.value from company_contacts cc where cc.company_id = c.id))) as called,
      exists (select 1 from opportunities o where o.company_id = c.id and o.owner_id = ${user.id}::uuid and o.closed_at is null) as opp,
      exists (select 1 from tasks t where t.company_id = c.id and t.assigned_to = ${user.id}::uuid and t.status = 'open') as task,
      exists (select 1 from campaign_entries e where e.company_id = c.id and e.locked_by = ${user.id}::uuid) as dialer
    from companies c where c.id = ${companyId}::uuid`);
  const row = r.rows[0] as { ownerId: string | null; called: boolean; opp: boolean; task: boolean; dialer: boolean } | undefined;
  if (!row) return true; // empresa inexistente: o erro «não encontrada» vem a seguir
  if (!row.ownerId || ids.includes(row.ownerId)) return true;
  return row.called || row.opp || row.task || row.dialer;
}

export async function assertCanOpenCompany(db: Db, user: PublicUser, companyId: string) {
  if (!(await canOpenCompany(db, user, companyId))) throw new AuthError(403, FOREIGN_WALLET);
}
