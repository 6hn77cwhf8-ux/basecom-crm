import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { auditLog, campaignEntries, campaignMembers, campaigns, companies, users } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting, tagNames } from "../settings.js";
import { companyListCond } from "../companies/service.js";

/**
 * Campanhas (Fase 3). Regras aprovadas aplicadas na escolha das empresas:
 * - «Não contactar», empresas encerradas e as que ainda estão no prazo de reutilização ficam de fora;
 * - empresas de outra carteira nunca entram nas campanhas de quem não é responsável (regra fixa);
 * - só entram empresas com pelo menos um telefone válido;
 * - uma empresa não fica em duas campanhas ativas ao mesmo tempo (evita duas chamadas à mesma empresa).
 */

export const filtersSchema = z.object({
  accountType: z.enum(["client", "prospect"]).optional(),
  districts: z.array(z.string()).max(50).optional(),
  municipalities: z.array(z.string()).max(400).optional(),
  sectors: z.array(z.string()).max(50).optional(),
  operators: z.array(z.string()).max(20).optional(),
  sizes: z.array(z.string()).max(10).optional(),
  products: z.array(z.string()).max(50).optional(),
  technologies: z.array(z.string()).max(20).optional(),
  portalStatus: z.array(z.string()).max(5).optional(),
  /** Campanha NBO da NOS, sem as ofertas (ex.: «SOMA | Adicionar fixo»). */
  nboCampaigns: z.array(z.string()).max(50).optional(),
  /** Tags de campanha (23 nov): entra quem tiver qualquer uma das escolhidas. */
  tags: z.array(z.string().max(60)).max(50).optional(),
  loyaltyEndFrom: z.string().date().optional(),
  loyaltyEndTo: z.string().date().optional(),
  /** Só empresas sem carteira (ignora as carteiras dos comerciais da campanha). */
  onlyWithoutOwner: z.boolean().optional(),
  /** Valor L2B (mensalidade NOS): intervalos escolhidos (ex.: 0–50, 50–100) e/ou mínimo e máximo. */
  l2bRanges: z.array(z.tuple([z.number().min(0), z.number().min(0).nullable()])).max(20).optional(),
  l2bMin: z.number().min(0).optional(),
  l2bMax: z.number().min(0).optional(),
  /** 25 nov: meses que faltam para o fim da fidelização, de X a Y (junta com os outros filtros de juntar). */
  monthsLeftMin: z.number().int().min(0).max(120).optional(),
  monthsLeftMax: z.number().int().min(0).max(120).optional(),
  /** Valor L2B: «join» soma empresas (OU) com os filtros de juntar; por omissão restringe (E). */
  l2bMode: z.enum(["join", "restrict"]).optional(),
  /** Meses para o fim da permanência: até 9, até 21, mais de 21. */
  loyaltyMonths: z.array(z.enum(["le9", "le21", "gt21"])).max(3).optional(),
  /** Trazer para esta campanha empresas por trabalhar noutras campanhas (exceto as reservadas a um comercial). */
  takeFromOtherCampaigns: z.boolean().optional(),
  /**
   * 10 dez: campanha de marcações criada pelo comercial a partir dos filtros do ecrã Empresas.
   * «list» guarda esses filtros tal como estão no ecrã; «personal» é o comercial dono da campanha.
   */
  list: z.lazy(() => listFiltersSchema).optional(),
  personal: z.string().uuid().optional(),
});
export type CampaignFilters = z.infer<typeof filtersSchema>;

const many = z.array(z.string().max(200)).max(400).optional();
/** Filtros do ecrã Empresas (os mesmos da lista), guardados na campanha de marcações. */
export const listFiltersSchema = z.object({
  q: z.string().max(200).optional(), accountType: z.enum(["client", "prospect"]).optional(), owner: z.string().max(40).optional(), wallet: z.enum(["NC", "FC"]).optional(),
  municipality: many, district: many, sector: many, tag: many, operator: many, size: many,
  l2bMin: z.number().min(0).optional(), l2bMax: z.number().min(0).optional(), revenueMin: z.number().min(0).optional(), revenueMax: z.number().min(0).optional(),
  loyaltyFrom: z.string().date().optional(), loyaltyTo: z.string().date().optional(), foundedFrom: z.string().date().optional(), foundedTo: z.string().date().optional(),
});
export type ListFilters = z.infer<typeof listFiltersSchema>;

const inList = (col: SQL, v?: string[]) => (v && v.length ? sql`${col} in (${sql.join(v.map((x) => sql`${x}`), sql`, `)})` : undefined);

/** Meses que faltam para o fim da fidelização (alias «c»): pela data de fim (desconta sozinho); sem data, os meses da base. */
export const monthsLeftSql = sql`(case when c.loyalty_end is not null
  then greatest(0, (extract(year from age(c.loyalty_end, current_date)) * 12 + extract(month from age(c.loyalty_end, current_date)))::int)
  else c.loyalty_months end)`;

/**
 * Filtros escolhidos pelo Administrador (alias «c»). 24 nov: os filtros de «juntar» somam empresas entre si (OU) —
 * Tags, Meses que faltam, Fim de fidelização, Campanha NBO e o Valor L2B quando está em «Juntar»; os outros restringem (E).
 */
function filterCond(f: CampaignFilters) {
  const restrict: (SQL | undefined)[] = [
    f.accountType ? sql`c.account_type = ${f.accountType}` : undefined,
    inList(sql`c.district`, f.districts), inList(sql`c.municipality`, f.municipalities), inList(sql`c.sector`, f.sectors),
    inList(sql`c.operator`, f.operators), inList(sql`c.size`, f.sizes), inList(sql`c.product`, f.products),
    inList(sql`c.technology`, f.technologies), inList(sql`c.portal_status`, f.portalStatus),
  ];
  const and = (xs: (SQL | undefined)[]) => { const ok = xs.filter(Boolean) as SQL[]; return ok.length ? sql`(${sql.join(ok, sql` and `)})` : undefined; };
  const l2b = and([
    f.l2bRanges?.length ? sql`(${sql.join(f.l2bRanges.map(([a, b]) => (b == null ? sql`c.l2b_monthly >= ${a}` : sql`(c.l2b_monthly >= ${a} and c.l2b_monthly < ${b})`)), sql` or `)})` : undefined,
    f.l2bMin != null ? sql`c.l2b_monthly >= ${f.l2bMin}` : undefined,
    f.l2bMax != null ? sql`c.l2b_monthly <= ${f.l2bMax}` : undefined,
  ]);
  const months = [
    f.loyaltyMonths?.length ? sql`(${sql.join(f.loyaltyMonths.map((m) => (m === "le9" ? sql`${monthsLeftSql} <= 9` : m === "le21" ? sql`${monthsLeftSql} <= 21` : sql`${monthsLeftSql} > 21`)), sql` or `)})` : undefined,
    f.monthsLeftMin != null || f.monthsLeftMax != null ? and([
      f.monthsLeftMin != null ? sql`${monthsLeftSql} >= ${f.monthsLeftMin}` : undefined,
      f.monthsLeftMax != null ? sql`${monthsLeftSql} <= ${f.monthsLeftMax}` : undefined,
    ]) : undefined,
  ];
  const join: (SQL | undefined)[] = [
    f.tags?.length ? sql`c.tags && array(select jsonb_array_elements_text(${JSON.stringify(f.tags)}::jsonb))` : undefined,
    inList(sql`trim(split_part(c.nbo_campaign, ' — ', 1))`, f.nboCampaigns),
    and([f.loyaltyEndFrom ? sql`c.loyalty_end >= ${f.loyaltyEndFrom}` : undefined, f.loyaltyEndTo ? sql`c.loyalty_end <= ${f.loyaltyEndTo}` : undefined]),
    ...months,
  ];
  if (f.l2bMode === "join") join.push(l2b); else restrict.push(l2b);
  const joins = join.filter(Boolean) as SQL[];
  if (joins.length) restrict.push(sql`(${sql.join(joins, sql` or `)})`);
  if (f.list) restrict.push(sql`c.id in (select ${companies.id} from ${companies} where ${companyListCond(f.list) ?? sql`true`})`);
  const ok = restrict.filter(Boolean) as SQL[];
  return ok.length ? sql.join(ok, sql` and `) : sql`true`;
}

/** Empresa com venda que não caiu (alias «c»). Usada também pela prospeção por email. */
export const soldCond = sql`exists (select 1 from opportunities so where so.company_id = c.id and so.stage = 'won'
      and not exists (select 1 from sales ss where ss.opportunity_id = so.id
        and not exists (select 1 from sale_lines sl where sl.sale_id = ss.id and sl.state not in ('cancelled', 'not_activated'))))`;

/** Regras fixas (porque uma empresa pode ficar de fora), cada uma com o seu nome para explicar contagens a zero. */
function ruleConds(f: CampaignFilters, memberIds: string[], excludeCampaignId?: string) {
  // Partilha (13 nov): enquanto ninguém falou com a empresa, pode estar em várias campanhas; depois da primeira chamada atendida, fica só numa.
  const contacted = sql`exists (select 1 from calls x where x.company_id = c.id and x.saved_at is not null and x.effect not in ('no_answer', 'busy', 'voicemail', 'wrong_number'))`;
  const other = sql`(${contacted} and exists (select 1 from campaign_entries e join campaigns k on k.id = e.campaign_id where e.company_id = c.id and e.status = 'pending' and k.status <> 'ended'${excludeCampaignId ? sql` and k.id <> ${excludeCampaignId}::uuid` : sql``}${f.takeFromOtherCampaigns ? sql` and (e.assigned_to is not null or e.locked_until > now())` : sql``}))`;
  return {
    blocked: sql`(c.do_not_contact or c.inactive)`,
    cooldown: sql`(c.campaign_eligible_from is not null and c.campaign_eligible_from > current_date)`,
    noPhone: sql`not exists (select 1 from company_contacts cc where cc.company_id = c.id and cc.kind = 'phone' and cc.status = 'valid')`,
    otherWallet: f.onlyWithoutOwner || !memberIds.length ? sql`c.owner_id is not null`
      : sql`(c.owner_id is not null and c.owner_id not in (${sql.join(memberIds.map((m) => sql`${m}::uuid`), sql`, `)}))`,
    // 10 dez: a campanha de marcações do comercial partilha empresas com as outras campanhas (a primeira chamada atendida tira-a das restantes).
    otherCampaign: f.personal ? sql`false` : other,
    // 03 dez + 10 dez: venda → a empresa sai do circuito das campanhas. Volta só se a venda cair toda (nenhuma linha ativa nem por ativar).
    sold: soldCond,
  };
}

/** Condição SQL das empresas elegíveis para uma campanha (alias «c»). */
function eligible(f: CampaignFilters, memberIds: string[], excludeCampaignId?: string) {
  const r = ruleConds(f, memberIds, excludeCampaignId);
  return sql`${filterCond(f)} and not ${r.blocked} and not ${r.sold} and not ${r.cooldown} and not ${r.noPhone} and not ${r.otherWallet} and not ${r.otherCampaign}`;
}

export async function previewCampaign(db: Db, f: CampaignFilters, memberIds: string[]) {
  const r0 = ruleConds(f, memberIds);
  // Explica as que ficam de fora (cada empresa conta só no primeiro motivo, pela ordem abaixo).
  const r = await db.execute(sql`select count(*)::int as matching,
      count(*) filter (where ${eligible(f, memberIds)})::int as total,
      count(*) filter (where ${eligible(f, memberIds)} and c.account_type = 'client')::int as clients,
      count(*) filter (where ${eligible(f, memberIds)} and c.owner_id is not null)::int as in_wallet,
      count(*) filter (where ${r0.blocked})::int as blocked,
      count(*) filter (where not ${r0.blocked} and ${r0.sold})::int as sold,
      count(*) filter (where not ${r0.blocked} and not ${r0.sold} and ${r0.cooldown})::int as cooldown,
      count(*) filter (where not ${r0.blocked} and not ${r0.sold} and not ${r0.cooldown} and ${r0.noPhone})::int as no_phone,
      count(*) filter (where not ${r0.blocked} and not ${r0.sold} and not ${r0.cooldown} and not ${r0.noPhone} and ${r0.otherWallet})::int as other_wallet,
      count(*) filter (where not ${r0.blocked} and not ${r0.sold} and not ${r0.cooldown} and not ${r0.noPhone} and not ${r0.otherWallet} and ${r0.otherCampaign})::int as other_campaign
    from companies c where ${filterCond(f)}`);
  return r.rows[0] as { matching: number; total: number; clients: number; in_wallet: number; blocked: number; sold: number; cooldown: number; no_phone: number; other_wallet: number; other_campaign: number };
}

/** Erro de chave estrangeira por a campanha já não existir (código 23503 do PostgreSQL, ligado a campaign_entries.campaign_id). */
export function campaignGone(e: unknown): boolean {
  for (let x = e as { code?: string; constraint?: string; cause?: unknown } | undefined, i = 0; x && i < 5; x = x.cause as typeof x, i++)
    if (x.code === "23503" && x.constraint === "campaign_entries_campaign_id_campaigns_id_fk") return true;
  return false;
}

/** Acrescenta à campanha as empresas elegíveis que ainda não estão nela. */
async function fillEntries(db: Db, campaignId: string, f: CampaignFilters, memberIds: string[], batchId?: string) {
  // Trazer de outras campanhas: as entradas por trabalhar (não reservadas a ninguém) saem das outras campanhas.
  if (f.takeFromOtherCampaigns) {
    await db.execute(sql`update campaign_entries e set status = 'removed' from campaigns k, companies c
      where k.id = e.campaign_id and c.id = e.company_id and e.status = 'pending' and k.id <> ${campaignId}::uuid and k.status <> 'ended'
        and e.assigned_to is null and (e.locked_until is null or e.locked_until < now())
        and ${filterCond(f)} and not (c.do_not_contact or c.inactive)`);
  }
  const r = await db.execute(sql`insert into campaign_entries (campaign_id, company_id, assigned_to)
    select ${campaignId}::uuid, c.id, c.owner_id from companies c
    where ${eligible(f, memberIds, campaignId)}
      and not exists (select 1 from campaign_entries e where e.campaign_id = ${campaignId}::uuid and e.company_id = c.id)
      ${batchId ? sql`and c.id in (select r.company_id from import_rows r where r.batch_id = ${batchId}::uuid and r.company_id is not null)` : sql``}`);
  return r.rowCount ?? 0;
}

async function checkMembers(db: Db, ids: string[]) {
  if (!ids.length) throw new AuthError(400, "Escolha pelo menos um comercial para a campanha.");
  const rows = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, ids), eq(users.active, true)));
  if (rows.length !== ids.length) throw new AuthError(400, "Há comerciais inativos ou inexistentes na campanha.");
}

/** Só tags de campanha da lista e com o mínimo de empresas (abaixo disso são só informação). */
async function checkTags(db: Db, chosen: string[] | undefined) {
  if (!chosen?.length) return;
  const cfg = await getSetting(db, "tags");
  const known = new Set(tagNames(cfg));
  const unknown = chosen.filter((t) => !known.has(t));
  if (unknown.length) throw new AuthError(400, `Tag fora da lista de campanha: ${unknown.join(", ")}.`);
  const counts = new Map(((await db.execute(sql`select t, count(*)::int as n from companies, unnest(tags) t
    where t in (select jsonb_array_elements_text(${JSON.stringify(chosen)}::jsonb)) group by t`)).rows as { t: string; n: number }[]).map((r) => [r.t, r.n]));
  // 24 nov: todas as tags podem ser escolhidas; abaixo do mínimo o ecrã só avisa.
  void counts;
}

export async function createCampaign(db: Db, by: PublicUser, input: { name: string; mode: "new" | "current"; script: string; scriptPitchNew?: string | null; scriptPitchCurrent?: string | null; dialMode?: "power" | "preview"; filters: CampaignFilters; memberIds: string[] }) {
  await checkMembers(db, input.memberIds);
  await checkTags(db, input.filters.tags);
  return db.transaction(async (tx) => {
    const [c] = await tx.insert(campaigns).values({ name: input.name.trim(), mode: input.mode, script: input.script, scriptPitchNew: input.scriptPitchNew || null, scriptPitchCurrent: input.scriptPitchCurrent || null, dialMode: input.mode === "current" ? input.dialMode ?? "power" : "power", filters: input.filters, createdBy: by.id }).returning();
    await tx.insert(campaignMembers).values(input.memberIds.map((userId) => ({ campaignId: c!.id, userId })));
    const added = await fillEntries(tx as unknown as Db, c!.id, input.filters, input.memberIds);
    await tx.insert(auditLog).values({ userId: by.id, action: "campanha_criada", entity: "campaign", entityId: c!.id, details: `${c!.name}: ${added} empresas` });
    return { id: c!.id, added };
  });
}

export async function updateCampaign(db: Db, by: PublicUser, id: string, patch: { name?: string; script?: string; scriptPitchNew?: string | null; scriptPitchCurrent?: string | null; dialMode?: "power" | "preview"; status?: "active" | "paused" | "ended"; memberIds?: string[] }) {
  const c = await db.query.campaigns.findFirst({ where: eq(campaigns.id, id) });
  if (!c) throw new AuthError(404, "Campanha não encontrada.");
  if (patch.dialMode === "preview" && c.mode !== "current") throw new AuthError(400, "O modo Preview só existe nas campanhas de clientes atuais.");
  if (patch.memberIds) await checkMembers(db, patch.memberIds);
  await db.transaction(async (tx) => {
    await tx.update(campaigns).set({ ...(patch.name ? { name: patch.name.trim() } : {}), ...(patch.script !== undefined ? { script: patch.script } : {}),
      ...(patch.dialMode ? { dialMode: patch.dialMode } : {}), ...(patch.scriptPitchNew !== undefined ? { scriptPitchNew: patch.scriptPitchNew || null } : {}), ...(patch.scriptPitchCurrent !== undefined ? { scriptPitchCurrent: patch.scriptPitchCurrent || null } : {}), ...(patch.status ? { status: patch.status } : {}), updatedAt: new Date() }).where(eq(campaigns.id, id));
    if (patch.memberIds) {
      await tx.delete(campaignMembers).where(eq(campaignMembers.campaignId, id));
      await tx.insert(campaignMembers).values(patch.memberIds.map((userId) => ({ campaignId: id, userId })));
    }
    // Terminar a campanha liberta as empresas pendentes para outras campanhas.
    if (patch.status === "ended") await tx.update(campaignEntries).set({ status: "removed" }).where(and(eq(campaignEntries.campaignId, id), eq(campaignEntries.status, "pending")));
    await tx.insert(auditLog).values({ userId: by.id, action: "campanha_alterada", entity: "campaign", entityId: id, details: JSON.stringify({ ...patch, script: patch.script !== undefined ? "(alterado)" : undefined, scriptPitchNew: patch.scriptPitchNew !== undefined ? "(alterado)" : undefined, scriptPitchCurrent: patch.scriptPitchCurrent !== undefined ? "(alterado)" : undefined }) });
  });
}

export async function refreshCampaign(db: Db, by: PublicUser, id: string, takeFromOtherCampaigns = false) {
  const c = await db.query.campaigns.findFirst({ where: eq(campaigns.id, id) });
  if (!c) throw new AuthError(404, "Campanha não encontrada.");
  if (c.status === "ended") throw new AuthError(409, "A campanha está terminada.");
  const members = (await db.select({ id: campaignMembers.userId }).from(campaignMembers).where(eq(campaignMembers.campaignId, id))).map((m) => m.id);
  const added = await fillEntries(db, id, { ...(c.filters as CampaignFilters), ...(takeFromOtherCampaigns ? { takeFromOtherCampaigns: true } : {}) }, members);
  await db.insert(auditLog).values({ userId: by.id, action: "campanha_atualizada", entity: "campaign", entityId: id, details: `${added} empresas acrescentadas` });
  return { added };
}

/**
 * 03 dez: depois de uma importação, as campanhas ativas recebem logo as empresas novas que cumprem os filtros
 * (antes só entravam com «Atualizar lista»). Devolve o total acrescentado.
 * 09 dez: sem lote, corre sozinho de 10 em 10 minutos e ao arrancar o servidor — apanha todas as empresas que
 * encaixam e ainda não estão na campanha, venham de onde vierem (incluindo as carregadas antes). Nunca tira empresas
 * a outras campanhas nem repõe as que já saíram desta.
 */
export async function refillActiveCampaigns(db: Db, batchId?: string) {
  const ks = await db.select().from(campaigns).where(eq(campaigns.status, "active"));
  let added = 0;
  for (const k of ks) {
    if ((k.filters as { system?: string } | null)?.system) continue;
    const members = (await db.select({ id: campaignMembers.userId }).from(campaignMembers).where(eq(campaignMembers.campaignId, k.id))).map((m) => m.id);
    const f = filtersSchema.parse(k.filters);
    try {
      added += await fillEntries(db, k.id, batchId ? f : { ...f, takeFromOtherCampaigns: false }, members, batchId);
    } catch (e) {
      // 23/12/2026: a campanha foi apagada entretanto (entre a leitura e o preenchimento) — salta-se, as outras continuam.
      if (!campaignGone(e)) throw e;
    }
  }
  return added;
}

/** Campanhas visíveis: o Administrador vê todas; os outros, as atribuídas. */
export async function listCampaigns(db: Db, by: PublicUser) {
  const mine = by.role === "admin" ? sql`true` : sql`exists (select 1 from campaign_members m where m.campaign_id = k.id and m.user_id = ${by.id}::uuid)`;
  const r = await db.execute(sql`select k.id, k.name, k.mode, k.status, k.script, k.script_pitch_new as "scriptPitchNew", k.script_pitch_current as "scriptPitchCurrent", k.dial_mode as "dialMode", k.filters, k.created_at as "createdAt",
      coalesce((select json_agg(json_build_object('id', u.id, 'name', u.name) order by u.name) from campaign_members m join users u on u.id = m.user_id where m.campaign_id = k.id), '[]') as members,
      (select count(*)::int from campaign_entries e where e.campaign_id = k.id) as total,
      (select count(*)::int from campaign_entries e where e.campaign_id = k.id and e.status = 'pending') as pending,
      (select count(*)::int from campaign_entries e where e.campaign_id = k.id and e.status = 'pending' and (e.next_at is null or e.next_at <= now())) as ready,
      (select count(*)::int from campaign_entries e where e.campaign_id = k.id and e.status = 'done') as done,
      (select count(*)::int from campaign_entries e where e.campaign_id = k.id and e.status = 'exhausted') as exhausted
    from campaigns k where ${mine} and k.filters->>'system' is null order by (k.status = 'ended'), k.created_at desc`);
  return r.rows;
}

/**
 * Uma empresa mudou (ex-cliente, L2B, meses de permanência — 18 nov): sai das campanhas cujos filtros já não cumpre
 * e entra nas que passa a cumprir. As campanhas automáticas e as entradas reservadas a alguém (callbacks) não mexem.
 */
export async function reassignCompany(db: Db, companyId: string) {
  const ks = (await db.execute(sql`select k.id, k.filters,
      coalesce((select array_agg(m.user_id) from campaign_members m where m.campaign_id = k.id), '{}') as members
    from campaigns k where k.status = 'active' and k.filters->>'system' is null`)).rows as { id: string; filters: CampaignFilters; members: string[] }[];
  const out = { left: [] as string[], joined: [] as string[] };
  for (const k of ks) {
    const f = filtersSchema.parse(k.filters);
    const fits = (await db.execute(sql`select 1 from companies c where c.id = ${companyId}::uuid and ${filterCond(f)}`)).rows.length > 0;
    const entry = (await db.execute(sql`select id, status, assigned_to as "assignedTo", locked_until as "lockedUntil" from campaign_entries where campaign_id = ${k.id}::uuid and company_id = ${companyId}::uuid`)).rows[0] as { id: string; status: string; assignedTo: string | null; lockedUntil: string | null } | undefined;
    if (!fits && entry?.status === "pending" && !(entry.lockedUntil && new Date(entry.lockedUntil) > new Date())) {
      await db.execute(sql`update campaign_entries set status = 'removed' where id = ${entry.id}::uuid`);
      out.left.push(k.id);
    } else if (fits && (!entry || entry.status === "removed")) {
      const ok = (await db.execute(sql`select 1 from companies c where c.id = ${companyId}::uuid and ${eligible(f, k.members, k.id)}`)).rows.length > 0;
      if (!ok) continue;
      if (entry) await db.execute(sql`update campaign_entries set status = 'pending', attempts = 0, next_at = null, quarantined = false, assigned_to = (select owner_id from companies where id = ${companyId}::uuid) where id = ${entry.id}::uuid`);
      else await db.execute(sql`insert into campaign_entries (campaign_id, company_id, assigned_to) select ${k.id}::uuid, c.id, c.owner_id from companies c where c.id = ${companyId}::uuid`);
      out.joined.push(k.id);
    }
  }
  return out;
}

/* ---------- 10 dez: campanha de marcações do comercial (criada no ecrã Empresas) ---------- */

/** Só o dono (ou o Administrador) mexe na campanha de marcações. */
async function myCampaign(db: Db, by: PublicUser, id: string) {
  const k = await db.query.campaigns.findFirst({ where: eq(campaigns.id, id) });
  const owner = (k?.filters as CampaignFilters | null)?.personal;
  if (!k || !owner || (owner !== by.id && by.role !== "admin")) throw new AuthError(404, "Campanha não encontrada.");
  return { k, owner };
}

const personalFilters = (by: PublicUser, list: ListFilters): CampaignFilters => ({ list, personal: by.id });

export async function previewMyCampaign(db: Db, by: PublicUser, list: ListFilters) {
  return previewCampaign(db, personalFilters(by, list), [by.id]);
}

export async function createMyCampaign(db: Db, by: PublicUser, input: { name: string; script: string; list: ListFilters }) {
  const f = personalFilters(by, input.list);
  return db.transaction(async (tx) => {
    const [c] = await tx.insert(campaigns).values({ name: input.name.trim(), mode: input.list.accountType === "client" ? "current" : "new", script: input.script, dialMode: "power", filters: f, createdBy: by.id }).returning();
    await tx.insert(campaignMembers).values({ campaignId: c!.id, userId: by.id });
    const added = await fillEntries(tx as unknown as Db, c!.id, f, [by.id]);
    await tx.insert(auditLog).values({ userId: by.id, action: "campanha_marcacoes_criada", entity: "campaign", entityId: c!.id, details: `${c!.name}: ${added} empresas` });
    return { id: c!.id, added };
  });
}

export async function updateMyCampaign(db: Db, by: PublicUser, id: string, patch: { name?: string; script?: string; status?: "active" | "ended" }) {
  const { k } = await myCampaign(db, by, id);
  if (k.status === "ended") throw new AuthError(409, "A campanha foi apagada.");
  await db.transaction(async (tx) => {
    await tx.update(campaigns).set({ ...(patch.name ? { name: patch.name.trim() } : {}), ...(patch.script !== undefined ? { script: patch.script } : {}), ...(patch.status ? { status: patch.status } : {}), updatedAt: new Date() }).where(eq(campaigns.id, id));
    if (patch.status === "ended") await tx.update(campaignEntries).set({ status: "removed" }).where(and(eq(campaignEntries.campaignId, id), eq(campaignEntries.status, "pending")));
    await tx.insert(auditLog).values({ userId: by.id, action: patch.status === "ended" ? "campanha_marcacoes_apagada" : "campanha_marcacoes_alterada", entity: "campaign", entityId: id, details: k.name });
  });
}

/**
 * «Repetir» (ex.: na segunda-feira seguinte): voltam as empresas ainda por trabalhar — as que não atenderam
 * (esgotadas ou à espera de nova tentativa) ficam prontas já; entram as novas que cumprem os filtros.
 * As que tiveram resultado (reunião, venda, não interessa…) e os callbacks marcados ficam como estão.
 */
export async function repeatMyCampaign(db: Db, by: PublicUser, id: string) {
  const { k, owner } = await myCampaign(db, by, id);
  if (k.status === "ended") throw new AuthError(409, "A campanha foi apagada.");
  const f = filtersSchema.parse(k.filters);
  return db.transaction(async (tx) => {
    const back = await tx.execute(sql`update campaign_entries e set status = 'pending', attempts = 0, next_at = null, quarantined = false, locked_by = null, locked_until = null
      from companies c where c.id = e.company_id and e.campaign_id = ${id}::uuid
        and (e.status = 'exhausted' or (e.status = 'pending' and (e.last_outcome is null or e.last_outcome not in ('call_later', 'followup_call'))))
        and ${eligible(f, [owner], id)}`);
    const added = await fillEntries(tx as unknown as Db, id, f, [owner]);
    if (k.status !== "active") await tx.update(campaigns).set({ status: "active", updatedAt: new Date() }).where(eq(campaigns.id, id));
    await tx.insert(auditLog).values({ userId: by.id, action: "campanha_marcacoes_repetida", entity: "campaign", entityId: id, details: `${k.name}: ${back.rowCount ?? 0} de volta, ${added} novas` });
    return { back: back.rowCount ?? 0, added };
  });
}
