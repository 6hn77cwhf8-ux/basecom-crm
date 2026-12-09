import { POINTS_PER_EURO, SALE_KINDS, TIERS, type SaleKind } from "./points.js";

/**
 * Comissão do comercial por ciclo (documento «Regras de faturação e comissões», secções 2 a 4, aprovado a 9–10 nov 2026).
 * Ordem do cálculo:
 *  1. somar o valor das linhas ativas no ciclo, por tipo (FC entra por metade);
 *  2. converter em pontos (NN × 6, XSell × 3, FID × 1, Upsell × 0,5);
 *  3. escalão (valor fixo para o ciclo inteiro); acima do topo soma 0,30 € por ponto;
 *  4. RAA (NN + XSell) abaixo de 250 € → comissão a 50 % (desde o primeiro ciclo);
 *  5. bónus Campeão de NIFs (+10 %) sobre o valor já penalizado.
 * Todos os valores vêm do plano, editável pelo Administrador.
 */
export interface CommissionPlan {
  pointsPerEuro: Record<SaleKind, number>;
  /** [pontos mínimos, comissão €], por ordem crescente. */
  tiers: [number, number][];
  /** € por ponto acima do último escalão. */
  perPointAbove: number;
  raaMin: number;
  /** % paga quando a RAA não chega ao mínimo (50 = metade). */
  penaltyPct: number;
  /** Fator das linhas fora de carteira (0,5 = metade em tudo). */
  fcFactor: number;
  championPct: number;
  championMinNifs: number;
}

export const DEFAULT_COMMISSION_PLAN: CommissionPlan = {
  pointsPerEuro: { ...POINTS_PER_EURO },
  tiers: TIERS.map(([p, v]) => [p, v] as [number, number]),
  perPointAbove: 0.3,
  raaMin: 250,
  penaltyPct: 50,
  fcFactor: 0.5,
  championPct: 10,
  championMinNifs: 15,
};

/** Uma linha concluída (estado Ativa) no ciclo: valor concluído €/mês, carteira e NIF da empresa. */
export interface CommissionLine {
  kind: SaleKind;
  value: number;
  wallet: "NC" | "FC";
  nif?: string;
}

export interface CommissionResult {
  /** Valor concluído por tipo, já com FC a metade. */
  value: Record<SaleKind, number>;
  points: number;
  /** 0 = sem nível; 1..n = nível do escalão. */
  level: number;
  /** Comissão do escalão (antes da RAA). */
  base: number;
  raa: number;
  penalized: boolean;
  /** Depois da penalização da RAA. */
  afterPenalty: number;
  /** NIFs distintos com pelo menos uma linha NN ou XSell. */
  nifs: number;
  champion: boolean;
  bonus: number;
  total: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Comissão do escalão para um total de pontos. */
export function tierCommission(points: number, plan: CommissionPlan = DEFAULT_COMMISSION_PLAN): { level: number; amount: number } {
  let level = 0;
  let amount = 0;
  plan.tiers.forEach(([p, v], i) => {
    if (points >= p) { level = i + 1; amount = v; }
  });
  const top = plan.tiers[plan.tiers.length - 1];
  if (top && points > top[0]) amount += (points - top[0]) * plan.perPointAbove;
  return { level, amount: r2(amount) };
}

export function cycleCommission(lines: CommissionLine[], plan: CommissionPlan = DEFAULT_COMMISSION_PLAN, champion = false): CommissionResult {
  const value = { NN: 0, XSell: 0, FID: 0, Upsell: 0 } as Record<SaleKind, number>;
  const nifSet = new Set<string>();
  for (const l of lines) {
    value[l.kind] += l.value * (l.wallet === "FC" ? plan.fcFactor : 1);
    if ((l.kind === "NN" || l.kind === "XSell") && l.nif) nifSet.add(l.nif);
  }
  for (const k of SALE_KINDS) value[k] = r2(value[k]);
  const points = r2(SALE_KINDS.reduce((a, k) => a + value[k] * plan.pointsPerEuro[k], 0));
  const { level, amount: base } = tierCommission(points, plan);
  const raa = r2(value.NN + value.XSell);
  const penalized = raa < plan.raaMin;
  const afterPenalty = r2(penalized ? (base * plan.penaltyPct) / 100 : base);
  const isChampion = champion && afterPenalty > 0;
  const bonus = isChampion ? r2((afterPenalty * plan.championPct) / 100) : 0;
  return { value, points, level, base, raa, penalized, afterPenalty, nifs: nifSet.size, champion: isChampion, bonus, total: r2(afterPenalty + bonus) };
}

/**
 * Campeão de NIFs do ciclo: mais NIFs (NN + XSell), com pelo menos o mínimo e comissão atingida.
 * Empate: ganha quem tem mais RAA; se a RAA também for igual, ganha quem tem mais NN (decisão de 07/12/2026).
 * Se mesmo assim continuar empatado, ninguém ganha.
 */
export function nifChampion(people: { id: string; nifs: number; raa: number; nn?: number; afterPenalty: number }[], plan: CommissionPlan = DEFAULT_COMMISSION_PLAN): string | null {
  const ok = people.filter((p) => p.nifs >= plan.championMinNifs && p.afterPenalty > 0);
  ok.sort((a, b) => b.nifs - a.nifs || b.raa - a.raa || (b.nn ?? 0) - (a.nn ?? 0));
  const [a, b] = ok;
  if (!a) return null;
  if (b && b.nifs === a.nifs && b.raa === a.raa && (b.nn ?? 0) === (a.nn ?? 0)) return null;
  return a.id;
}

/** Comissões de todos os comerciais de um ciclo, com o campeão de NIFs já aplicado. */
export function cycleCommissions(byPerson: Record<string, CommissionLine[]>, plan: CommissionPlan = DEFAULT_COMMISSION_PLAN, keepChampion?: string | null) {
  const first = Object.fromEntries(Object.entries(byPerson).map(([id, ls]) => [id, cycleCommission(ls, plan)]));
  const champ = keepChampion !== undefined ? keepChampion : nifChampion(Object.entries(first).map(([id, r]) => ({ id, nifs: r.nifs, raa: r.raa, nn: r.value.NN, afterPenalty: r.afterPenalty })), plan);
  const result: Record<string, CommissionResult> = {};
  for (const [id, ls] of Object.entries(byPerson)) result[id] = cycleCommission(ls, plan, id === champ);
  return { champion: champ, result };
}

/**
 * Chargeback: recalcula o ciclo original sem a linha perdida (CB Total) ou com o valor reduzido (CB Parcial).
 * A diferença é descontada no pagamento seguinte. O bónus de campeão já atribuído mantém-se.
 */
export function chargebackDifference(before: CommissionLine[], after: CommissionLine[], plan: CommissionPlan = DEFAULT_COMMISSION_PLAN, wasChampion = false) {
  const a = cycleCommission(before, plan, wasChampion);
  const b = cycleCommission(after, plan, wasChampion);
  return { before: a, after: b, difference: r2(Math.max(0, a.total - b.total)) };
}

/**
 * Desconto de um chargeback ao comercial (regra enviada pelo Leonardo a 10/12/2026, «Cancelamentos (CB)»):
 * desconta-se a parte que esse NIF pesou na comissão do ciclo original — comissão × pontos perdidos ÷ pontos do ciclo.
 * Exemplo aprovado: C1 com 2.500 pontos e 200 €; o NIF deu 625 pontos (25 %) → desconto de 50 €, na comissão seguinte a receber.
 * CB Total: perde os pontos todos da linha. CB Parcial: perde os pontos da redução de receita (a confirmar com o Leonardo).
 */
export function chargebackDiscount(input: { cycleTotal: number; cyclePoints: number; lostPoints: number }) {
  const { cycleTotal, cyclePoints, lostPoints } = input;
  if (cycleTotal <= 0 || cyclePoints <= 0 || lostPoints <= 0) return { share: 0, amount: 0 };
  const share = Math.min(1, lostPoints / cyclePoints);
  return { share, amount: r2(cycleTotal * share) };
}

/** Pontos de um valor (€/mês) de um tipo, com a carteira FC a metade. */
export function linePoints(kind: SaleKind, value: number, wallet: "NC" | "FC", plan: CommissionPlan = DEFAULT_COMMISSION_PLAN) {
  return r2(value * (wallet === "FC" ? plan.fcFactor : 1) * plan.pointsPerEuro[kind]);
}
