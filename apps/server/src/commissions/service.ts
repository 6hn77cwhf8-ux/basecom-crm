import { eq, sql } from "drizzle-orm";
import { commissionSnapshots } from "../db/schema.js";
import { cycleCommissions, cycleForDate, cycleFromIndex, CYCLES_PER_YEAR, nosRevenue, nosMultipliersFor, type CommissionLine, type CommissionPlan, type SaleKind } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { visibleUserIds } from "../teams/service.js";

const DAY = 86_400_000;

export function cycleIndex(label: string): number {
  const m = /^C(\d{1,2})\/(\d{4})$/.exec(label);
  if (!m) throw new AuthError(400, "Ciclo inválido.");
  const n = Number(m[1]);
  if (n < 1 || n > CYCLES_PER_YEAR) throw new AuthError(400, "Ciclo inválido.");
  return (Number(m[2]) - 2026) * CYCLES_PER_YEAR + n - 1;
}

/** Estado do resultado: estimado com o ciclo aberto; provisório até N+60; apurado depois. */
export function cycleStatus(label: string, now = new Date()) {
  const c = cycleFromIndex(cycleIndex(label));
  const end = c.end.getTime() + DAY;
  const payOn = new Date(end - DAY + 60 * DAY);
  const status = now.getTime() < end ? "estimated" : now.getTime() < payOn.getTime() + DAY ? "provisional" : "final";
  return { cycle: c.label, start: c.start.toISOString().slice(0, 10), end: c.end.toISOString().slice(0, 10), payOn: payOn.toISOString().slice(0, 10), status };
}

/**
 * Planos de comissões em vigor (15/12/2026): comerciais de telefone usam «commissions»; os Gestores Comerciais
 * (comercial de rua) usam «commissionsField». Devolve também o mapa pessoa → plano para cycleCommissions.
 */
export async function commissionPlans(db: Db) {
  const plan = await getSetting(db, "commissions");
  const fieldPlan = await getSetting(db, "commissionsField");
  const r = await db.execute(sql`select id from users where role = 'sales' and field_sales`);
  const fieldIds = new Set((r.rows as { id: string }[]).map((x) => x.id));
  const plans = Object.fromEntries([...fieldIds].map((id) => [id, fieldPlan]));
  return { plan, fieldPlan, fieldIds, plans, planOf: (id: string) => (fieldIds.has(id) ? fieldPlan : plan) };
}

/** 16/12/2026: só congelam os ciclos pagos (N+60) a partir desta data. */
const FREEZE_FROM_PAY_DATE = "2026-12-17";

type People = Map<string, { name: string; active: boolean; lines: CommissionLine[] }>;

/**
 * O que conta para as comissões de um ciclo: linhas Ativas com ativação nesse ciclo, de comerciais e Chefes de Equipa ativos.
 * 16/12/2026: quando o ciclo passa a «apurado» (depois do pagamento N+60), fica congelado — guarda-se a fotografia
 * (linhas e planos) e, a partir daí, usa-se sempre essa, mesmo que as linhas mudem depois (chargebacks entram como acerto).
 */
export async function cycleInput(db: Db, cycle: string, now = new Date()) {
  const [snap] = await db.select().from(commissionSnapshots).where(eq(commissionSnapshots.cycle, cycle));
  if (snap) {
    const fieldIds = new Set(snap.fieldIds);
    const plan = snap.plan as CommissionPlan, fieldPlan = snap.fieldPlan as CommissionPlan;
    const people: People = new Map(Object.entries(snap.people as Record<string, { name: string; lines: CommissionLine[] }>).map(([id, p]) => [id, { name: p.name, active: true, lines: p.lines }]));
    const plans = Object.fromEntries([...fieldIds].map((id) => [id, fieldPlan]));
    return { people, plan, fieldPlan, fieldIds, plans, planOf: (id: string) => (fieldIds.has(id) ? fieldPlan : plan), frozenAt: snap.frozenAt };
  }
  const { plan, fieldPlan, fieldIds, plans, planOf } = await commissionPlans(db);
  const r = await db.execute(sql`select l.kind, l.value, s.wallet_kind as wallet, c.nif, s.owner_id as "ownerId", u.name, u.active
    from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id join users u on u.id = s.owner_id
    where l.state = 'active' and coalesce(l.commission_cycle, l.cycle) = ${cycle} and u.active and u.role in ('sales', 'team_lead')`);
  const people: People = new Map();
  for (const x of r.rows as { kind: SaleKind; value: string; wallet: "NC" | "FC"; nif: string | null; ownerId: string; name: string; active: boolean }[]) {
    const p = people.get(x.ownerId) ?? { name: x.name, active: x.active, lines: [] };
    p.lines.push({ kind: x.kind, value: Number(x.value), wallet: x.wallet, nif: x.nif ?? undefined });
    people.set(x.ownerId, p);
  }
  let frozenAt: Date | null = null;
  // Os ciclos pagos antes desta regra continuam a recalcular (ainda chegam ficheiros RUN históricos).
  const st = cycleStatus(cycle, now);
  if (st.status === "final" && st.payOn >= FREEZE_FROM_PAY_DATE) {
    frozenAt = now;
    await db.insert(commissionSnapshots).values({
      cycle, frozenAt, plan, fieldPlan, fieldIds: [...fieldIds],
      people: Object.fromEntries([...people].map(([id, p]) => [id, { name: p.name, lines: p.lines }])),
    }).onConflictDoNothing();
  }
  return { people, plan, fieldPlan, fieldIds, plans, planOf, frozenAt };
}

/**
 * Multiplicadores da Receita NOS de um ciclo (só gerência). 16/12/2026: a partir do C1/2027 o escalão é escolhido pelo
 * valor de NN do ciclo da empresa toda — todas as linhas NN Ativas do ciclo, de qualquer pessoa (FC conta metade).
 */
export async function nosMultipliersForCycle(db: Db, cycle: string) {
  const cfg = await getSetting(db, "nosRevenue");
  const r = await db.execute(sql`select coalesce(sum(l.value * case when s.wallet_kind = 'FC' then 0.5 else 1 end), 0) as nn
    from sale_lines l join sales s on s.id = l.sale_id where l.state = 'active' and coalesce(l.commission_cycle, l.cycle) = ${cycle} and l.kind = 'NN'`);
  const companyNN = Math.round(Number((r.rows[0] as { nn: string }).nn) * 100) / 100;
  const { NN, XSell, FID, Upsell, plans } = cfg;
  return { ...nosMultipliersFor(cycle, companyNN, { NN, XSell, FID, Upsell }, plans), companyNN };
}

/**
 * Comissões de um ciclo (linhas Ativas com ativação nesse ciclo)./**
 * Comissões de um ciclo (linhas Ativas com ativação nesse ciclo).
 * O campeão de NIFs é apurado entre todos os comerciais; cada pessoa só vê o que lhe cabe
 * (comercial: a sua; Chefe de Equipa: a equipa; Administrador: todos). A receita NOS só vai para a gerência.
 */
export async function commissionsReport(db: Db, user: PublicUser, label?: string, now = new Date()) {
  const cycle = label ?? cycleForDate(now).label;
  const info = cycleStatus(cycle, now);
  const { people, plan, fieldPlan, fieldIds, plans, planOf, frozenAt } = await cycleInput(db, info.cycle, now);
  // As ex-comerciais não estão na equipa do CRM (decisão de 07/12/2026): só contam pessoas ativas.
  // 16/12/2026 (Leonardo): o Administrador mete negócios para a empresa e não recebe comissão — as vendas dele não entram
  // (nem na lista, nem no campeão de NIFs); só comerciais e Chefes de Equipa.
  const eligible = Object.fromEntries([...people].map(([id, p]) => [id, p.lines]));
  const { champion, result } = cycleCommissions(eligible, plan, undefined, plans);
  const visible = await visibleUserIds(db, user);
  const admin = user.role === "admin";
  const nos = admin ? await nosMultipliersForCycle(db, info.cycle) : null;
  const mult = nos?.m ?? null;
  const list = [...people].filter(([id]) => !visible || visible.includes(id)).map(([id, p]) => {
    const res = result[id];
    const v = res?.value ?? { NN: 0, XSell: 0, FID: 0, Upsell: 0 };
    return {
      userId: id, name: p.name, active: p.active, lines: p.lines.length, field: fieldIds.has(id),
      ...(res ?? { points: 0, level: 0, base: 0, raa: 0, penalized: false, afterPenalty: 0, nifs: 0, champion: false, bonus: 0, total: 0 }),
      value: v,
      ...(admin ? { nosRevenue: p.lines.reduce((a, l) => a + nosRevenue({ [l.kind]: l.value }, l.wallet, mult!), 0) } : {}),
    };
  }).sort((a, b) => b.total - a.total || b.points - a.points);
  // Quem pode ver e não tem vendas no ciclo também aparece (com zero).
  const users = await db.execute(sql`select id, name from users where active and role in ('sales', 'team_lead')`);
  for (const u of users.rows as { id: string; name: string }[]) {
    if (list.some((x) => x.userId === u.id) || (visible && !visible.includes(u.id))) continue;
    list.push({ userId: u.id, name: u.name, active: true, lines: 0, field: fieldIds.has(u.id), points: 0, level: 0, base: 0, raa: 0, penalized: false, afterPenalty: 0, nifs: 0, champion: false, bonus: 0, total: 0, value: { NN: 0, XSell: 0, FID: 0, Upsell: 0 }, ...(admin ? { nosRevenue: 0 } : {}) });
  }
  // Conta-corrente (10/12/2026): descontos de chargeback que entram no pagamento deste ciclo.
  const { adjustmentsFor } = await import("./chargebacks.js");
  const discounts = await adjustmentsFor(db, info.cycle, visible);
  // 16/12/2026 (Leonardo): se o desconto for maior do que a comissão, o pagamento fica a 0 € e o resto passa para o seguinte.
  const { carryIn } = await import("./chargebacks.js");
  const carry = await carryIn(db, info.cycle);
  for (const p of list as (typeof list[number] & { discount?: number; carried?: number; toPay?: number; carryOut?: number })[]) {
    p.discount = Math.round(discounts.filter((d) => d.userId === p.userId).reduce((a, d) => a + d.amount, 0) * 100) / 100;
    p.carried = carry[p.userId] ?? 0;
    const net = Math.round((p.total - p.discount - p.carried) * 100) / 100;
    p.toPay = Math.max(0, net);
    p.carryOut = Math.max(0, -net);
  }
  // 12/12/2026 (decisão do Leonardo): «Previsão» = Ativas do ciclo + vendas ainda por ativar (Vendida, Em ativação),
  // sempre no ciclo em curso. Se mudar o ciclo sem ativarem, passam sozinhas para o seguinte.
  const isCurrent = info.cycle === cycleForDate(now).label;
  let forecast: { champion: string | null } | null = null;
  if (isCurrent) {
    const pend = await db.execute(sql`select l.kind, l.value, s.wallet_kind as wallet, c.nif, s.owner_id as "ownerId", u.name
      from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id join users u on u.id = s.owner_id
      where l.state in ('sold', 'activating') and u.active and u.role in ('sales', 'team_lead')`);
    const all = new Map<string, CommissionLine[]>([...people].map(([id, p]) => [id, [...p.lines]]));
    const pendingBy = new Map<string, { n: number; value: number }>();
    for (const x of pend.rows as { kind: SaleKind; value: string; wallet: "NC" | "FC"; nif: string | null; ownerId: string }[]) {
      all.set(x.ownerId, [...(all.get(x.ownerId) ?? []), { kind: x.kind, value: Number(x.value), wallet: x.wallet, nif: x.nif ?? undefined }]);
      const pb = pendingBy.get(x.ownerId) ?? { n: 0, value: 0 };
      pb.n++; pb.value += Number(x.value) * (x.wallet === "FC" ? planOf(x.ownerId).fcFactor : 1);
      pendingBy.set(x.ownerId, pb);
    }
    const f = cycleCommissions(Object.fromEntries(all), plan, undefined, plans);
    for (const p of list as (typeof list[number] & { forecast?: unknown })[]) {
      const r = f.result[p.userId];
      const pb = pendingBy.get(p.userId) ?? { n: 0, value: 0 };
      p.forecast = { pendingLines: pb.n, pendingValue: Math.round(pb.value * 100) / 100, points: r?.points ?? 0, level: r?.level ?? 0, raa: r?.raa ?? 0, penalized: r?.penalized ?? false, nifs: r?.nifs ?? 0, champion: r?.champion ?? false, bonus: r?.bonus ?? 0, total: r?.total ?? 0 };
    }
    forecast = { champion: f.champion && (!visible || visible.includes(f.champion)) ? f.champion : f.champion ? "other" : null };
  }
  const championVisible = champion && (!visible || visible.includes(champion)) ? champion : champion ? "other" : null;
  // 15/12/2026 (Leonardo): o plano só aparece no login de cada um — comercial e Chefe de Equipa o de telefone,
  // Gestor Comercial o do vendedor de rua; o Administrador não tem plano.
  const mine = user.role === "sales" || user.role === "team_lead" ? (fieldIds.has(user.id) ? "field" : "phone") : null;
  return { ...info, frozenAt, plan, fieldPlan, myPlan: mine, champion: championVisible, people: list, discounts, showRevenue: admin, nos: nos ? { tier: nos.tier, plan: nos.plan, companyNN: nos.companyNN, m: nos.m } : undefined, forecast };
}

/** Os ciclos para escolher no ecrã: do atual para trás (13). */
export function recentCycles(now = new Date(), n = CYCLES_PER_YEAR) {
  const cur = cycleIndex(cycleForDate(now).label);
  return Array.from({ length: n }, (_, i) => cycleFromIndex(cur - i).label);
}
