import { openPendencyCount } from "../sales/service.js";
import { openTicketCount } from "../tickets/service.js";
import { callStats } from "../time/service.js";
import { missedCount } from "../phone/service.js";
import { phonesToDial } from "../companies/phones.js";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { auditLog, campaignEntries, campaigns, companies, companyContacts, companyNotes, meetings, opportunities, tasks, users } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { clearFollowUp, FOLLOWUP_ORIGIN, startCall } from "../dialer/service.js";
import { daySummary } from "../time/service.js";
import { incomingStats, receivedToday } from "../phone/service.js";
import { listOpportunities, openProposalPoints } from "../opportunities/service.js";
import { cycleForDate, planNextTier } from "@basecom/shared";
import { commissionPlans } from "../commissions/service.js";
import { canSee, visibleUserIds, visiblePeople } from "../teams/service.js";

/**
 * Agenda (Fase 3, passo 5): tarefas de cada comercial — callbacks, seguimentos, próximas ações das oportunidades.
 * Visibilidade: o comercial vê as suas; o Administrador vê as de qualquer pessoa (o Chefe de Equipa, quando houver equipas).
 * Reagendar exige justificação e fica no histórico da empresa (catálogo, 3.2).
 */

export async function listAgenda(db: Db, user: PublicUser, opts: { userId?: string } = {}) {
  // Comercial: a sua; Chefe de Equipa: a da equipa (ou de uma pessoa dela); Administrador: todas.
  const visible = await visibleUserIds(db, user);
  if (opts.userId && visible && !visible.includes(opts.userId)) throw new AuthError(403, "Só vê a agenda da sua equipa.");
  const whoList = opts.userId ? [opts.userId] : visible;
  const r = await db.execute(sql`select t.id, t.type, t.due_at as "dueAt", t.description, t.origin, t.status, t.opportunity_id as "opportunityId",
      t.company_id as "companyId", c.name as company, c.nif, c.municipality, u.name as "assignedName", t.assigned_to as "assignedTo",
      (select cc.value from company_contacts cc where cc.company_id = c.id and cc.kind = 'phone' and cc.status = 'valid' order by cc.is_primary desc, cc.created_at limit 1) as phone
    from tasks t join companies c on c.id = t.company_id join users u on u.id = t.assigned_to
    where t.status = 'open' ${whoList ? sql`and t.assigned_to in (${sql.join(whoList.map((w) => sql`${w}::uuid`), sql`, `)})` : sql``}
    order by t.due_at limit 1000`);
  return r.rows as { id: string; type: string; dueAt: string; description: string | null; origin: string; status: string; opportunityId: string | null; companyId: string; company: string; nif: string; municipality: string | null; assignedName: string; assignedTo: string; phone: string | null }[];
}

async function loadTask(db: Db, user: PublicUser, id: string) {
  const t = await db.query.tasks.findFirst({ where: eq(tasks.id, id) });
  if (!t || (t.assignedTo !== user.id && !(user.role !== "sales" && (await canSee(db, user, t.assignedTo))))) throw new AuthError(404, "Tarefa não encontrada.");
  if (t.status !== "open") throw new AuthError(409, "Esta tarefa já foi fechada.");
  return t;
}

export async function createTask(db: Db, user: PublicUser, input: { companyId: string; type: string; dueAt: string; description?: string; assignedTo?: string; opportunityId?: string }) {
  const cat = await getSetting(db, "catalogs");
  if (!(cat.taskTypes as string[]).includes(input.type)) throw new AuthError(400, "Tipo de tarefa desconhecido.");
  const assignedTo = input.assignedTo && user.role !== "sales" && (await canSee(db, user, input.assignedTo)) ? input.assignedTo : user.id;
  const co = await db.query.companies.findFirst({ where: eq(companies.id, input.companyId) });
  if (!co) throw new AuthError(404, "Empresa não encontrada.");
  if (Number.isNaN(new Date(input.dueAt).getTime())) throw new AuthError(400, "Indique a data e a hora.");
  // 15/12/2026: «Follow-up» a partir da oportunidade — a tarefa fica ligada a ela (conta como «Próxima tarefa»).
  const opp = input.opportunityId ? await db.query.opportunities.findFirst({ where: eq(opportunities.id, input.opportunityId) }) : undefined;
  if (input.opportunityId && opp?.companyId !== co.id) throw new AuthError(400, "Oportunidade de outra empresa.");
  const [t] = await db.insert(tasks).values({ companyId: co.id, type: input.type, assignedTo, dueAt: new Date(input.dueAt), description: input.description?.trim() || null, origin: opp ? "opportunity" : "manual", opportunityId: opp?.id ?? null, createdBy: user.id }).returning();
  await db.insert(companyNotes).values({ companyId: co.id, kind: "note", userId: user.id, text: `Tarefa criada: ${input.type} para ${fmt(new Date(input.dueAt))}${input.description?.trim() ? ` · ${input.description.trim()}` : ""}` });
  return t!;
}

/** Marcação ligada a uma tarefa: muda a data e/ou o estado (o primeiro da lista das Configurações que corresponda). */
async function syncMeeting(db: Db, taskId: string, change: { at?: Date; status: RegExp }) {
  const m = (await db.select({ id: meetings.id }).from(meetings).where(eq(meetings.taskId, taskId)))[0];
  if (!m) return;
  const status = ((await getSetting(db, "meetings")).statuses as string[]).find((s) => change.status.test(s));
  await db.update(meetings).set({ ...(change.at ? { at: change.at } : {}), ...(status ? { status } : {}), updatedAt: new Date() }).where(eq(meetings.id, m.id));
}

export async function rescheduleTask(db: Db, user: PublicUser, id: string, dueAt: string, reason: string) {
  const t = await loadTask(db, user, id);
  if (reason.trim().length < 5) throw new AuthError(400, "Escreva a justificação do reagendamento.");
  const at = new Date(dueAt);
  if (at.getTime() < Date.now() - 60_000) throw new AuthError(400, "A nova data tem de ser futura.");
  await db.update(tasks).set({ dueAt: at }).where(eq(tasks.id, id));
  // 22/12/2026: o follow-up de chamada também muda de hora no Ligar.
  if (t.origin === FOLLOWUP_ORIGIN) await db.update(campaignEntries).set({ nextAt: at }).where(and(eq(campaignEntries.companyId, t.companyId), eq(campaignEntries.assignedTo, t.assignedTo), eq(campaignEntries.status, "pending"), eq(campaignEntries.lastOutcome, "followup_call")));
  // 14/12/2026: a Marcação ligada a esta tarefa acompanha (nova data e estado «Reagendada», se existir na lista).
  await syncMeeting(db, id, { at, status: /^reagend/i });
  await db.insert(companyNotes).values({ companyId: t.companyId, kind: "note", userId: user.id, text: `Tarefa «${t.type}» reagendada de ${fmt(t.dueAt)} para ${fmt(at)}. Justificação: ${reason.trim()}` });
  await db.insert(auditLog).values({ userId: user.id, action: "tarefa_reagendada", entity: "task", entityId: id, details: reason.trim() });
}

export async function closeTask(db: Db, user: PublicUser, id: string, status: "done" | "cancelled", note?: string) {
  const t = await loadTask(db, user, id);
  // Não se termina uma tarefa sem feedback (revisão de 13 nov); cancelar pede o motivo.
  if (status === "done" && (note ?? "").trim().length < 3) throw new AuthError(400, "Escreva o feedback da tarefa.");
  if (status === "cancelled" && (note ?? "").trim().length < 5) throw new AuthError(400, "Indique porque cancela a tarefa.");
  await db.update(tasks).set({ status, doneAt: new Date() }).where(eq(tasks.id, id));
  if (status === "cancelled") await syncMeeting(db, id, { status: /^cancelad/i });
  // 22/12/2026: follow-up de chamada fechado na Agenda (feito ou cancelado, ex.: «Fechar o agendamento seguinte?») sai também do Ligar.
  if (t.origin === FOLLOWUP_ORIGIN) await clearFollowUp(db, t.companyId, t.assignedTo, { entries: true });
  await db.insert(companyNotes).values({ companyId: t.companyId, kind: "note", userId: user.id, text: status === "done" ? `Tarefa terminada: ${note!.trim()}` : `Tarefa «${t.type}» cancelada: ${note!.trim()}` });
}

/**
 * Ligar a partir da Agenda: se a empresa ainda está numa campanha ativa (para este comercial ou para todos),
 * a chamada fica ligada a essa entrada, para que o resultado tenha as mesmas consequências do Ligar.
 */
export async function callFromTask(db: Db, user: PublicUser, id: string, opts: { dialByDevice?: boolean } = {}) {
  const t = await loadTask(db, user, id);
  const [phone] = await phonesToDial(db, t.companyId);
  const [entry] = await db.select({ id: campaignEntries.id }).from(campaignEntries).innerJoin(campaigns, eq(campaigns.id, campaignEntries.campaignId))
    .where(and(eq(campaignEntries.companyId, t.companyId), eq(campaignEntries.status, "pending"), eq(campaigns.status, "active"),
      sql`(${campaignEntries.assignedTo} is null or ${campaignEntries.assignedTo} = ${user.id}::uuid)`,
      // 22/12/2026: a tarefa «Follow-up chamada» liga pela entrada do follow-up; outra tarefa não lhe mexe.
      t.origin === FOLLOWUP_ORIGIN ? sql`true` : sql`not coalesce(${campaignEntries.lastOutcome} = 'followup_call' and ${campaignEntries.nextAt} > now(), false)`))
    .orderBy(sql`coalesce(${campaignEntries.lastOutcome} = 'followup_call', false) desc`).limit(1);
  const c = await startCall(db, user, { companyId: t.companyId, contactId: phone?.id ?? null, entryId: entry?.id ?? null, source: "agenda", dialByDevice: opts.dialByDevice, taskId: id });
  return { callId: c.id, phone: phone ? { id: phone.id, value: phone.value, type: phone.phoneType } : null };
}

/** Pessoas cujas agendas, carteiras e oportunidades o ator pode consultar (equipa ou toda a estrutura). */
export async function agendaPeople(db: Db, actor: PublicUser) {
  return (await visiblePeople(db, actor)).map((p) => ({ id: p.id, name: p.name, role: p.role, photo: p.photo }));
}

const fmt = (d: Date) => d.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * «O meu dia» (aparece quando o menu lateral recolhe): chamadas de hoje, contactos efetivos, propostas e vendas,
 * intervalo usado e as próximas tarefas da Agenda. Só os números do próprio.
 */
export async function myDay(db: Db, user: PublicUser) {
  const r = await db.execute(sql`select
      count(*) filter (where effect not in ('no_answer', 'busy', 'voicemail', 'wrong_number', 'redial', 'discarded', 'client_work'))::int as effective,
      count(*) filter (where effect in ('interested', 'proposal_sent', 'negotiating'))::int as proposals,
      count(*) filter (where effect = 'sale')::int as sales
    from calls where user_id = ${user.id}::uuid and saved_at is not null
      and (saved_at at time zone 'Europe/Lisbon')::date = (now() at time zone 'Europe/Lisbon')::date`);
  const t = await daySummary(db, user.id);
  const mine = await listAgenda(db, { ...user, role: "sales" });
  const next = mine.slice(0, 4).map((x) => ({ id: x.id, dueAt: x.dueAt, type: x.type, company: x.company, companyId: x.companyId }));
  const late = mine.filter((x) => new Date(x.dueAt) < new Date()).length;
  const opps = await listOpportunities(db, { ...user, role: "sales" }, { ownerId: user.id });
  const oppsLate = opps.filter((o) => o.alert?.level === "late").length;
  const oppsWarn = opps.filter((o) => o.alert?.level === "warn").length;
  const cs = await callStats(db, user.id);
  return { oppsLate, oppsWarn, ...(r.rows[0] as { effective: number; proposals: number; sales: number }), sales: (r.rows[0] as { sales: number }).sales + cs.closedWon, calls: cs.calls, refusals: cs.refusals, breakUsed: t.used.break, breakLimit: t.limits.breakSeconds, worked: t.seconds.working, loggedIn: t.total,
    // Pontos do ciclo (previsão das propostas abertas; os confirmados chegam com o Arranque B).
    points: await (async () => { const forecast = await openProposalPoints(db, user.id); return { cycle: cycleForDate(new Date()).label, confirmed: 0, forecast, next: planNextTier(forecast, (await commissionPlans(db)).planOf(user.id)) }; })(),
    clientSeconds: t.seconds.client, officeSeconds: t.seconds.office, officeLimit: t.limits.officeSeconds, supportSeconds: t.seconds.support,
    // Chamadas recebidas: chegam com a app Android (Fase 4), que as devolve ao CRM.
    received: await receivedToday(db, user.id),
    incoming: await incomingStats(db, user.id),
    ponto: t.ponto, late, next,
    // 16/12/2026: só o Administrador vê a faturação do ciclo (vendida e ativa) no painel.
    billing: user.role === "admin" ? await cycleBilling(db) : null };
}

/**
 * 16/12/2026: faturação do ciclo atual no painel do Administrador.
 * Vendida = linhas das vendas registadas no ciclo (sem as canceladas e as não ativadas).
 * Ativa = linhas ativas que contam neste ciclo (ciclo da data de ativação).
 * Valores em mensalidade (€/mês) e valor concluído previsto, sem descontos de carteira FC.
 */
export async function cycleBilling(db: Db, now = new Date()) {
  const c = cycleForDate(now);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const r = await db.execute(sql`select
      count(distinct s.id) filter (where l.state not in ('cancelled', 'not_activated') and (s.created_at at time zone 'Europe/Lisbon')::date between ${day(c.start)}::date and ${day(c.end)}::date)::int as sold_sales,
      count(*) filter (where l.state not in ('cancelled', 'not_activated') and (s.created_at at time zone 'Europe/Lisbon')::date between ${day(c.start)}::date and ${day(c.end)}::date)::int as sold_lines,
      coalesce(sum(l.monthly) filter (where l.state not in ('cancelled', 'not_activated') and (s.created_at at time zone 'Europe/Lisbon')::date between ${day(c.start)}::date and ${day(c.end)}::date), 0)::float as sold_monthly,
      coalesce(sum(l.value) filter (where l.state not in ('cancelled', 'not_activated') and (s.created_at at time zone 'Europe/Lisbon')::date between ${day(c.start)}::date and ${day(c.end)}::date), 0)::float as sold_value,
      count(distinct s.id) filter (where l.state = 'active' and coalesce(l.commission_cycle, l.cycle) = ${c.label})::int as active_sales,
      count(*) filter (where l.state = 'active' and coalesce(l.commission_cycle, l.cycle) = ${c.label})::int as active_lines,
      coalesce(sum(l.monthly) filter (where l.state = 'active' and coalesce(l.commission_cycle, l.cycle) = ${c.label}), 0)::float as active_monthly,
      coalesce(sum(l.value) filter (where l.state = 'active' and coalesce(l.commission_cycle, l.cycle) = ${c.label}), 0)::float as active_value
    from sale_lines l join sales s on s.id = l.sale_id`);
  const x = r.rows[0] as Record<string, number>;
  return {
    cycle: c.label, start: day(c.start), end: day(c.end),
    sold: { sales: x.sold_sales!, lines: x.sold_lines!, monthly: x.sold_monthly!, value: x.sold_value! },
    active: { sales: x.active_sales!, lines: x.active_lines!, monthly: x.active_monthly!, value: x.active_value! },
  };
}

/** Números no menu lateral (desenho 14): Agenda (hoje e atrasadas), Ligar (não atendidas por devolver), Oportunidades (paradas). */
export async function menuBadges(db: Db, user: PublicUser) {
  const mine = await listAgenda(db, { ...user, role: "sales" });
  const end = new Date(); end.setHours(23, 59, 59, 999);
  const agenda = mine.filter((x) => new Date(x.dueAt) <= end).length;
  const opps = await listOpportunities(db, { ...user, role: "sales" }, { ownerId: user.id });
  const oportunidades = opps.filter((o) => o.alert?.level === "late" || o.alert?.level === "warn").length;
  return { agenda, recebidas: await missedCount(db, user.id), oportunidades, pendencias: await openPendencyCount(db, user), tickets: await openTicketCount(db, user) };
}
