import ExcelJS from "exceljs";
import { sql } from "drizzle-orm";
import { OPPORTUNITY_STAGES } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { visibleUserIds } from "../teams/service.js";
import { commissionsReport } from "../commissions/service.js";

/**
 * Relatórios (documento «Painéis e relatórios», 10/11/2026): Administrador e Chefe de Equipa (a sua equipa).
 * Filtros: período, comercial e campanha. O comercial não tem relatórios. Exportar é só do Administrador, com 2FA.
 */
export type ReportFilter = { from: string; to: string; userId?: string; campaignId?: string };

function guard(user: PublicUser) {
  if (user.role !== "admin" && user.role !== "team_lead") throw new AuthError(403, "Os relatórios são do Administrador e do Chefe de Equipa.");
}

async function scope(db: Db, user: PublicUser, f: ReportFilter) {
  const visible = await visibleUserIds(db, user);
  if (f.userId && visible && !visible.includes(f.userId)) throw new AuthError(403, "Esta pessoa não é da sua equipa.");
  const ids = f.userId ? [f.userId] : visible;
  return ids === null ? sql`true` : ids.length ? sql`u.id in ${ids}` : sql`false`;
}

const range = (col: unknown, f: ReportFilter) =>
  sql`(${col} at time zone 'Europe/Lisbon')::date between ${f.from}::date and ${f.to}::date`;

/** Resultados de chamadas: por comercial (chamadas, atendidas, horas de login, por hora) e por campanha e resultado. */
export async function callsReport(db: Db, user: PublicUser, f: ReportFilter) {
  guard(user);
  const who = await scope(db, user, f);
  const camp = f.campaignId ? sql`k.campaign_id = ${f.campaignId}` : sql`true`;
  const cat = await getSetting(db, "catalogs");
  const outcomes = new Map(cat.outcomes.map((o) => [o.id, o]));
  const r = await db.execute(sql`select u.id as "userId", u.name, coalesce(c.name, 'Sem campanha') as campaign, k.outcome_id as "outcomeId", count(*)::int as n
    from calls k join users u on u.id = k.user_id left join campaigns c on c.id = k.campaign_id
    where k.saved_at is not null and ${range(sql`k.started_at`, f)} and ${who} and ${camp}
    group by 1, 2, 3, 4`);
  const rows = r.rows as { userId: string; name: string; campaign: string; outcomeId: string | null; n: number }[];
  // Horas de login (ponto) no período: soma dos períodos abertos, em qualquer estado.
  const t = await db.execute(sql`select u.id as "userId", sum(extract(epoch from coalesce(e.ended_at, e.last_seen_at) - e.started_at))::int as s
    from time_entries e join users u on u.id = e.user_id where ${range(sql`e.started_at`, f)} and ${who} group by 1`);
  const login = new Map((t.rows as { userId: string; s: number }[]).map((x) => [x.userId, x.s ?? 0]));
  const people = new Map<string, { userId: string; name: string; calls: number; answered: number; loginSeconds: number; perHour: number }>();
  const byOutcome = new Map<string, { campaign: string; outcome: string; n: number }>();
  for (const x of rows) {
    const o = x.outcomeId ? outcomes.get(x.outcomeId) : undefined;
    const p = people.get(x.userId) ?? { userId: x.userId, name: x.name, calls: 0, answered: 0, loginSeconds: login.get(x.userId) ?? 0, perHour: 0 };
    p.calls += x.n;
    // Atendida = tudo o que não é «Não atende» (incluindo Callback e Recusa) — confirmado a 10/11.
    if (o?.group !== "noanswer") p.answered += x.n;
    people.set(x.userId, p);
    const label = o?.label ?? x.outcomeId ?? "—";
    const k = `${x.campaign}|${label}`;
    const b = byOutcome.get(k) ?? { campaign: x.campaign, outcome: label, n: 0 };
    b.n += x.n; byOutcome.set(k, b);
  }
  // Chamadas por hora = chamadas ÷ horas de login completas (confirmado a 10/11).
  for (const p of people.values()) p.perHour = p.loginSeconds > 0 ? Math.round((p.calls / (p.loginSeconds / 3600)) * 10) / 10 : 0;
  return {
    people: [...people.values()].sort((a, b) => b.calls - a.calls),
    outcomes: [...byOutcome.values()].sort((a, b) => a.campaign.localeCompare(b.campaign, "pt") || b.n - a.n),
  };
}

/** Oportunidades: abertas por etapa e idade; perdidas no período por motivo. */
export async function opportunitiesReport(db: Db, user: PublicUser, f: ReportFilter) {
  guard(user);
  const who = await scope(db, user, f);
  const open = await db.execute(sql`select o.stage, count(*)::int as n,
      count(*) filter (where now() - o.created_at <= interval '7 days')::int as d7,
      count(*) filter (where now() - o.created_at > interval '7 days' and now() - o.created_at <= interval '30 days')::int as d30,
      count(*) filter (where now() - o.created_at > interval '30 days' and now() - o.created_at <= interval '90 days')::int as d90,
      count(*) filter (where now() - o.created_at > interval '90 days')::int as older
    from opportunities o join users u on u.id = o.owner_id where o.stage not in ('won', 'lost') and ${who} group by 1`);
  const stageLabel = new Map<string, string>(OPPORTUNITY_STAGES.map((s) => [s.id, s.label]));
  const order = OPPORTUNITY_STAGES.map((s) => s.id as string);
  const stages = (open.rows as { stage: string; n: number; d7: number; d30: number; d90: number; older: number }[])
    .map((x) => ({ ...x, label: stageLabel.get(x.stage) ?? x.stage })).sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage));
  const closed = await db.execute(sql`select o.stage, o.lost_reason_id as reason, count(*)::int as n
    from opportunities o join users u on u.id = o.owner_id where o.stage in ('won', 'lost') and o.closed_at is not null and ${range(sql`o.closed_at`, f)} and ${who} group by 1, 2`);
  const cat = await getSetting(db, "catalogs");
  const reasonLabel = new Map(cat.reasons.map((r) => [r.id, r.label]));
  const c = closed.rows as { stage: string; reason: string | null; n: number }[];
  return {
    stages,
    won: c.filter((x) => x.stage === "won").reduce((a, x) => a + x.n, 0),
    lost: c.filter((x) => x.stage === "lost").reduce((a, x) => a + x.n, 0),
    lostReasons: c.filter((x) => x.stage === "lost").map((x) => ({ reason: x.reason ? reasonLabel.get(x.reason) ?? x.reason : "Sem motivo", n: x.n })).sort((a, b) => b.n - a.n),
  };
}

/** Produção por ciclo: valor concluído, pontos e escalão por comercial e tipo de venda (sem valores NOS). */
export async function productionReport(db: Db, user: PublicUser, cycle: string, userId?: string) {
  guard(user);
  const r = await commissionsReport(db, user, cycle);
  const people = r.people.filter((p) => !userId || p.userId === userId).map((p) => ({
    userId: p.userId, name: p.name, lines: p.lines, value: p.value, points: p.points, level: p.level, raa: p.raa, total: p.total,
  }));
  return { cycle: r.cycle, status: r.status, start: r.start, end: r.end, people };
}

/** Excel do relatório (só o Administrador; a 2FA é verificada na rota). */
export async function reportXlsx(db: Db, user: PublicUser, kind: "calls" | "opportunities" | "production", f: ReportFilter & { cycle?: string }) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador exporta relatórios.");
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, cols: [string, string, number][], rows: Record<string, unknown>[]) => {
    const ws = wb.addWorksheet(name);
    ws.columns = cols.map(([header, key, width]) => ({ header, key, width }));
    ws.getRow(1).font = { bold: true };
    rows.forEach((x) => ws.addRow(x));
  };
  if (kind === "calls") {
    const r = await callsReport(db, user, f);
    sheet("Por comercial", [["Comercial", "name", 24], ["Chamadas", "calls", 11], ["Atendidas", "answered", 11], ["Horas de login", "hours", 14], ["Chamadas por hora", "perHour", 17]],
      r.people.map((p) => ({ ...p, hours: Math.round((p.loginSeconds / 3600) * 10) / 10 })));
    sheet("Por campanha e resultado", [["Campanha", "campaign", 30], ["Resultado", "outcome", 30], ["Chamadas", "n", 11]], r.outcomes);
  } else if (kind === "opportunities") {
    const r = await opportunitiesReport(db, user, f);
    sheet("Abertas por etapa", [["Etapa", "label", 20], ["Total", "n", 8], ["Até 7 dias", "d7", 11], ["8–30 dias", "d30", 11], ["31–90 dias", "d90", 11], ["Mais de 90", "older", 11]], r.stages);
    sheet("Perdidas por motivo", [["Motivo", "reason", 36], ["Oportunidades", "n", 14]], r.lostReasons);
  } else {
    const r = await productionReport(db, user, f.cycle!, f.userId);
    sheet(`Produção ${r.cycle.replace("/", "-")}`, [["Comercial", "name", 24], ["NN", "NN", 10], ["XSell", "XSell", 10], ["FID", "FID", 10], ["Upsell", "Upsell", 10], ["Pontos", "points", 10], ["Escalão", "level", 9], ["RAA", "raa", 10]],
      r.people.map((p) => ({ name: p.name, ...p.value, points: Math.floor(p.points), level: p.level || "", raa: p.raa })));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
