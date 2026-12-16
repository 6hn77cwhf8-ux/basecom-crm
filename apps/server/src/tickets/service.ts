import { and, desc, eq, inArray, lt, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { isWorkingDay, lisbonDay } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { companies, notifications, ticketEvents, tickets, users } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { notify } from "../notifications/service.js";

/**
 * Solicitações (16/12/2026, Leonardo):
 * - tipos configuráveis, sem subtipos (a descrição explica o pedido);
 * - o comercial vê as que criou e as que são suas; Chefe de Equipa e Administrador veem tudo;
 * - fecha o responsável ou o Administrador, sempre com a resolução escrita;
 * - Reclamação e Cancelamento avisam o responsável e o Administrador ao criar;
 * - sem movimento há N dias úteis (Configurações) avisa o responsável e o Administrador.
 */
export const TICKET_STATES = ["nova", "em_tratamento", "aguarda_nos", "aguarda_cliente", "resolvida", "fechada"] as const;
export type TicketState = (typeof TICKET_STATES)[number];
export const TICKET_STATE_LABEL: Record<TicketState, string> = {
  nova: "Nova", em_tratamento: "Em tratamento", aguarda_nos: "Aguarda NOS", aguarda_cliente: "Aguarda cliente", resolvida: "Resolvida", fechada: "Fechada",
};
const NEXT: Record<TicketState, TicketState[]> = {
  nova: ["em_tratamento", "aguarda_nos", "aguarda_cliente", "resolvida"],
  em_tratamento: ["aguarda_nos", "aguarda_cliente", "resolvida"],
  aguarda_nos: ["em_tratamento", "aguarda_cliente", "resolvida"],
  aguarda_cliente: ["em_tratamento", "aguarda_nos", "resolvida"],
  resolvida: ["em_tratamento", "fechada"],
  fechada: [],
};
/** Tipos que avisam logo o responsável e o Administrador (Catálogos: reclamação; cancelamento = risco de chargeback). */
const ALERT_TYPES = ["reclamação", "reclamacao", "cancelamento", "pedido de cancelamento"];

const isLead = (u: PublicUser) => u.role === "admin" || u.role === "team_lead";

async function load(db: Db, user: PublicUser, id: string) {
  const t = await db.query.tickets.findFirst({ where: eq(tickets.id, id) });
  if (!t || (!isLead(user) && t.createdBy !== user.id && t.ownerId !== user.id)) throw new AuthError(404, "Solicitação não encontrada.");
  return t;
}

async function toPerson(db: Db, ids: (string | null)[], n: { kind: "ticket_new" | "ticket_stale"; text: string; companyId: string; dedupeKey?: string }) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return;
  const active = await db.select({ id: users.id, role: users.role }).from(users).where(and(inArray(users.id, list), eq(users.active, true)));
  const rows = active.filter((u) => u.role !== "admin").map((u) => ({ userId: u.id, kind: n.kind, text: n.text, companyId: n.companyId, dedupeKey: n.dedupeKey ? `${n.dedupeKey}:${u.id}` : null }));
  if (rows.length) await db.insert(notifications).values(rows).onConflictDoNothing();
}

export async function createTicket(db: Db, user: PublicUser, input: { companyId: string; type: string; description: string; nosRef?: string; expectedOn?: string; nextAction?: string }) {
  const cfg = await getSetting(db, "tickets");
  if (!cfg.types.includes(input.type)) throw new AuthError(400, "Escolha um tipo da lista.");
  const description = input.description.trim();
  if (description.length < 3) throw new AuthError(400, "Escreva o que é pedido.");
  const co = await db.query.companies.findFirst({ where: eq(companies.id, input.companyId), columns: { id: true, name: true, ownerId: true } });
  if (!co) throw new AuthError(404, "Empresa não encontrada.");
  const [t] = await db.insert(tickets).values({
    companyId: co.id, type: input.type, description, nosRef: input.nosRef?.trim() || null, expectedOn: input.expectedOn ?? null,
    nextAction: input.nextAction?.trim() || null, ownerId: co.ownerId, createdBy: user.id,
  }).returning();
  await db.insert(ticketEvents).values({ ticketId: t!.id, userId: user.id, kind: "created", text: `${input.type}: ${description}` });
  if (ALERT_TYPES.includes(input.type.toLowerCase())) {
    const text = `Solicitação nº ${t!.number} — ${input.type} em ${co.name}${input.type.toLowerCase().includes("cancel") ? " (risco de chargeback se houver linhas em vigilância)" : ""}: ${description.slice(0, 120)}`;
    await notify(db, ["admin"], { kind: "ticket_new", text, companyId: co.id, aboutUserId: user.role === "admin" ? user.id : undefined });
    if (co.ownerId !== user.id) await toPerson(db, [co.ownerId], { kind: "ticket_new", text, companyId: co.id });
  }
  return t!;
}

export async function listTickets(db: Db, user: PublicUser, f: { state?: string; type?: string; q?: string; open?: boolean } = {}) {
  const owner = alias(users, "owner");
  const conds = [];
  if (!isLead(user)) conds.push(or(eq(tickets.createdBy, user.id), eq(tickets.ownerId, user.id)));
  if (f.state) conds.push(eq(tickets.state, f.state));
  else if (f.open) conds.push(ne(tickets.state, "fechada"));
  if (f.type) conds.push(eq(tickets.type, f.type));
  if (f.q?.trim()) {
    const q = `%${f.q.trim()}%`;
    conds.push(sql`(${companies.name} ilike ${q} or ${companies.nif} ilike ${q} or ${tickets.description} ilike ${q} or ${tickets.nosRef} ilike ${q} or ${tickets.number}::text = ${f.q.trim()})`);
  }
  const rows = await db.select({
    id: tickets.id, number: tickets.number, companyId: tickets.companyId, companyName: companies.name, nif: companies.nif,
    type: tickets.type, description: tickets.description, state: tickets.state, nosRef: tickets.nosRef, ownerId: tickets.ownerId, ownerName: owner.name,
    createdBy: tickets.createdBy, createdAt: tickets.createdAt, changedAt: tickets.changedAt, expectedOn: tickets.expectedOn, nextAction: tickets.nextAction,
  }).from(tickets).innerJoin(companies, eq(companies.id, tickets.companyId)).leftJoin(owner, eq(owner.id, tickets.ownerId))
    .where(conds.length ? and(...conds) : undefined).orderBy(desc(tickets.changedAt)).limit(500);
  const stale = await staleCutoff(db);
  return rows.map((r) => ({ ...r, stale: r.state !== "fechada" && r.changedAt < stale }));
}

/** Contadores por tipo e por estado (só as não fechadas), com a mesma visibilidade da lista. */
export async function ticketCounts(db: Db, user: PublicUser) {
  const rows = await db.select({ type: tickets.type, state: tickets.state, n: sql<number>`count(*)::int` }).from(tickets)
    .where(and(ne(tickets.state, "fechada"), isLead(user) ? undefined : or(eq(tickets.createdBy, user.id), eq(tickets.ownerId, user.id))))
    .groupBy(tickets.type, tickets.state);
  const byType: Record<string, number> = {}; const byState: Record<string, number> = {};
  for (const r of rows) { byType[r.type] = (byType[r.type] ?? 0) + r.n; byState[r.state] = (byState[r.state] ?? 0) + r.n; }
  return { byType, byState, open: rows.reduce((a, r) => a + r.n, 0) };
}

/** Para o menu: as solicitações abertas pelas quais a pessoa é responsável (Administrador: todas). */
export async function openTicketCount(db: Db, user: PublicUser) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(tickets)
    .where(and(ne(tickets.state, "fechada"), user.role === "admin" ? undefined : eq(tickets.ownerId, user.id)));
  return r?.n ?? 0;
}

export async function getTicket(db: Db, user: PublicUser, id: string) {
  const t = await load(db, user, id);
  const co = await db.query.companies.findFirst({ where: eq(companies.id, t.companyId), columns: { id: true, name: true, nif: true } });
  const names = new Map((await db.select({ id: users.id, name: users.name }).from(users)).map((u) => [u.id, u.name]));
  const events = await db.select().from(ticketEvents).where(eq(ticketEvents.ticketId, id)).orderBy(desc(ticketEvents.at));
  const stale = await staleCutoff(db);
  return {
    ...t, companyName: co?.name ?? "", nif: co?.nif ?? "", ownerName: t.ownerId ? names.get(t.ownerId) ?? null : null,
    createdByName: names.get(t.createdBy) ?? "", closedByName: t.closedBy ? names.get(t.closedBy) ?? null : null,
    stale: t.state !== "fechada" && t.changedAt < stale,
    canClose: user.role === "admin" || (!!t.ownerId && t.ownerId === user.id),
    next: NEXT[t.state as TicketState] ?? [],
    events: events.map((e) => ({ ...e, userName: e.userId ? names.get(e.userId) ?? "" : "" })),
  };
}

export async function updateTicket(db: Db, user: PublicUser, id: string, input: { state?: TicketState; note?: string; nosRef?: string | null; expectedOn?: string | null; nextAction?: string | null; resolution?: string }) {
  const t = await load(db, user, id);
  if (t.state === "fechada") throw new AuthError(409, "Esta solicitação já está fechada.");
  const now = new Date();
  const patch: Partial<typeof tickets.$inferInsert> = { changedAt: now };
  const events: { kind: string; text: string }[] = [];
  if (input.state && input.state !== t.state) {
    if (!NEXT[t.state as TicketState]?.includes(input.state)) throw new AuthError(400, `Não pode passar de «${TICKET_STATE_LABEL[t.state as TicketState]}» para «${TICKET_STATE_LABEL[input.state]}».`);
    const resolution = input.resolution?.trim() || (input.state === "fechada" ? t.resolution ?? "" : "");
    if (input.state === "resolvida" || input.state === "fechada") {
      if (resolution.length < 3) throw new AuthError(400, "Escreva a resolução.");
      patch.resolution = resolution;
    }
    if (input.state === "resolvida") patch.resolvedAt = now;
    if (input.state === "fechada") {
      if (user.role !== "admin" && t.ownerId !== user.id) throw new AuthError(403, "Só o responsável ou o Administrador fecham a solicitação.");
      patch.closedAt = now; patch.closedBy = user.id;
    }
    patch.state = input.state;
    events.push({ kind: "state", text: `${TICKET_STATE_LABEL[t.state as TicketState]} → ${TICKET_STATE_LABEL[input.state]}${patch.resolution && input.state === "resolvida" ? ` — ${patch.resolution}` : ""}` });
  }
  if (input.nosRef !== undefined && (input.nosRef?.trim() || null) !== t.nosRef) { patch.nosRef = input.nosRef?.trim() || null; events.push({ kind: "update", text: `Referência NOS: ${patch.nosRef ?? "—"}` }); }
  if (input.expectedOn !== undefined && input.expectedOn !== t.expectedOn) { patch.expectedOn = input.expectedOn; events.push({ kind: "update", text: `Data esperada: ${input.expectedOn ? input.expectedOn.split("-").reverse().join("/") : "—"}` }); }
  if (input.nextAction !== undefined && (input.nextAction?.trim() || null) !== t.nextAction) { patch.nextAction = input.nextAction?.trim() || null; events.push({ kind: "update", text: `Próxima ação: ${patch.nextAction ?? "—"}` }); }
  if (input.note?.trim()) events.push({ kind: "note", text: input.note.trim() });
  if (!events.length) throw new AuthError(400, "Não há nada para guardar.");
  await db.update(tickets).set(patch).where(eq(tickets.id, id));
  await db.insert(ticketEvents).values(events.map((e) => ({ ticketId: id, userId: user.id, ...e })));
  return getTicket(db, user, id);
}

/** Momento antes do qual uma solicitação está «sem movimento»: N dias úteis para trás (Lisboa). */
async function staleCutoff(db: Db, now = new Date()) {
  const { staleBusinessDays } = await getSetting(db, "tickets");
  const holidays = await getSetting(db, "holidays");
  // Recuar N dias úteis a partir de hoje: o mesmo instante desse dia.
  let day = lisbonDay(now); let n = 0;
  while (n < staleBusinessDays) {
    const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); day = d.toISOString().slice(0, 10);
    if (isWorkingDay(day, holidays)) n++;
  }
  const diff = new Date(`${lisbonDay(now)}T12:00:00Z`).getTime() - new Date(`${day}T12:00:00Z`).getTime();
  return new Date(now.getTime() - diff);
}

/** Corre no relógio do servidor: avisa uma vez por solicitação parada (volta a avisar depois de mexer e parar outra vez). */
export async function staleTicketAlerts(db: Db, now = new Date()) {
  if (!isWorkingDay(lisbonDay(now), await getSetting(db, "holidays"))) return 0;
  const cutoff = await staleCutoff(db, now);
  const rows = await db.select({ id: tickets.id, number: tickets.number, type: tickets.type, state: tickets.state, ownerId: tickets.ownerId, createdBy: tickets.createdBy, changedAt: tickets.changedAt, companyId: tickets.companyId, companyName: companies.name })
    .from(tickets).innerJoin(companies, eq(companies.id, tickets.companyId))
    .where(and(ne(tickets.state, "fechada"), lt(tickets.changedAt, cutoff)));
  const { staleBusinessDays } = await getSetting(db, "tickets");
  for (const r of rows) {
    const key = `ticket_stale:${r.id}:${r.changedAt.getTime()}`;
    const text = `Solicitação nº ${r.number} (${r.type}, ${r.companyName}) está «${TICKET_STATE_LABEL[r.state as TicketState]}» sem movimento há mais de ${staleBusinessDays} dia(s) úteis.`;
    await notify(db, ["admin"], { kind: "ticket_stale", text, companyId: r.companyId, dedupeKey: key });
    await toPerson(db, [r.ownerId ?? r.createdBy], { kind: "ticket_stale", text, companyId: r.companyId, dedupeKey: key });
  }
  return rows.length;
}
