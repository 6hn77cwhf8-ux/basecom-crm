import { and, eq, sql } from "drizzle-orm";
import { chargebackDiscount, cycleCommissions, cycleForDate, cycleFromIndex, linePoints, type CbLine, type CommissionLine, type SaleKind } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { commissionAdjustments } from "../db/schema.js";
import { commissionPlans, cycleIndex, cycleStatus } from "./service.js";

/** Ao comercial, o chargeback conta a 100 % durante 12 meses a contar da venda (regras de comissões). */
const MAX_MONTHS = 12;

/** Comissão (total) e pontos de cada comercial num ciclo, com o campeão de NIFs apurado entre todos. */
export async function cycleResults(db: Db, cycle: string) {
  const { plan, plans, planOf } = await commissionPlans(db);
  const r = await db.execute(sql`select l.kind, l.value, s.wallet_kind as wallet, c.nif, s.owner_id as "ownerId"
    from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id join users u on u.id = s.owner_id
    where l.state = 'active' and l.cycle = ${cycle} and u.active and u.role in ('sales', 'team_lead')`);
  const by: Record<string, CommissionLine[]> = {};
  for (const x of r.rows as { kind: SaleKind; value: string; wallet: "NC" | "FC"; nif: string | null; ownerId: string }[]) {
    (by[x.ownerId] ??= []).push({ kind: x.kind, value: Number(x.value), wallet: x.wallet, nif: x.nif ?? undefined });
  }
  return { plan, planOf, ...cycleCommissions(by, plan, undefined, plans) };
}

/** A comissão seguinte a receber: o primeiro ciclo cujo pagamento (N+60) ainda não passou. */
export function nextPayCycle(now = new Date()) {
  const cur = cycleIndex(cycleForDate(now).label);
  const today = now.toISOString().slice(0, 10);
  for (let i = cur - 4; i <= cur; i++) {
    const st = cycleStatus(cycleFromIndex(i).label, now);
    if (st.payOn >= today) return st.cycle;
  }
  return cycleFromIndex(cur).label;
}

/**
 * Cria o desconto ao comercial de um chargeback do RUN (regra de 10/12/2026: a parte que o NIF pesou na comissão do ciclo).
 * Só para comerciais ativos (os ex-comerciais não têm comissão) e só até 12 meses depois da venda.
 * Devolve o desconto criado, ou o motivo por que não há desconto.
 */
export async function chargebackAdjustment(db: Db, cbLineId: string, cb: CbLine, cbCycle: string, now = new Date()) {
  if (!cb.originCycle || !cb.kind) return { skipped: "sem ciclo ou tipo da venda original" };
  const months = ((cycleIndex(cbCycle) - cycleIndex(cb.originCycle)) * 28) / 30.4375;
  if (months > MAX_MONTHS) return { skipped: `mais de ${MAX_MONTHS} meses depois da venda` };
  // Linhas do CRM desta venda: as ligadas pelo RUN do ciclo original (mesmo NIF e tipo).
  const lines = (await db.execute(sql`select distinct l.id, l.value, s.wallet_kind as wallet, s.owner_id as "ownerId", u.role, u.active, c.name
    from nos_run_lines r join nos_run_imports i on i.id = r.import_id and i.status = 'committed'
    join sale_lines l on l.id = r.sale_line_id join sales s on s.id = l.sale_id join users u on u.id = s.owner_id join companies c on c.id = s.company_id
    where r.nif = ${cb.nif} and r.cycle = ${cb.originCycle} and r.kind = ${cb.kind} and l.state = 'active' and l.cycle = ${cb.originCycle}`)).rows as
    { id: string; value: string; wallet: "NC" | "FC"; ownerId: string; role: string; active: boolean; name: string }[];
  const line = lines.find((l) => l.active && (l.role === "sales" || l.role === "team_lead"));
  if (!line) return { skipped: lines.length ? "venda de quem não recebe comissão" : "venda não encontrada no CRM" };
  const { planOf, result } = await cycleResults(db, cb.originCycle);
  const plan = planOf(line.ownerId);
  const res = result[line.ownerId];
  if (!res || res.total <= 0) return { skipped: "sem comissão nesse ciclo" };
  const full = linePoints(cb.kind, Number(line.value), line.wallet, plan);
  // Pontos já descontados desta linha (vários CB parciais da mesma venda nunca passam os pontos dela).
  const [prev] = await db.select({ p: sql<string>`coalesce(sum(${commissionAdjustments.lostPoints}), 0)` }).from(commissionAdjustments)
    .where(and(eq(commissionAdjustments.saleLineId, line.id), eq(commissionAdjustments.originCycle, cb.originCycle)));
  const left = Math.max(0, full - Number(prev?.p ?? 0));
  const lost = cb.type === "partial" && cb.reduction != null ? Math.min(left, linePoints(cb.kind, Math.abs(cb.reduction), line.wallet, plan)) : left;
  const d = chargebackDiscount({ cycleTotal: res.total, cyclePoints: res.points, lostPoints: lost });
  if (d.amount <= 0) return { skipped: "nada a descontar" };
  const [a] = await db.insert(commissionAdjustments).values({
    userId: line.ownerId, cbLineId, saleLineId: line.id, nif: cb.nif, companyName: line.name, kind: cb.kind, type: cb.type,
    originCycle: cb.originCycle, payCycle: nextPayCycle(now), cycleTotal: String(res.total), cyclePoints: String(res.points), lostPoints: String(lost), amount: String(d.amount),
  }).returning();
  return { adjustment: a! };
}

/**
 * Desconto que transita para o pagamento deste ciclo (16/12/2026): em cada ciclo anterior, o que os descontos
 * (mais o que já vinha de trás) passaram da comissão desse ciclo. Começa no primeiro ciclo com descontos.
 */
export async function carryIn(db: Db, cycle: string): Promise<Record<string, number>> {
  const end = cycleIndex(cycle);
  const withDisc = ((await db.execute(sql`select distinct pay_cycle as c from commission_adjustments`)).rows as { c: string }[])
    .map((r) => cycleIndex(r.c)).filter((i) => i < end).sort((a, b) => a - b);
  const carry: Record<string, number> = {};
  let i = withDisc[0] ?? end;
  while (i < end) {
    const label = cycleFromIndex(i).label;
    const { result } = await cycleResults(db, label);
    const disc = (await db.execute(sql`select user_id as u, sum(amount)::float as a from commission_adjustments where pay_cycle = ${label} group by user_id`)).rows as { u: string; a: number }[];
    for (const u of new Set([...Object.keys(carry), ...disc.map((d) => d.u)])) {
      const owed = (disc.find((d) => d.u === u)?.a ?? 0) + (carry[u] ?? 0);
      const left = Math.round((owed - (result[u]?.total ?? 0)) * 100) / 100;
      if (left > 0) carry[u] = left; else delete carry[u];
    }
    // Sem nada a transitar, salta para o próximo ciclo com descontos.
    i = Object.keys(carry).length ? i + 1 : (withDisc.find((x) => x > i) ?? end);
  }
  return carry;
}

/** Descontos de um ciclo de pagamento (para o ecrã de Comissões). */
export async function adjustmentsFor(db: Db, payCycle: string, userIds: string[] | null) {
  const rows = await db.select().from(commissionAdjustments).where(eq(commissionAdjustments.payCycle, payCycle)).orderBy(commissionAdjustments.createdAt);
  return rows.filter((r) => !userIds || userIds.includes(r.userId)).map((r) => ({
    id: r.id, userId: r.userId, nif: r.nif, company: r.companyName, kind: r.kind, type: r.type, originCycle: r.originCycle,
    cycleTotal: Number(r.cycleTotal), cyclePoints: Number(r.cyclePoints), lostPoints: Number(r.lostPoints), amount: Number(r.amount),
  }));
}
