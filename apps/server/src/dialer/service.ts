import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { orderPhones, DEFAULT_SCRIPTS, followUpLabel, type FollowUp, NSNR, callbackLimit, proposalValue, saleTypesError, type SaleTypes, lisbonDay, nboHead, nextContactFor, operatorRefusalNote, recentLoyalty, renderScript, spokenName, nextWorkingDayStart, nextWorkingMoment, refusalFloor, type OpportunityRules, type Outcome, type Reason } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { dropCampaignTagsOnSale, matchTags, removeTags } from "../companies/tags.js";
import { auditLog, calls, campaignEntries, campaignMembers, campaigns, companies, companyContacts, companyNotes, opportunities, tasks, users, walletChanges } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { markFormerClient } from "../companies/status.js";
import { callableNow, cancelPendingWork } from "../companies/cancel.js";
import { opportunityForOp, type OpChoice } from "../opportunities/op.js";
import { mobileFirst } from "../companies/phones.js";
import { AFTER_PROPOSAL, applyL2B, checkL2B, isNN, type L2BInput } from "../companies/l2b.js";
import { currentState, OP_CODE, setState, startClient, type WorkKind } from "../time/service.js";
import { notifyLeadOrAdmin } from "../notifications/service.js";
import { checkFieldMeeting, writeFieldMeeting, type FieldMeeting } from "./meeting.js";
import { queueDial, queueHangup } from "../phone/service.js";

/**
 * Power Dialer (catálogo, secções 2 e 14): fila por comercial, chamadas e consequências automáticas.
 * Até existir o canal telefónico (Fase 4), o início e o fim da chamada são marcados no ecrã.
 */

const LOCK_MINUTES = 10;
const minutes = (n: number, from = new Date()) => new Date(from.getTime() + n * 60_000);

/** Próxima empresa da campanha para este comercial (reserva-a durante 10 minutos). */
export async function nextEntry(db: Db, user: PublicUser, campaignId: string) {
  const k = await db.query.campaigns.findFirst({ where: eq(campaigns.id, campaignId) });
  if (!k) throw new AuthError(404, "Campanha não encontrada.");
  if (k.status !== "active") throw new AuthError(409, k.status === "paused" ? "A campanha está em pausa." : "A campanha terminou.");
  // Matriz de permissões: «Trabalhar campanhas» — Comercial e Chefe de Equipa as atribuídas; Administrador todas.
  if (user.role !== "admin") {
    const member = await db.query.campaignMembers.findFirst({ where: and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, user.id)) });
    if (!member) throw new AuthError(403, "Não está atribuído a esta campanha.");
  }

  // 03 dez: empresas com uma tag prioritária (ex.: «Empresa nova» na importação) passam à frente de tudo — incluindo
  // callbacks — para todas as comerciais, seja qual for a campanha em que estão. As tentativas seguintes continuam
  // prioritárias (à hora definida nas regras de tentativas) até haver resultado ou esgotar.
  // 07/12/2026: as empresas da carteira de um colega não aparecem no Ligar (ficam só para o dono da carteira).
  const walletOk = sql`(c.owner_id is null or c.owner_id = ${user.id}::uuid)`;
  // 18/12/2026: enquanto um colega está «Em cliente» com a empresa, ela não aparece no Ligar de mais ninguém
  // (a reserva de 10 min acabava a meio de uma venda longa e a empresa caía a outro comercial).
  const oppDays = (await getSetting(db, "timeLimits")).colleagueOppDays ?? 30;
  // 18/12/2026 (Leonardo): uma oportunidade aberta de um colega também tira a empresa do Ligar dos outros,
  // até X dias sem atividade (Configurações › Tempos; 30 por omissão).
  const notBusy = sql`(not exists (select 1 from time_entries te where te.company_id = c.id and te.state = 'client' and te.ended_at is null and te.user_id <> ${user.id}::uuid)
    and not exists (select 1 from opportunities op where op.company_id = c.id and op.stage not in ('won', 'lost') and op.owner_id <> ${user.id}::uuid and op.last_activity_at > now() - make_interval(days => ${oppDays}::int)))`;
  // 21/12/2026: sem nenhum número válido (ex.: o único foi marcado «Número errado») a empresa não aparece no Ligar
  // (antes aparecia «Sem telefone» e o Ligar ficava parado nela, sem forma de passar à seguinte).
  const hasPhone = sql`exists (select 1 from company_contacts cc where cc.company_id = c.id and cc.kind = 'phone' and cc.status = 'valid')`;
  const prio = (await getSetting(db, "tags")).priorityTags ?? [];
  // 10/12/2026: a fila «Recontactos» (recusas cujo prazo chegou) entra com as prioritárias, para qualquer comercial de atendimento.
  // 16/12/2026: a fila «Leads novos» (Carregador de leads) também.
  {
    const tagged = prio.length ? sql`exists (select 1 from unnest(c.tags) t where lower(regexp_replace(trim(t), '[[:space:]]+', ' ', 'g')) in (select lower(regexp_replace(trim(x), '[[:space:]]+', ' ', 'g')) from jsonb_array_elements_text(${JSON.stringify(prio)}::jsonb) x))` : sql`false`;
    const p = await db.execute(sql`update campaign_entries set locked_by = ${user.id}::uuid, locked_until = ${minutes(LOCK_MINUTES)}
      where id = (
        select e.id from campaign_entries e join campaigns k on k.id = e.campaign_id join companies c on c.id = e.company_id
        where e.status = 'pending' and k.status = 'active' and (${tagged} or k.filters->>'system' in ('recontact', 'leads'))
          and (e.assigned_to is null or e.assigned_to = ${user.id}::uuid)
          and (e.next_at is null or e.next_at <= now())
          and (e.locked_until is null or e.locked_until < now() or e.locked_by = ${user.id}::uuid)
          and ${callableNow}
          and ${walletOk}
          and not exists (select 1 from campaign_entries o where o.company_id = e.company_id and o.id <> e.id and o.locked_by <> ${user.id}::uuid and o.locked_until > now())
          and ${notBusy}
          and ${hasPhone}
        -- 03 dez: dentro das prioritárias, o callback (ou follow-up) que já chegou à hora vem primeiro.
        order by (e.locked_by = ${user.id}::uuid and e.locked_until >= now()) desc nulls last,
                 (e.assigned_to = ${user.id}::uuid and e.next_at is not null and e.last_outcome in ('call_later', 'followup_call')) desc,
                 e.quarantined, e.next_at nulls first, e.created_at, e.id
        limit 1 for update of e skip locked)
      returning id`);
    const pId = (p.rows[0] as { id?: string } | undefined)?.id;
    if (pId) return entryView(db, user, pId);
  }

  // Callbacks (17 nov, opção a): à hora marcada, o callback do comercial vem à frente de tudo, seja qual for a campanha.
  const cb = await db.execute(sql`update campaign_entries set locked_by = ${user.id}::uuid, locked_until = ${minutes(LOCK_MINUTES)}
    where id = (
      select e.id from campaign_entries e join campaigns k on k.id = e.campaign_id join companies c on c.id = e.company_id
      where e.assigned_to = ${user.id}::uuid and e.status = 'pending' and e.next_at <= now() and k.status = 'active' and e.last_outcome in ('call_later', 'followup_call')
        and (e.locked_until is null or e.locked_until < now() or e.locked_by = ${user.id}::uuid)
        and ${callableNow}
        and not exists (select 1 from campaign_entries o where o.company_id = e.company_id and o.id <> e.id and o.locked_by <> ${user.id}::uuid and o.locked_until > now())
          and ${notBusy}
          and ${hasPhone}
      order by e.next_at, e.id limit 1 for update of e skip locked)
    returning id`);
  const cbId = (cb.rows[0] as { id?: string } | undefined)?.id;
  if (cbId) return entryView(db, user, cbId);

  // Primeiro as agendadas que já chegaram (as minhas antes das do conjunto comum), depois as novas.
  const r = await db.execute(sql`update campaign_entries set locked_by = ${user.id}::uuid, locked_until = ${minutes(LOCK_MINUTES)}
    where id = (
      select e.id from campaign_entries e join companies c on c.id = e.company_id
      where e.campaign_id = ${campaignId}::uuid and e.status = 'pending'
        and (e.assigned_to is null or e.assigned_to = ${user.id}::uuid)
        and (e.next_at is null or e.next_at <= now())
        and (e.locked_until is null or e.locked_until < now() or e.locked_by = ${user.id}::uuid)
        and ${callableNow}
        and ${walletOk}
        -- A mesma empresa pode estar em várias campanhas: nunca a dá a duas pessoas ao mesmo tempo.
        and not exists (select 1 from campaign_entries o where o.company_id = e.company_id and o.id <> e.id and o.locked_by <> ${user.id}::uuid and o.locked_until > now())
          and ${notBusy}
          and ${hasPhone}
      order by (e.locked_by = ${user.id}::uuid and e.locked_until >= now()) desc nulls last,
               -- Quarentena (todos os números sem resposta): só depois de todas as outras.
               e.quarantined,
               (e.next_at is not null) desc, (e.assigned_to is not null) desc, e.next_at nulls last, e.created_at, e.id
      limit 1 for update of e skip locked)
    returning id`);
  const id = (r.rows[0] as { id?: string } | undefined)?.id;
  if (!id) return null;
  return entryView(db, user, id);
}

/** Tudo o que o ecrã do Power Dialer precisa sobre a empresa da vez. */
export async function entryView(db: Db, user: PublicUser, entryId: string) {
  const e = await db.query.campaignEntries.findFirst({ where: eq(campaignEntries.id, entryId) });
  if (!e) throw new AuthError(404, "Empresa não encontrada na campanha.");
  const k = (await db.query.campaigns.findFirst({ where: eq(campaigns.id, e.campaignId) }))!;
  const co = (await db.query.companies.findFirst({ where: eq(companies.id, e.companyId) }))!;
  return buildView(db, user, co, e, k);
}

/**
 * Script grande para uma chamada recebida (20 nov): o da campanha onde a empresa está por trabalhar (a entrada fica
 * reservada a quem atendeu e o resultado conta nela) ou, sem campanha, o script por omissão (NN ou Cliente NOS).
 */
export async function companyScriptView(db: Db, user: PublicUser, companyId: string) {
  const co = await db.query.companies.findFirst({ where: eq(companies.id, companyId) });
  if (!co) throw new AuthError(404, "Empresa não encontrada.");
  const r = await db.execute(sql`select e.id from campaign_entries e join campaigns k on k.id = e.campaign_id
    where e.company_id = ${companyId}::uuid and e.status = 'pending' and k.status = 'active' and k.filters->>'system' is null
    order by (e.locked_by = ${user.id}::uuid) desc, (e.assigned_to = ${user.id}::uuid) desc, e.created_at limit 1`);
  const id = (r.rows[0] as { id?: string } | undefined)?.id;
  if (id) {
    await db.update(campaignEntries).set({ lockedBy: user.id, lockedUntil: minutes(LOCK_MINUTES) }).where(eq(campaignEntries.id, id));
    return entryView(db, user, id);
  }
  return buildView(db, user, co, null, null);
}

async function buildView(db: Db, user: PublicUser, co: typeof companies.$inferSelect, e: typeof campaignEntries.$inferSelect | null, k: typeof campaigns.$inferSelect | null) {
  const contacts = await db.select().from(companyContacts).where(eq(companyContacts.companyId, co.id)).orderBy(desc(companyContacts.isPrimary), companyContacts.createdAt);
  // 02 dez: telemóveis primeiro (os fixos só quando não houver telemóvel válido), se a regra estiver ligada.
  const phones = orderPhones(contacts.filter((x) => x.kind === "phone" && x.status === "valid"), await mobileFirst(db));
  // Decisor principal: o indicado na chamada (contacto «pessoa» principal) vem primeiro.
  const people = contacts.filter((x) => x.personName && x.status !== "incorrect").sort((a, b) => Number(b.kind === "person" && b.isPrimary) - Number(a.kind === "person" && a.isPrimary));
  const owner = co.ownerId ? (await db.query.users.findFirst({ where: eq(users.id, co.ownerId) }))?.name ?? null : null;
  const history = await companyFeed(db, co.id, 12);
  // SMS «Tentámos ligar» (18 nov): só no 1.º não atende de cada empresa.
  const noAnswers = (await db.execute(sql`select count(*)::int as n from calls where company_id = ${co.id}::uuid and effect in ('no_answer', 'voicemail')`)).rows[0] as { n: number };
  const decisor1 = people[0] ? `${people[0].salutation ? people[0].salutation + " " : ""}${people[0].personName}` : "";
  const decisor2 = people.find((p) => p.personName !== people[0]?.personName);
  const vars = {
    comercial: user.name, empresa: co.name, campanha: k?.name ?? "", nbo: nboHead(co.nboCampaign),
    decisor1, decisor2: decisor2 ? `${decisor2.salutation ? decisor2.salutation + " " : ""}${decisor2.personName}` : "",
  };
  // 26 nov: oportunidade em curso (Ligar / Saltar / Follow-up e etapa) e origem de um callback (faixa laranja).
  const opp = (await db.select().from(opportunities).where(and(eq(opportunities.companyId, co.id), sql`${opportunities.stage} not in ('won','lost')`)).orderBy(desc(opportunities.createdAt)))[0];
  const isCallback = !!e && ["call_later", "followup_call"].includes(e.lastOutcome ?? "");
  const cbBy = isCallback && e?.assignedTo ? (await db.query.users.findFirst({ where: eq(users.id, e.assignedTo) }))?.name ?? null : null;
  // 03 dez: tags prioritárias da empresa (ex.: «Empresa nova») — o Ligar mostra o aviso para o comercial saber.
  const prioTags = (await getSetting(db, "tags")).priorityTags ?? [];
  return {
    priority: matchTags(co.tags, prioTags),
    // 10/12/2026: recontacto (fim de fidelização ou prazo de uma recusa) — aviso em destaque no Ligar.
    recontact: k && (k.filters as { system?: string } | null)?.system === "recontact" ? { reason: co.recontactReason ?? "Recontacto de uma recusa anterior", loyaltyEnd: co.loyaltyEnd, operator: co.operator } : null,
    opportunity: opp ? { id: opp.id, stage: opp.stage, nosOp: opp.nosOp } : null,
    callback: isCallback ? { kind: e!.lastOutcome === "followup_call" ? "followup" : "callback", campaign: k?.filters && (k.filters as { system?: string }).system ? null : k?.name ?? null, by: cbBy, at: e!.nextAt?.toISOString() ?? null } : null,
    entry: e ? { id: e.id, attempts: e.attempts, lastOutcome: e.lastOutcome, assignedToMe: e.assignedTo === user.id } : { id: "", attempts: 0, lastOutcome: null, assignedToMe: false },
    campaign: k ? { id: k.id, name: k.name, mode: k.mode, dialMode: k.dialMode } : { id: "", name: "Sem campanha", mode: co.accountType === "client" ? "current" : "new", dialMode: "power" },
    company: { id: co.id, name: co.name, nif: co.nif, accountType: co.accountType, walletKind: co.walletKind, owner, municipality: co.municipality, operator: co.operator, loyaltyEnd: co.loyaltyEnd, l2bMonthly: co.l2bMonthly, district: co.district, loyaltyMonths: co.loyaltyMonths, walletKindConfirmed: co.walletKindConfirmed, foundedOn: co.foundedOn,
      needsKind: co.accountType === "client" && !co.ownerId && !co.walletKindConfirmed },
    phone: phones[0] ? { id: phones[0].id, value: phones[0].value, type: phones[0].phoneType } : null,
    otherPhones: phones.slice(1).map((p) => ({ id: p.id, value: p.value, type: p.phoneType })),
    script: renderScript(k?.script || DEFAULT_SCRIPTS.opening, { ...vars, decisor: spokenName(people[0]?.salutation, people[0]?.personName) }),
    // Dois passos: o ecrã mostra a abertura, confirma (ou muda) o decisor e passa à apresentação.
    scripts: {
      opening: k?.script || DEFAULT_SCRIPTS.opening,
      pitch: co.accountType === "client" ? k?.scriptPitchCurrent || DEFAULT_SCRIPTS.pitchCurrent : k?.scriptPitchNew || DEFAULT_SCRIPTS.pitchNew,
    },
    vars,
    people: [...new Map(people.map((p) => [p.personName!.toLowerCase(), { salutation: p.salutation, name: p.personName! }])).values()],
    decisors: [decisor1, decisor2?.personName].filter(Boolean),
    history,
    firstNoAnswer: noAnswers.n === 0,
  };
}

/**
 * Campanha de Novos clientes de cada comercial (Teste 1, ponto 13): decide o Administrador; o comercial não escolhe.
 * Sem escolha do Administrador, vale a única campanha ativa a que o comercial pertence.
 */
export async function myDialerCampaign(db: Db, user: PublicUser) {
  const u = await db.query.users.findFirst({ where: eq(users.id, user.id) });
  const r = await db.execute(sql`select k.id from campaigns k join campaign_members m on m.campaign_id = k.id
    where m.user_id = ${user.id}::uuid and k.status = 'active' order by k.created_at`);
  const ids = (r.rows as { id: string }[]).map((x) => x.id);
  if (u?.dialerCampaignId && ids.includes(u.dialerCampaignId)) return u.dialerCampaignId;
  return ids.length === 1 ? ids[0]! : null;
}

/** O Administrador define a campanha de um comercial (passa a ser membro dela, se ainda não for). */
export async function setDialerCampaign(db: Db, by: PublicUser, userId: string, campaignId: string | null) {
  const u = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!u) throw new AuthError(404, "Utilizador não encontrado.");
  let label = "nenhuma";
  if (campaignId) {
    const k = await db.query.campaigns.findFirst({ where: eq(campaigns.id, campaignId) });
    label = k?.name ?? label;
    if (!k || k.status === "ended") throw new AuthError(400, "Escolha uma campanha ativa ou em pausa.");
    const m = await db.query.campaignMembers.findFirst({ where: and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId)) });
    if (!m) await db.insert(campaignMembers).values({ campaignId, userId });
  }
  await db.update(users).set({ dialerCampaignId: campaignId }).where(eq(users.id, userId));
  await db.insert(auditLog).values({ userId: by.id, action: "campanha_do_comercial", entity: "user", entityId: userId, details: label });
}

/** Lista para o Administrador: cada comercial e a campanha onde trabalha. */
export async function dialerAssignments(db: Db) {
  const r = await db.execute(sql`select u.id, u.name, u.role, u.dialer_campaign_id as "campaignId" from users u where u.active and u.role not in ('admin', 'lead_loader') order by u.name`);
  return r.rows as { id: string; name: string; role: string; campaignId: string | null }[];
}


/** Feedback anterior, mais recente primeiro: chamadas no CRM e histórico importado. */
export async function companyFeed(db: Db, companyId: string, limit = 20) {
  const r = await db.execute(sql`(
      select c.saved_at as at, u.name as "user", c.outcome_id as outcome, c.reason_id as reason, c.comment as text, 'call' as kind, false as imported
      from calls c join users u on u.id = c.user_id where c.company_id = ${companyId}::uuid and c.saved_at is not null
    ) union all (
      -- 26 nov: «Importado» só no que veio de uma importação (batch_id); o resto foi escrito no CRM.
      select n.at, case when n.batch_id is null then u.name else null end, null, null, n.text, n.kind, n.batch_id is not null
      from company_notes n left join users u on u.id = n.user_id where n.company_id = ${companyId}::uuid and n.kind in ('feedback', 'campaign', 'note')
    ) order by at desc limit ${limit}`);
  // Feedback anterior (18 nov): mostra sempre o resultado escolhido (e o motivo), antes do comentário.
  const cat = await getSetting(db, "catalogs");
  const label = (id: string | null, list: { id: string; label: string }[]) => (id ? list.find((x) => x.id === id)?.label ?? null : null);
  return (r.rows as { at: string; user: string | null; outcome: string | null; reason: string | null; text: string | null; kind: string; imported: boolean }[]).map(({ reason, ...x }) => (
    x.kind === "call" ? { ...x, text: [label(x.outcome, cat.outcomes as Outcome[]), label(reason, cat.reasons as Reason[]), x.text].filter(Boolean).join(" · ") || null } : x
  ));
}

/** Preview: saltar a empresa com motivo (fica no histórico); volta no dia útil seguinte. */
export async function skipEntry(db: Db, user: PublicUser, entryId: string, reason: string) {
  const e = await db.query.campaignEntries.findFirst({ where: eq(campaignEntries.id, entryId) });
  if (!e || e.lockedBy !== user.id) throw new AuthError(404, "Empresa não reservada para si.");
  // 26 nov: empresa com oportunidade em curso salta sem motivo (sem resultado nem tentativa; volta mais tarde).
  const inOpp = (await db.select({ id: opportunities.id }).from(opportunities).where(and(eq(opportunities.companyId, e.companyId), sql`${opportunities.stage} not in ('won','lost')`))).length > 0;
  if (inOpp && reason.trim().length < 5) reason = "Em oportunidade";
  if (reason.trim().length < 5) throw new AuthError(400, "Indique o motivo para saltar.");
  const k = (await db.query.campaigns.findFirst({ where: eq(campaigns.id, e.campaignId) }))!;
  const next = nextWorkingDayStart(new Date());
  await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: next }).where(eq(campaignEntries.id, entryId));
  await db.insert(companyNotes).values({ companyId: e.companyId, kind: "note", userId: user.id, text: `Saltada na campanha «${k.name}»: ${reason.trim()}` });
}

/** Follow-up a partir do Ligar (26 nov): só em empresas com oportunidade em curso; sai da fila até à hora marcada. */
export async function followUpEntry(db: Db, user: PublicUser, entryId: string, at: Date) {
  const e = await db.query.campaignEntries.findFirst({ where: eq(campaignEntries.id, entryId) });
  if (!e || e.lockedBy !== user.id) throw new AuthError(404, "Empresa não reservada para si.");
  const opp = (await db.select().from(opportunities).where(and(eq(opportunities.companyId, e.companyId), sql`${opportunities.stage} not in ('won','lost')`)))[0];
  if (!opp) throw new AuthError(400, "O follow-up só existe em empresas com oportunidade em curso.");
  if (at.getTime() < Date.now() - 60_000) throw new AuthError(400, "Escolha uma data futura.");
  const when = nextWorkingMoment(at);
  await queueFollowUp(db, e.companyId, user.id, when, e.id);
  await db.update(opportunities).set({ lastActivityAt: new Date() }).where(eq(opportunities.id, opp.id));
  await db.insert(companyNotes).values({ companyId: e.companyId, kind: "note", userId: user.id, text: `Follow-up de chamada marcado para ${when.toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Lisbon" })} (sem ligar)` });
  return { at: when.toISOString() };
}

/**
 * Chamada sem resultado (24 nov): ligar ao cliente durante a proposta (Em cliente). Não conta como chamada de campanha;
 * fica no histórico com a duração (ou «não atendeu») e uma nota opcional.
 */
export async function closeCallWithoutResult(db: Db, user: PublicUser, callId: string, note?: string, opportunityId?: string) {
  const c = await db.query.calls.findFirst({ where: eq(calls.id, callId) });
  if (!c || c.userId !== user.id) throw new AuthError(404, "Chamada não encontrada.");
  if (c.savedAt) return;
  if (!c.endedAt) await queueHangup(db, user.id, callId);
  const ended = c.endedAt ?? new Date();
  const secs = Math.max(0, Math.round((ended.getTime() - c.startedAt.getTime()) / 1000));
  await db.update(calls).set({ endedAt: ended, savedAt: new Date(), effect: "client_work" }).where(eq(calls.id, callId));
  const dur = c.answered === false ? "não atendeu" : `${Math.floor(secs / 60)} min ${String(secs % 60).padStart(2, "0")} s`;
  // 02 dez: chamada feita a partir de uma oportunidade (Oportunidades › Ligar): sem resultado de campanha; a nota de
  // feedback, se houver, conta como atividade da oportunidade (recomeça a contagem dos sete dias).
  if (opportunityId) {
    const o = await db.query.opportunities.findFirst({ where: eq(opportunities.id, opportunityId) });
    if (!o || o.companyId !== c.companyId) throw new AuthError(404, "Oportunidade não encontrada.");
    const text = note?.trim() ?? "";
    if (text.length >= 3) await db.update(opportunities).set({ lastActivityAt: new Date() }).where(eq(opportunities.id, o.id));
    await db.insert(companyNotes).values({ companyId: c.companyId, kind: "note", userId: user.id, text: `Chamada da oportunidade${o.nosOp ? ` · OP ${o.nosOp}` : ""} · ${dur}${text ? ` · ${text}` : ""}` });
    return;
  }
  const cur = (await db.execute(sql`select op_code as "op" from time_entries where user_id = ${user.id}::uuid and ended_at is null and state = 'client' limit 1`)).rows[0] as { op?: string } | undefined;
  // 02 dez: fora do «Em cliente» (Agenda, ficha, recebida) é uma chamada com nota de feedback, sem resultado de campanha.
  const what = cur ? `Chamada durante a proposta${cur.op ? ` · OP ${cur.op}` : ""}` : "Chamada · feedback";
  await db.insert(companyNotes).values({ companyId: c.companyId, kind: "note", userId: user.id, text: `${what} · ${dur}${note?.trim() ? ` · ${note.trim()}` : ""}` });
}

export async function releaseEntry(db: Db, user: PublicUser, entryId: string) {
  await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null }).where(and(eq(campaignEntries.id, entryId), eq(campaignEntries.lockedBy, user.id)));
}

export async function startCall(db: Db, user: PublicUser, input: { companyId: string; contactId?: string | null; entryId?: string | null; source: string; consultedNos?: boolean; phone?: string;
  /** 14/12/2026: a app marca o número ela própria (Agenda do telemóvel): não se manda o pedido ao telemóvel. */
  dialByDevice?: boolean;
  /** Chamada feita a partir de uma tarefa da Agenda: essa tarefa não entra na pergunta «fechar o agendamento seguinte». */
  taskId?: string }) {
  // 21/12/2026: «Não contactar» (oposição) — nunca se liga, venha a empresa de onde vier (Ligar, Agenda, ficha, app).
  // Só a chamada recebida (o cliente é que ligou) fica registada. O Administrador retira a marca na ficha, com motivo.
  if (input.source !== "recebida") {
    const dnc = await db.query.companies.findFirst({ where: eq(companies.id, input.companyId), columns: { doNotContact: true } });
    if (dnc?.doNotContact) {
      if (input.entryId) await db.update(campaignEntries).set({ status: "removed", lockedBy: null, lockedUntil: null }).where(and(eq(campaignEntries.companyId, input.companyId), eq(campaignEntries.status, "pending")));
      throw new AuthError(409, "Empresa marcada «Não contactar»: não pode ligar. Passe à seguinte.");
    }
  }
  // Fora de «A trabalhar» não se marcam chamadas de campanha; depois de mudar de campanha, a chamada volta a pôr a trabalhar.
  if (input.entryId) {
    const st = await currentState(db, user.id);
    if (st === "break" || st === "training" || st === "office" || st === "client") throw new AuthError(409, {
      break: "Está em intervalo. Volte a «A trabalhar» para ligar.", training: "Está em formação. O Chefe de Equipa ou o Administrador termina a formação.",
      office: "Está em Office. Volte a «A trabalhar» para ligar.", client: "Está em cliente. Carregue em «Terminar» para voltar a ligar.",
    }[st]);
    if (st !== "working") await setState(db, user, user.id, "working");
  }
  let phone: string | null = null;
  if (input.contactId) {
    const ct = await db.query.companyContacts.findFirst({ where: eq(companyContacts.id, input.contactId) });
    if (!ct || ct.companyId !== input.companyId) throw new AuthError(400, "Contacto inválido.");
    phone = ct.value;
  }
  if (!phone && input.source === "recebida" && input.phone) phone = input.phone.replace(/\D/g, "").slice(-9);

  let campaignId: string | null = null;
  if (input.entryId) {
    const e = await db.query.campaignEntries.findFirst({ where: eq(campaignEntries.id, input.entryId) });
    if (!e || e.companyId !== input.companyId) throw new AuthError(400, "Entrada de campanha inválida.");
    campaignId = e.campaignId;
    // Preview (clientes atuais): antes de ligar, o comercial confirma que consultou a NOS.
    const k = await db.query.campaigns.findFirst({ where: eq(campaigns.id, e.campaignId) });
    // 02 dez: só no ecrã Ligar (onde existe a caixa); da Agenda/ficha a chamada liga-se à entrada sem esta confirmação.
    if (k?.dialMode === "preview" && ["new", "current"].includes(input.source) && !input.consultedNos) throw new AuthError(400, "Confirme «Consultei a NOS» antes de ligar.");
    await db.update(campaignEntries).set({ lockedBy: user.id, lockedUntil: minutes(LOCK_MINUTES * 3) }).where(eq(campaignEntries.id, e.id));
  }
  // Religar a mesma empresa antes de guardar o resultado (18 nov): a chamada anterior conta como a mesma (não entra no rating)
  // e o tempo de registo fica em pausa — continua de onde estava, não recomeça.
  let priorResultSeconds = 0;
  const prev = (await db.execute(sql`select id, ended_at as "endedAt", details from calls where user_id = ${user.id}::uuid and company_id = ${input.companyId}::uuid
    and saved_at is null and started_at > now() - interval '30 minutes' order by started_at desc limit 1`)).rows[0] as { id: string; endedAt: string | null; details: Record<string, unknown> | null } | undefined;
  if (prev) {
    const ended = prev.endedAt ? new Date(prev.endedAt) : new Date();
    priorResultSeconds = Number(prev.details?.priorResultSeconds ?? 0) + Math.max(0, Math.round((Date.now() - ended.getTime()) / 1000));
    await db.update(calls).set({ endedAt: ended, savedAt: new Date(), effect: "redial", outcomeId: null }).where(eq(calls.id, prev.id));
  }
  const details: Record<string, unknown> = {};
  if (input.consultedNos) details.consultedNos = true;
  if (input.taskId) details.fromTaskId = input.taskId;
  if (prev) { details.priorResultSeconds = priorResultSeconds; details.redialOf = prev.id; }
  const [c0] = await db.insert(calls).values({ companyId: input.companyId, campaignId, entryId: input.entryId ?? null, userId: user.id, contactId: input.contactId ?? null, phone, source: input.source, details: Object.keys(details).length ? details : null }).returning({ id: calls.id, startedAt: calls.startedAt });
  // Com o telemóvel emparelhado e ligado, o próprio telemóvel marca o número (app BASECOM, Fase 4).
  // Chamada recebida (já atendida no telemóvel): não marca; o fim chega com o aviso do telemóvel.
  const viaPhone = input.source === "recebida" || input.dialByDevice ? true : phone ? await queueDial(db, user.id, c0!.id, phone) : false;
  return { ...c0!, viaPhone, priorResultSeconds };
}

export async function endCall(db: Db, user: PublicUser, callId: string) {
  const c = await db.query.calls.findFirst({ where: eq(calls.id, callId) });
  if (!c || c.userId !== user.id) throw new AuthError(404, "Chamada não encontrada.");
  if (!c.endedAt) await db.update(calls).set({ endedAt: new Date() }).where(eq(calls.id, callId));
  // Chamada feita pelo telemóvel: o telemóvel desliga também.
  await queueHangup(db, user.id, callId);
  return { endedAt: c.endedAt ?? new Date() };
}

/** «Fechar sem registar» (18 nov): só numa chamada que não foi atendida (marcada por engano); não conta no dia. */
export async function discardCall(db: Db, user: PublicUser, callId: string, opts: { keepPhone?: boolean } = {}) {
  const c = await db.query.calls.findFirst({ where: eq(calls.id, callId) });
  if (!c || c.userId !== user.id) throw new AuthError(404, "Chamada não encontrada.");
  if (c.savedAt) throw new AuthError(409, "O resultado desta chamada já foi registado.");
  if (c.answered) throw new AuthError(409, "A chamada foi atendida: registe o resultado.");
  // 28/12/2026 (Catarina): a cancelar porque entrou uma chamada, o telemóvel NÃO desliga — no Android «desligar» com uma
  // chamada a tocar recusa a que está a entrar (perdiam-se as duas). Ao atender a que entrou, o telemóvel troca sozinho.
  if (!c.endedAt && !opts.keepPhone) await queueHangup(db, user.id, callId);
  await db.update(calls).set({ endedAt: c.endedAt ?? new Date(), savedAt: new Date(), effect: "discarded" }).where(eq(calls.id, callId));
  // Volta ao início da fila, sem contar tentativa (ex.: cancelada porque entrou uma chamada).
  if (c.entryId) await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: new Date() }).where(and(eq(campaignEntries.id, c.entryId), eq(campaignEntries.status, "pending")));
}

export type ResultInput = {
  outcomeId: string; reasonId?: string; comment?: string;
  /** Data indicada pelo comercial (fim da fidelização, data da renovação, callback, próxima ação). */
  date?: string; at?: string; forMe?: boolean; nextAction?: string; services?: string; decisorName?: string;
  competitor?: { operator?: string; renewalDate?: string; text?: string };
  /** Clientes NOS sem carteira e sem NC/FC: o comercial identifica no resultado. */
  /** NN (18 nov): afinal não é cliente → passa a ex-cliente. */
  walletKind?: "NC" | "FC" | "NN";
  /** «Mudar de decisor» na abertura: fica nos Contactos como decisor principal. */
  newDecisor?: { salutation?: string | null; name: string };
  /** Proposta enviada e Venda fechada: código da oportunidade na NOS (7 algarismos); a seguir começa o tempo «Em cliente». */
  opCode?: string;
  /** 18/12/2026: resposta à pergunta «cliente com outra OP aberta» (alterar a OP ou nova oportunidade). */
  opChoice?: OpChoice;
  /** Proposta enviada e Venda fechada: tipos de venda e valor de cada um (€/mês), para o Pipeline e a previsão de pontos. */
  saleTypes?: SaleTypes;
  /** Próxima ação (18 nov): follow-up por chamada, SMS, email ou WhatsApp, com a data em «at». */
  followUp?: FollowUp;
  /** 25 nov: informação do cliente (L2B) — obrigatória na recusa depois de proposta e em «Fidelizado recentemente». */
  l2b?: L2BInput;
  /** 07/12/2026: «Agendar reunião (Gestor Comercial)» — reunião ou pedido para ligar, na Agenda do Gestor Comercial. */
  meeting?: FieldMeeting;
  /** 14/12/2026: «Data futura» do Gestor Comercial (data e motivo escritos por ele; não é recusa). */
  futureDate?: boolean;
};
/** Resultados que pedem a OP e abrem o trabalho em cliente. */
export const CLIENT_WORK: Record<string, WorkKind> = { proposal_sent: "proposal", sale: "sale" };

/** Recusas por outro operador (fidelizado ou renovou): a nova abordagem é na data que o cliente sugerir, não automática. */
const OPERATOR_REASONS = ["loyalty_end", "new_contract"];
/** Resultados sem conversa com o cliente. */
export const NO_CONTACT = ["no_answer", "busy", "voicemail", "wrong_number"];

/** Regista o resultado e executa as consequências automáticas do catálogo. */
export async function saveResult(db: Db, user: PublicUser, callId: string, input: ResultInput) {
  const call = await db.query.calls.findFirst({ where: eq(calls.id, callId) });
  if (!call || call.userId !== user.id) throw new AuthError(404, "Chamada não encontrada.");
  if (call.savedAt) throw new AuthError(409, "O resultado desta chamada já foi registado.");
  const cat = await getSetting(db, "catalogs");
  const outcome = (cat.outcomes as Outcome[]).find((o) => o.id === input.outcomeId && o.active);
  if (!outcome) throw new AuthError(400, "Resultado desconhecido.");
  const reason = input.reasonId ? (cat.reasons as Reason[]).find((r) => r.id === input.reasonId && r.active) : undefined;
  // 14/12/2026: o Gestor Comercial tem a Recusa (regras de sempre) e, à parte, a «Data futura»: uma data e o motivo
  // escritos por ele; nessa data fica uma tarefa «Ligar» na Agenda dele. Não é recusa (efeito «future_date»).
  if (input.futureDate && !user.fieldSales) throw new AuthError(403, "A «Data futura» é só do Gestor Comercial.");
  const future = !!input.futureDate && outcome.effect === "not_interested";
  if (future && (!input.at || new Date(input.at) <= new Date())) throw new AuthError(400, "Indique a data futura para voltar a ligar.");
  if (future && !input.comment?.trim()) throw new AuthError(400, "Escreva o motivo da data futura.");
  if (outcome.effect === "not_interested" && !reason && !future) throw new AuthError(400, "Escolha o motivo da recusa.");
  if (reason?.effect === "other" && !input.comment?.trim()) throw new AuthError(400, "No motivo «Outro», a descrição é obrigatória.");
  if (outcome.effect === "call_later" && !input.at) throw new AuthError(400, "Indique a data e a hora para voltar a ligar.");
  if (outcome.effect === "call_later") {
    const lim = await getSetting(db, "timeLimits");
    if (new Date(input.at!) > callbackLimit(new Date(), lim.callbackMaxMonths ?? 1)) throw new AuthError(400, `O callback é no máximo a ${lim.callbackMaxMonths ?? 1} mês. Para mais tarde, registe como Recusa.`);
  }
  // Proposta enviada (17 nov): no resultado só a OP; a próxima ação, os tipos, o valor e o canal pedem-se ao «Guardar e fechar».
  if (["interested", "negotiating"].includes(outcome.effect) && (!input.at || !input.followUp)) throw new AuthError(400, "Escolha a próxima ação (follow-up) e a data.");
  const workKind = CLIENT_WORK[outcome.effect];
  if (workKind && !OP_CODE.test(input.opCode?.trim() ?? "")) throw new AuthError(400, "Indique a OP (7 algarismos), como no programa da NOS.");
  // Em negociação: o valor da proposta é obrigatório (sem valor não se contabiliza).
  if (outcome.effect === "negotiating") { const e = saleTypesError(input.saleTypes ?? {}); if (e) throw new AuthError(400, e); }
  const field = outcome.effect === "field_meeting" ? await checkFieldMeeting(db, input.meeting, call.companyId) : undefined;
  if (reason && OPERATOR_REASONS.includes(reason.effect)) {
    if (!input.competitor?.operator) throw new AuthError(400, "Indique a operadora atual do cliente.");
    if (!input.date) throw new AuthError(400, "Indique a data de fim da fidelização.");
    // 20 nov: o fim de fidelização é sempre uma data futura (a partir de amanhã), exceto NS/NR.
    if (input.date !== NSNR && input.date <= lisbonDay(new Date())) throw new AuthError(400, "O fim de fidelização tem de ser uma data futura.");
  }

  const now = new Date();
  const endedAt = call.endedAt ?? now;
  const resultSeconds = Math.max(0, Math.round((now.getTime() - endedAt.getTime()) / 1000)) + Number((call.details as { priorResultSeconds?: number } | null)?.priorResultSeconds ?? 0);
  const co = (await db.query.companies.findFirst({ where: eq(companies.id, call.companyId) }))!;
  // NC/FC só se pede quando houve conversa (não se pede num «Não atendeu», «Ocupado», voicemail ou número errado).
  // 25 nov: recusas simples (ex.: à abordagem, tem gestor) fecham só com o motivo, sem ir ao programa; a recusa depois
  // de proposta e «Fidelizado recentemente» pedem a informação do cliente (L2B) e o NC/FC.
  const openOpp = (await db.select().from(opportunities).where(and(eq(opportunities.companyId, co.id), sql`${opportunities.stage} not in ('won','lost')`)).orderBy(desc(opportunities.createdAt)))[0];
  const afterProposal = !future && outcome.effect === "not_interested" && !!openOpp && AFTER_PROPOSAL.includes(openOpp.stage) && !isNN(openOpp.saleTypes, co.accountType);
  const recentNos = !future && outcome.effect === "not_interested" && reason?.effect === "recent_nos";
  const l2b = recentNos ? checkL2B(input.l2b, { contract: true, left: true }) : afterProposal ? checkL2B(input.l2b, { left: true }) : undefined;
  const simpleRefusal = outcome.effect === "not_interested" && !recentNos && !afterProposal;
  const needsKind = co.accountType === "client" && !co.ownerId && !co.walletKindConfirmed && !NO_CONTACT.includes(outcome.effect) && !simpleRefusal;
  if (needsKind && !input.walletKind) throw new AuthError(400, "Cliente sem NC/FC: identifique se é NC ou FC.");
  const entry = call.entryId ? await db.query.campaignEntries.findFirst({ where: eq(campaignEntries.id, call.entryId) }) : undefined;
  const a = cat.attempts;
  const taskOwner = co.ownerId ?? user.id;
  const summary: string[] = [];

  // 22/12/2026: esta chamada é o próprio follow-up (pelo Ligar à hora marcada ou pela tarefa da Agenda)? Então fecha o outro lado.
  const fromTaskId = (call.details as { fromTaskId?: string } | null)?.fromTaskId ?? null;
  const fromFuTask = fromTaskId ? (await db.query.tasks.findFirst({ where: eq(tasks.id, fromTaskId) }))?.origin === FOLLOWUP_ORIGIN : false;
  const fuEntry = entry?.lastOutcome === "followup_call" && !!entry.nextAt && entry.nextAt.getTime() <= now.getTime() + 30 * 60_000;

  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    if (fromFuTask || fuEntry) await clearFollowUp(t, co.id, user.id, { tasks: true, entries: true, exceptEntryId: entry?.id });
    await tx.update(calls).set({
      endedAt, outcomeId: outcome.id, effect: future ? "future_date" : outcome.effect, reasonId: reason?.id ?? null, comment: input.comment?.trim() || null,
      details: { ...((call.details as Record<string, unknown> | null) ?? {}), date: input.date, at: input.at, forMe: input.forMe, nextAction: input.nextAction, followUp: input.followUp, services: input.services, decisorName: input.decisorName, competitor: input.competitor },
      savedAt: now, resultSeconds,
    }).where(eq(calls.id, callId));

    if (needsKind && input.walletKind && input.walletKind !== "NN") {
      await tx.update(companies).set({ walletKind: input.walletKind, walletKindConfirmed: true, updatedAt: now }).where(eq(companies.id, co.id));
      await tx.insert(companyNotes).values({ companyId: co.id, kind: "wallet", text: `Identificada como ${input.walletKind}.`, userId: user.id });
    }
    if (input.newDecisor?.name.trim()) {
      const nd = { salutation: input.newDecisor.salutation?.trim() || null, name: input.newDecisor.name.trim() };
      const people = await tx.select().from(companyContacts).where(and(eq(companyContacts.companyId, co.id), sql`${companyContacts.personName} is not null`));
      const same = people.find((p) => p.personName!.toLowerCase() === nd.name.toLowerCase());
      await tx.update(companyContacts).set({ isPrimary: false }).where(and(eq(companyContacts.companyId, co.id), eq(companyContacts.kind, "person")));
      if (same?.kind === "person") await tx.update(companyContacts).set({ isPrimary: true, salutation: nd.salutation ?? same.salutation }).where(eq(companyContacts.id, same.id));
      else if (!same || same.kind !== "person") await tx.insert(companyContacts).values({ companyId: co.id, kind: "person", value: nd.name, personName: nd.name, salutation: nd.salutation, isPrimary: true });
      await tx.insert(companyNotes).values({ companyId: co.id, kind: "note", userId: user.id, text: `Novo decisor indicado na chamada: ${nd.salutation ? nd.salutation + " " : ""}${nd.name}` });
    }
    // Decisor indicado em «Decisor ausente».
    if (input.decisorName?.trim()) await tx.insert(companyNotes).values({ companyId: co.id, kind: "note", userId: user.id, text: `Decisor: ${input.decisorName.trim()}` });
    // Chamada atendida: os contactos e o decisor ficam confirmados (a importação deixa de os alterar).
    if (!NO_CONTACT.includes(outcome.effect) || input.newDecisor) await tx.update(companies).set({ contactsLockedAt: sql`coalesce(${companies.contactsLockedAt}, now())` }).where(eq(companies.id, co.id));
    // Primeira chamada atendida: a empresa sai das outras campanhas onde estava por trabalhar (fica só nesta).
    if (entry && !NO_CONTACT.includes(outcome.effect)) {
      await tx.update(campaignEntries).set({ status: "removed", lockedBy: null, lockedUntil: null })
        .where(and(eq(campaignEntries.companyId, co.id), eq(campaignEntries.status, "pending"), sql`${campaignEntries.id} <> ${entry.id}::uuid`, sql`not ${futureFollowUp}`));
    }
    // 20 nov: resultado com conversa fora da campanha (ficha, chamada recebida): a empresa sai de todas as campanhas
    // (como se fosse no Ligar). Um callback ou follow-up criado neste resultado entra a seguir.
    if (!entry && !NO_CONTACT.includes(outcome.effect)) {
      await tx.update(campaignEntries).set({ status: "done", lastOutcome: outcome.id, lastAttemptAt: now, lockedBy: null, lockedUntil: null })
        .where(and(eq(campaignEntries.companyId, co.id), eq(campaignEntries.status, "pending"), sql`not ${futureFollowUp}`));
    }
    // 26 nov: nova conversa sem recusa (callback, interesse, proposta…): o prazo de uma recusa antiga deixa de valer.
    if (!NO_CONTACT.includes(outcome.effect) && !["not_interested", "company_closed", "do_not_contact", "redial", "discarded"].includes(outcome.effect) && co.campaignEligibleFrom)
      await tx.update(companies).set({ campaignEligibleFrom: null }).where(eq(companies.id, co.id));
    // 10 dez: uma só linha no histórico por chamada (resultado, motivo, operadora, próximo contacto e comentário).
    const cp = input.competitor;
    const opRefusal = outcome.effect === "not_interested" && reason && OPERATOR_REASONS.includes(reason.effect) && cp?.operator
      ? operatorRefusalNote(cp.operator, input.date && input.date !== NSNR ? input.date : null, reason.monthsBefore ?? 4, reason.unknownMonths ?? 6) : null;
    const end = input.date ?? cp?.renewalDate;
    const competitorText = opRefusal ?? (cp?.operator || end ? [cp?.operator, end && end !== NSNR && `fim de fidelização ${end.slice(0, 10).split("-").reverse().join("/")}`].filter(Boolean).join(" · ") : null);
    // Conversa nova: o recontacto que estava marcado deixa de valer (uma nova recusa volta a marcá-lo).
    if (!NO_CONTACT.includes(outcome.effect) && (co.recontactAt || co.recontactReason)) await tx.update(companies).set({ recontactAt: null, recontactReason: null }).where(eq(companies.id, co.id));
    const note = [future ? `Data futura ${new Date(input.at!).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon" })}` : outcome.label, reason?.label, competitorText, cp?.text?.trim(), input.comment?.trim()].filter(Boolean).join(" · ");
    await tx.insert(companyNotes).values({ companyId: co.id, kind: "call", text: note, userId: user.id });

    // Tentativas desta empresa nesta campanha, hoje (Lisboa).
    const today = lisbonDay(now);
    const todays = entry ? (await tx.select({ s: calls.startedAt }).from(calls).where(and(eq(calls.entryId, entry.id), sql`${calls.savedAt} is not null`))).filter((x) => lisbonDay(x.s) === today).length : 0;
    const setEntry = async (patch: Partial<typeof campaignEntries.$inferInsert>) => {
      if (!entry) return;
      await tx.update(campaignEntries).set({ lastAttemptAt: now, lastOutcome: outcome.id, lockedBy: null, lockedUntil: null, ...patch }).where(eq(campaignEntries.id, entry.id));
    };
    const retry = async (minutesLater: number, countAttempt = true) => {
      const attempts = (entry?.attempts ?? 0) + (countAttempt ? 1 : 0);
      // 18 nov: a empresa nunca sai da fila por tentativas — vai para o fim (quarentena) e fica lá.
      if (attempts >= a.maxAttemptsTotal) { await quarantine(); return; }
      const next = todays >= a.maxAttemptsPerDay ? nextWorkingDayStart(now) : nextWorkingMoment(minutes(minutesLater, now));
      await setEntry({ attempts, nextAt: next });
      summary.push(`Nova tentativa ${next.toISOString()}`);
    };
    /**
     * Não atende / voicemail (18 nov): ao fim de X tentativas sem resposta (4) o número fica em quarentena e entra o seguinte;
     * sem mais números, a empresa vai para o fim da fila (volta a tentar todos os números quando lá chegar).
     */
    const noReply = async (label: string) => {
      if (call.contactId) {
        const ct = await tx.query.companyContacts.findFirst({ where: eq(companyContacts.id, call.contactId) });
        const since = ct?.noReplyResetAt ?? new Date(0);
        const n = (await tx.select({ id: calls.id }).from(calls).where(and(eq(calls.contactId, call.contactId), inArray(calls.effect, ["no_answer", "voicemail"]), sql`${calls.startedAt} >= ${since.toISOString()}::timestamptz`))).length;
        if (n >= a.maxVoicemailsPerNumber) {
          await tx.update(companyContacts).set({ status: "exhausted", statusNote: label }).where(eq(companyContacts.id, call.contactId));
          await tx.insert(companyNotes).values({ companyId: co.id, kind: "note", userId: user.id, text: `${ct?.value ?? "Número"}: ${label.toLowerCase()} (${n} tentativas) — passa ao número seguinte.` });
          summary.push(`Número em quarentena (${label})`);
          if (await anotherValidPhone()) { await setEntry({ attempts: (entry?.attempts ?? 0) + 1, nextAt: nextWorkingMoment(minutes(a.noAnswerRetryMinutes, now)) }); return; }
          await quarantine(); return;
        }
      }
      await retry(a.noAnswerRetryMinutes);
    };
    /** Todos os números sem resposta: fim da fila, com os números outra vez disponíveis para a próxima volta. */
    const quarantine = async () => {
      await tx.update(companyContacts).set({ status: "valid", noReplyResetAt: now }).where(and(eq(companyContacts.companyId, co.id), eq(companyContacts.kind, "phone"), eq(companyContacts.status, "exhausted")));
      await setEntry({ attempts: 0, nextAt: null, quarantined: true });
      summary.push("Sem resposta em nenhum número: vai para o fim da fila");
    };
    const anotherValidPhone = async () => (await tx.select({ id: companyContacts.id }).from(companyContacts)
      .where(and(eq(companyContacts.companyId, co.id), eq(companyContacts.kind, "phone"), eq(companyContacts.status, "valid")))).length > 0;
    const leaveAllCampaigns = () => tx.update(campaignEntries).set({ status: "removed", lockedBy: null, lockedUntil: null }).where(and(eq(campaignEntries.companyId, co.id), eq(campaignEntries.status, "pending")));
    const task = (type: string, dueAt: Date, description: string, assignedTo = taskOwner, opportunityId?: string) =>
      tx.insert(tasks).values({ companyId: co.id, type, assignedTo, dueAt, description, origin: "call", callId, opportunityId: opportunityId ?? null, createdBy: user.id });
    const opportunity = async (stage: string) => {
      const nosOp = workKind ? input.opCode!.trim() : undefined;
      // 18/12/2026: a mesma OP nunca dá duas oportunidades; outra OP com uma aberta → pergunta (alterar ou nova).
      const open = nosOp
        ? await opportunityForOp(tx as unknown as Db, co.id, nosOp, user.id, input.opChoice)
        : (await tx.select().from(opportunities).where(and(eq(opportunities.companyId, co.id), sql`${opportunities.stage} not in ('won','lost')`)).orderBy(desc(opportunities.createdAt)))[0];
      const value = input.saleTypes && !saleTypesError(input.saleTypes) ? { saleTypes: input.saleTypes, proposedValue: String(proposalValue(input.saleTypes)) } : {};
      // Já Ganha com esta OP (ex.: venda fechada antes no Em cliente): fica como está, não se cria outra.
      if (open && (open.stage === "won" || open.stage === "lost") && stage !== "won") return open.id;
      if (open?.stage === "won") return open.id;
      if (open) { await tx.update(opportunities).set({ stage, services: input.services ?? open.services, lastActivityAt: now, ...(stage !== open.stage ? { stageChangedAt: now } : {}), ...(nosOp ? { nosOp } : {}), ...value }).where(eq(opportunities.id, open.id)); return open.id; }
      const [o] = await tx.insert(opportunities).values({ companyId: co.id, ownerId: co.ownerId ?? user.id, stage, services: input.services ?? null, nosOp: nosOp ?? null, ...value }).returning({ id: opportunities.id });
      return o!.id;
    };

    switch (outcome.effect) {
      case "no_answer": await noReply("Não atende permanentemente"); break;
      case "busy": await retry(a.busyRetryMinutes); break;
      case "decisor_absent":
        await retry(a.noAnswerRetryMinutes, false); break;
      case "voicemail": await noReply("Voicemail permanente"); break;
      case "wrong_number":
        if (call.contactId) await tx.update(companyContacts).set({ status: "incorrect" }).where(eq(companyContacts.id, call.contactId));
        if (await anotherValidPhone()) { await setEntry({ nextAt: null }); summary.push("Próxima passagem usa o número seguinte"); }
        else {
          await setEntry({ status: "exhausted" });
          // 21/12/2026: sem número válido, sai também das outras campanhas onde estava à espera (não volta ao Ligar «Sem telefone»).
          await tx.update(campaignEntries).set({ status: "exhausted", lockedBy: null, lockedUntil: null }).where(and(eq(campaignEntries.companyId, co.id), eq(campaignEntries.status, "pending")));
          summary.push("Sem contacto válido");
        }
        break;
      case "call_later": {
        // Callbacks (17 nov): não vão para a Agenda; voltam à fila do mesmo comercial à hora marcada, à frente de tudo.
        // Sem campanha (ficha, chamada recebida): entram na campanha automática «Callbacks».
        const at = nextWorkingMoment(new Date(input.at!));
        if (entry) await setEntry({ assignedTo: user.id, nextAt: at });
        else {
          const kId = await callbacksCampaign(t, user.id);
          await tx.update(campaignEntries).set({ status: "removed" }).where(and(eq(campaignEntries.campaignId, kId), eq(campaignEntries.companyId, co.id), eq(campaignEntries.status, "pending")));
          await tx.insert(campaignEntries).values({ campaignId: kId, companyId: co.id, assignedTo: user.id, nextAt: at, lastOutcome: "call_later", lastAttemptAt: now });
        }
        summary.push(`Callback ${at.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`);
        break;
      }
      case "not_interested": {
        if (future) {
          // Gestor Comercial: sem recusa — a oportunidade e o resto ficam como estão; tarefa «Ligar» na Agenda dele.
          await setEntry({ status: "done" });
          const day = nextWorkingMoment(new Date(input.at!));
          await tx.update(companies).set({ campaignEligibleFrom: lisbonDay(day), updatedAt: now }).where(eq(companies.id, co.id));
          await task("Ligar", day, `Data futura · ${input.comment!.trim()}`, user.id);
          summary.push(`Data futura ${day.toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon" })}`);
          break;
        }
        await setEntry({ status: "done" });
        // 26 nov: a recusa anula tudo o que estava em espera (outras campanhas, callbacks, «Não atende», tarefas de vendas)
        // e fecha a oportunidade em curso como Perdida, com o mesmo motivo.
        await cancelPendingWork(tx as unknown as Db, co.id, { exceptEntryId: entry?.id });
        await tx.update(opportunities).set({ stage: "lost", lostReasonId: reason!.id, closedAt: now, closedBy: user.id, closedVia: "call", lastActivityAt: now })
          .where(and(eq(opportunities.companyId, co.id), sql`${opportunities.stage} not in ('won','lost')`));
        const r = reason!;
        // NS/NR (cliente não refere o fim da fidelização): sem data; o contacto fica para daqui a X meses (6 por omissão).
        const known = input.date && input.date !== NSNR ? input.date : null;
        const base = known ? new Date(`${known}T00:00:00Z`) : null;
        const byOperator = OPERATOR_REASONS.includes(r.effect);
        // Por outra operadora: só a data de fim; o contacto fica marcado X meses antes (4 por omissão, configurável).
        const nc = nextContactFor(r, now, base);
        const patch: Partial<typeof companies.$inferInsert> = {};
        if (byOperator && known) patch.loyaltyEnd = known;
        if (byOperator && input.competitor?.operator && input.competitor.operator !== NSNR) patch.operator = input.competitor.operator;
        if (nc.eligibleAt) patch.campaignEligibleFrom = nc.eligibleAt.toISOString().slice(0, 10);
        // Fidelizado recentemente (25 nov): volta a ligar 8 meses depois do início do contrato (a 28 de 36, a 16 de 24).
        // 10/12/2026: na data, a empresa entra na fila «Recontactos» do Ligar (qualquer comercial de atendimento), em vez
        // de uma tarefa na Agenda ou de ficar só livre para campanhas. Vale para todos os motivos com prazo.
        let recontact: Date | null = nc.at ?? nc.eligibleAt;
        const refused = now.toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon" });
        let why = `${r.label} · recusou a ${refused}`;
        if (byOperator) why = `${input.competitor?.operator && input.competitor.operator !== NSNR ? input.competitor.operator : "Outra operadora"} · ${known ? `fim de fidelização ${known.split("-").reverse().join("/")}` : "fim de fidelização NS/NR"} · recusou a ${refused}`;
        if (recentNos && l2b) {
          const rl = recentLoyalty(now, l2b.contractMonths!, l2b.monthsLeft!, r.contactAfterMonths ?? 8);
          patch.campaignEligibleFrom = rl.contactAt.toISOString().slice(0, 10);
          recontact = rl.contactAt;
          why = `Refidelização NOS · contrato de ${l2b.contractMonths} meses · recusou a ${refused}`;
        }
        // Decisor indeciso: até à data também não entra noutras campanhas (evita duas chamadas).
        if (r.effect === "followup_task" && nc.at) patch.campaignEligibleFrom = nc.at.toISOString().slice(0, 10);
        // 14/12/2026: mínimo de X dias (45 por omissão) antes de voltar a cair no Ligar — insistir, mas não logo.
        // (O «Decisor indeciso» fica de fora: aí é o comercial que escolhe a data.)
        if (r.effect !== "company_closed" && r.effect !== "followup_task") {
          const minDays = (cat.opportunities as OpportunityRules).refusalMinDays ?? 45;
          const floor = refusalFloor(null, now, minDays);
          if (!patch.campaignEligibleFrom || patch.campaignEligibleFrom < lisbonDay(floor)) patch.campaignEligibleFrom = lisbonDay(floor);
          if (recontact) recontact = refusalFloor(recontact, now, minDays);
        }
        if (recontact && r.effect !== "company_closed" && r.effect !== "other") { patch.recontactAt = lisbonDay(recontact > now ? recontact : now); patch.recontactReason = why; }
        if (l2b) await applyL2B(tx as unknown as Db, co.id, user.id, l2b, l2b.monthsLeft ?? null, recentNos ? "fidelizado recentemente" : "recusa depois de proposta");
        if (r.effect === "company_closed") { patch.inactive = true; await leaveAllCampaigns(); }
        // Insatisfeito NOS: como o RGPD, mas até uma data — sai de todas as campanhas e não volta antes dela.
        if (r.effect === "dissatisfied" && nc.eligibleAt) { patch.dissatisfiedUntil = nc.eligibleAt.toISOString().slice(0, 10); await leaveAllCampaigns(); }
        if (Object.keys(patch).length) await tx.update(companies).set({ ...patch, updatedAt: now }).where(eq(companies.id, co.id));
        if (r.effect === "other" && input.at) await task("Ligar", nextWorkingMoment(new Date(input.at)), input.comment!.trim());
        summary.push(`Fora da campanha: ${r.label}`);
        break;
      }
      case "interested": case "proposal_sent": case "negotiating": {
        const stage = outcome.effect === "interested" ? "interest" : outcome.effect === "proposal_sent" ? "proposal" : "negotiation";
        const oppId = await opportunity(stage);
        if (input.at && input.followUp) {
          // Follow-up chamada: volta à fila do comercial à hora marcada; SMS, email e WhatsApp: Agenda.
          if (input.followUp === "call") { await queueFollowUp(tx as unknown as Db, co.id, user.id, nextWorkingMoment(new Date(input.at)), entry?.id, { callId, opportunityId: oppId }); summary.push("Follow-up chamada na sua fila e na Agenda"); break; }
          await task(followUpLabel(input.followUp), nextWorkingMoment(new Date(input.at)), followUpLabel(input.followUp), co.ownerId ?? user.id, oppId);
        }
        await setEntry({ status: "done" });
        summary.push(input.at ? "Oportunidade e tarefa de seguimento criadas" : "Oportunidade criada");
        break;
      }
      case "sale": {
        // Conquista da carteira no fecho do primeiro negócio (fluxo 5.1); o registo da venda chega no Arranque B.
        if (!co.ownerId) {
          await tx.update(companies).set({ ownerId: user.id, updatedAt: now }).where(eq(companies.id, co.id));
          await tx.insert(walletChanges).values({ companyId: co.id, toOwnerId: user.id, kind: "conquest", effectiveFrom: now.toISOString().slice(0, 10), status: "applied", reason: "Primeira venda", createdBy: user.id, appliedAt: now });
          summary.push("Empresa conquistada para a sua carteira");
        }
        await cancelPendingWork(tx as unknown as Db, co.id, { exceptEntryId: entry?.id, allTasks: true });
        await opportunity("won").then((id) => tx.update(opportunities).set({ closedAt: now, closedBy: user.id, closedVia: "call" }).where(and(eq(opportunities.id, id), isNull(opportunities.closedAt))));
        await setEntry({ status: "done" });
        break;
      }
      case "company_closed":
        await tx.update(companies).set({ inactive: true, updatedAt: now }).where(eq(companies.id, co.id));
        await leaveAllCampaigns(); summary.push("Empresa marcada como encerrada"); break;
      case "do_not_contact":
        await tx.update(companies).set({ doNotContact: true, updatedAt: now }).where(eq(companies.id, co.id));
        await tx.insert(auditLog).values({ userId: user.id, action: "nao_contactar_marcado", entity: "company", entityId: co.id, details: input.comment?.trim() || "Pedido do cliente numa chamada" });
        await leaveAllCampaigns(); summary.push("Bloqueada para todas as campanhas"); break;
      case "field_meeting":
        // 07/12/2026: só a reunião na Agenda do Gestor Comercial; a oportunidade e a carteira ficam como estão.
        summary.push(await writeFieldMeeting(t, user, co.id, input.meeting!, field!, callId));
        await setEntry({ status: "done" });
        break;
      case "other_wallet":
        // Não altera o responsável; o responsável é informado com uma tarefa.
        if (co.ownerId && co.ownerId !== user.id) await task("Outro", now, `Contacto registado por ${user.name}: ${note}`, co.ownerId);
        await setEntry({ status: "removed" }); summary.push("Responsável informado"); break;
    }
    if (resultSeconds > (await getSetting(t, "timeLimits")).resultSeconds) summary.push(`Resultado registado em ${resultSeconds} s`);
  });
  // Excesso no registo do resultado: avisa o Chefe de Equipa (e o Administrador, enquanto não há equipas).
  // NN na caixa NC/FC: a empresa já não é cliente NOS → ex-cliente (sai da base de clientes atuais).
  if (needsKind && input.walletKind === "NN") { await markFormerClient(db, user, co.id, "Indicado na chamada (NN)"); summary.push("Passou a ex-cliente"); }
  // Avisos (18 nov): o responsável só é avisado a partir dos 100 s (configurável); abaixo disso fica só registado.
  const lims = await getSetting(db, "timeLimits");
  const alertAt = lims.resultAlertSeconds ?? 100;
  if (resultSeconds > alertAt && !user.fieldSales) await notifyLeadOrAdmin(db, user.id, { kind: "result_late", companyId: co.id, text: `${user.name} registou o resultado de ${co.name} em ${resultSeconds} s (aviso a partir de ${alertAt} s).` });
  // Proposta ou venda: começa logo o tempo «Em cliente» (sem limite; alertas ao Chefe de Equipa).
  if (workKind) { await startClient(db, user, { companyId: co.id, kind: workKind, opCode: input.opCode! }); summary.push(`Em cliente · OP ${input.opCode!.trim()}`); }
  // 03 dez: a empresa fechou na campanha (deixou de estar por trabalhar) → as tags prioritárias saem da ficha, com registo.
  // Venda: a empresa passa ao circuito normal (carteira) — as tags de campanha saem da ficha (a importação não as repõe).
  if (outcome.effect === "sale") { if ((await dropCampaignTagsOnSale(db, user.id, co.id)).length) summary.push("Tags de campanha retiradas"); }
  else if (call.entryId && await dropPriorityTags(db, user.id, co.id, call.entryId, outcome.label)) summary.push("Saiu da prioridade");
  // 14/12/2026: houve conversa e a empresa ainda tem agendamentos abertos (ex.: contacto marcado para dia 10, o cliente
  // ligou no dia 5 a recusar) — o ecrã pergunta se é para os fechar. A tarefa de onde se ligou e as criadas agora não entram.
  let openTasks: { id: string; type: string; dueAt: string; description: string | null }[] = [];
  if (!NO_CONTACT.includes(outcome.effect)) {
    const fromTask = (call.details as { fromTaskId?: string } | null)?.fromTaskId ?? null;
    const r = await db.execute(sql`select id, type, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "dueAt", description from tasks
      where company_id = ${co.id}::uuid and status = 'open' and (call_id is null or call_id <> ${callId}::uuid)
        ${user.role === "admin" ? sql`` : sql`and assigned_to = ${user.id}::uuid`}
        ${fromTask ? sql`and id <> ${fromTask}::uuid` : sql``}
      order by due_at limit 20`);
    openTasks = r.rows as typeof openTasks;
  }
  return { outcome: outcome.label, resultSeconds, summary, clientWork: !!workKind, openTasks };
}

/**
 * Tags prioritárias (03 dez): quando a entrada da campanha fecha (resultado que a tira da fila, tentativas esgotadas,
 * número errado…), a empresa deixa de ser prioritária — as tags prioritárias saem e fica a nota no histórico.
 * Enquanto houver tentativas por fazer (entrada «pending»), a tag fica.
 */
export async function dropPriorityTags(db: Db, userId: string, companyId: string, entryId: string, why: string) {
  const prio = (await getSetting(db, "tags")).priorityTags ?? [];
  if (!prio.length) return false;
  const e = await db.query.campaignEntries.findFirst({ where: eq(campaignEntries.id, entryId) });
  if (!e || e.status === "pending") return false;
  return (await removeTags(db, userId, companyId, prio, (had) => `Saiu da prioridade (${had}) · ${why}`)).length > 0;
}

/** Tarefas abertas do comercial (Agenda): atrasadas primeiro. */
export async function myTasks(db: Db, user: PublicUser) {
  return db.select({ id: tasks.id, type: tasks.type, dueAt: tasks.dueAt, description: tasks.description, companyId: tasks.companyId, company: companies.name, nif: companies.nif, status: tasks.status })
    .from(tasks).innerJoin(companies, eq(companies.id, tasks.companyId)).where(and(eq(tasks.assignedTo, user.id), eq(tasks.status, "open"))).orderBy(tasks.dueAt).limit(500);
}

export async function completeTask(db: Db, user: PublicUser, id: string, status: "done" | "cancelled") {
  const t = await db.query.tasks.findFirst({ where: eq(tasks.id, id) });
  if (!t || (t.assignedTo !== user.id && user.role !== "admin")) throw new AuthError(404, "Tarefa não encontrada.");
  await db.update(tasks).set({ status, doneAt: new Date() }).where(eq(tasks.id, id));
}

/** Campanha automática «Callbacks» (escondida nas listas): recebe os callbacks feitos fora de uma campanha. */
/** Campanha automática «Recontactos» (escondida nas listas): recusas cujo prazo chegou. */
export async function recontactCampaign(db: Db, byUserId: string) {
  const r = await db.execute(sql`select id from campaigns where filters->>'system' = 'recontact' limit 1`);
  const id = (r.rows[0] as { id?: string } | undefined)?.id;
  if (id) return id;
  const [k] = await db.insert(campaigns).values({ name: "Recontactos (automática)", mode: "new", status: "active", filters: { system: "recontact" }, createdBy: byUserId }).returning({ id: campaigns.id });
  return k!.id;
}

/**
 * 10/12/2026 (corre ao arrancar e de 10 em 10 minutos): as empresas cujo recontacto chegou entram na fila «Recontactos».
 * Sem telefone válido, bloqueadas, encerradas ou ainda «Insatisfeito NOS» não entram. As de carteira ficam para o dono.
 */
export async function enqueueRecontacts(db: Db, byUserId?: string) {
  const due = (await db.execute(sql`select count(*)::int as n from companies where recontact_at <= current_date`)).rows[0] as { n: number };
  if (!due.n) return 0;
  const admin = byUserId ? { id: byUserId } : (await db.execute(sql`select id from users where role = 'admin' and active order by created_at limit 1`)).rows[0] as { id: string } | undefined;
  if (!admin) return 0;
  const kId = await recontactCampaign(db, admin.id);
  const r = await db.execute(sql`insert into campaign_entries (campaign_id, company_id, assigned_to)
    select ${kId}::uuid, c.id, c.owner_id from companies c
    where c.recontact_at <= current_date and not c.do_not_contact and not c.inactive and (c.dissatisfied_until is null or c.dissatisfied_until <= current_date)
      and exists (select 1 from company_contacts cc where cc.company_id = c.id and cc.kind = 'phone' and cc.status = 'valid')
      and not exists (select 1 from campaign_entries e where e.campaign_id = ${kId}::uuid and e.company_id = c.id and e.status = 'pending')`);
  await db.execute(sql`update companies set recontact_at = null where recontact_at <= current_date`);
  return r.rowCount ?? 0;
}

/** Campanha automática «Leads novos» (escondida nas listas): empresas carregadas pelo Carregador de leads. */
export async function leadsCampaign(db: Db, byUserId: string) {
  const r = await db.execute(sql`select id from campaigns where filters->>'system' = 'leads' limit 1`);
  const id = (r.rows[0] as { id?: string } | undefined)?.id;
  if (id) return id;
  const [k] = await db.insert(campaigns).values({ name: "Leads novos (automática)", mode: "new", status: "active", filters: { system: "leads" }, createdBy: byUserId }).returning({ id: campaigns.id });
  return k!.id;
}

/**
 * 16/12/2026 (Administrador): tudo o que entra pelo Carregador de leads (Excel ou criada à mão) vai logo para o Ligar, com prioridade,
 * mesmo que não encaixe em nenhuma campanha ativa. Corre na gravação do Excel e de 10 em 10 minutos (apanha também
 * os lotes já carregados). Cada empresa entra uma vez: só as que nunca foram chamadas, com telefone válido,
 * não bloqueadas nem encerradas; lotes anulados ficam de fora.
 */
export async function enqueueLeads(db: Db, fallbackUserId?: string) {
  // 18/12/2026: também as empresas criadas à mão pelo Carregador de leads (uma a uma, sem Excel) — antes só entravam os lotes.
  const due = (await db.execute(sql`select exists (select 1 from audit_log where action = 'importacao_leads')
    or exists (select 1 from audit_log a join users u on u.id = a.user_id where a.action = 'empresa_criada' and u.role = 'lead_loader') as y`)).rows[0] as { y: boolean };
  if (!due.y) return 0;
  const existing = (await db.execute(sql`select id from campaigns where filters->>'system' = 'leads' limit 1`)).rows[0] as { id: string } | undefined;
  let kId = existing?.id;
  if (!kId) {
    // A campanha automática fica em nome do Administrador (o Carregador de leads só se não houver nenhum).
    const admin = (await db.execute(sql`select id from users where role = 'admin' and active order by created_at limit 1`)).rows[0] as { id: string } | undefined;
    const by = admin?.id ?? fallbackUserId;
    if (!by) return 0;
    kId = await leadsCampaign(db, by);
  }
  const r = await db.execute(sql`insert into campaign_entries (campaign_id, company_id, assigned_to)
    select ${kId}::uuid, c.id, c.owner_id from companies c left join import_batches b on b.id = c.batch_id
    where ((b.status = 'committed' and b.id::text in (select a.entity_id from audit_log a where a.action = 'importacao_leads' and a.entity_id is not null))
        or c.id::text in (select a.entity_id from audit_log a join users u on u.id = a.user_id where a.action = 'empresa_criada' and u.role = 'lead_loader' and a.entity_id is not null))
      and not c.do_not_contact and not c.inactive
      and exists (select 1 from company_contacts cc where cc.company_id = c.id and cc.kind = 'phone' and cc.status = 'valid')
      and not exists (select 1 from calls x where x.company_id = c.id)
      and not exists (select 1 from campaign_entries e where e.campaign_id = ${kId}::uuid and e.company_id = c.id)`);
  return r.rowCount ?? 0;
}

export async function callbacksCampaign(db: Db, byUserId: string) {
  const r = await db.execute(sql`select id from campaigns where filters->>'system' = 'callbacks' limit 1`);
  const id = (r.rows[0] as { id?: string } | undefined)?.id;
  if (id) return id;
  const [k] = await db.insert(campaigns).values({ name: "Callbacks (automática)", mode: "new", status: "active", filters: { system: "callbacks" }, createdBy: byUserId }).returning({ id: campaigns.id });
  return k!.id;
}

/** Origem das tarefas «Follow-up chamada» criadas com o follow-up (Agenda + Ligar). */
export const FOLLOWUP_ORIGIN = "followup_call";

/**
 * Follow-up chamada: a empresa volta à fila do comercial à hora marcada (na mesma entrada ou na campanha «Callbacks»).
 * 22/12/2026 (Leonardo): também fica na Agenda (tarefa «Follow-up chamada»). Ligar por um dos lados fecha o outro;
 * um follow-up novo substitui o que estava aberto.
 */
export async function queueFollowUp(db: Db, companyId: string, userId: string, at: Date, entryId?: string | null, opts: { callId?: string | null; opportunityId?: string | null } = {}) {
  if (entryId) {
    await db.update(campaignEntries).set({ status: "pending", assignedTo: userId, nextAt: at, lastOutcome: "followup_call", lockedBy: null, lockedUntil: null, lastAttemptAt: new Date() }).where(eq(campaignEntries.id, entryId));
  } else {
    const kId = await callbacksCampaign(db, userId);
    await db.update(campaignEntries).set({ status: "removed" }).where(and(eq(campaignEntries.campaignId, kId), eq(campaignEntries.companyId, companyId), eq(campaignEntries.status, "pending")));
    await db.insert(campaignEntries).values({ campaignId: kId, companyId, assignedTo: userId, nextAt: at, lastOutcome: "followup_call", lastAttemptAt: new Date() });
  }
  await db.update(tasks).set({ status: "cancelled", doneAt: new Date() })
    .where(and(eq(tasks.companyId, companyId), eq(tasks.assignedTo, userId), eq(tasks.origin, FOLLOWUP_ORIGIN), eq(tasks.status, "open")));
  await db.insert(tasks).values({ companyId, type: "Follow-up chamada", assignedTo: userId, dueAt: at, description: "Follow-up da proposta: ligar ao cliente (também aparece no Ligar à hora marcada)",
    origin: FOLLOWUP_ORIGIN, callId: opts.callId ?? null, opportunityId: opts.opportunityId ?? null, createdBy: userId });
}

/** Follow-up resolvido (feito ou cancelado num dos lados): sai do Ligar e/ou da Agenda. */
export async function clearFollowUp(db: Db, companyId: string, userId: string, what: { entries?: boolean; tasks?: boolean; exceptEntryId?: string | null }) {
  const now = new Date();
  if (what.entries) await db.update(campaignEntries).set({ status: "done", lockedBy: null, lockedUntil: null })
    .where(and(eq(campaignEntries.companyId, companyId), eq(campaignEntries.assignedTo, userId), eq(campaignEntries.status, "pending"), eq(campaignEntries.lastOutcome, "followup_call"),
      ...(what.exceptEntryId ? [sql`${campaignEntries.id} <> ${what.exceptEntryId}::uuid`] : [])));
  if (what.tasks) await db.update(tasks).set({ status: "done", doneAt: now })
    .where(and(eq(tasks.companyId, companyId), eq(tasks.assignedTo, userId), eq(tasks.origin, FOLLOWUP_ORIGIN), eq(tasks.status, "open")));
}

/** Follow-up de chamada ainda por fazer (no Ligar): uma conversa nova não o apaga sozinha — o ecrã pergunta (22/12/2026). */
const futureFollowUp = sql`coalesce(${campaignEntries.lastOutcome} = 'followup_call' and ${campaignEntries.nextAt} > now() + interval '30 minutes', false)`;
