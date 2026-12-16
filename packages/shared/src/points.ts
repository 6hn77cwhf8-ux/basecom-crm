/**
 * Previsão de pontos de uma proposta (regras aprovadas, CLAUDE.md):
 * pontos por € — NN 6 · XSell 3 · FID 1 · Upsell 0,5; carteira FC conta 50 %.
 * Uma proposta tem até 2 tipos (decisão de 17 nov): NN sozinho; FID pode juntar XSell ou Upsell; XSell e Upsell nunca juntos.
 * É uma previsão: os pontos reais saem da Receita Ponderada do RUN da NOS (Arranque B).
 */
export const SALE_KINDS = ["NN", "FID", "XSell", "Upsell"] as const;
export type SaleKind = (typeof SALE_KINDS)[number];
export type SaleTypes = Partial<Record<SaleKind, number>>;
export const POINTS_PER_EURO: Record<SaleKind, number> = { NN: 6, XSell: 3, FID: 1, Upsell: 0.5 };
/** Escalões (pontos → prémio): 2.750 → 150 € · 3.250 → 400 € · 3.750 → 700 € · 4.500 → 1.150 € · 5.500 → 1.700 €. */
export const TIERS: [number, number][] = [[2750, 150], [3250, 400], [3750, 700], [4500, 1150], [5500, 1700]];

/** Mensagem de erro se a combinação de tipos não for permitida; null se estiver certa. */
export function saleTypesError(t: SaleTypes): string | null {
  const kinds = SALE_KINDS.filter((k) => t[k] !== undefined);
  if (!kinds.length) return "Escolha o tipo de venda.";
  if (kinds.length > 2) return "No máximo 2 tipos por proposta.";
  if (kinds.includes("NN") && kinds.length > 1) return "NN é sempre sozinho.";
  if (kinds.includes("XSell") && kinds.includes("Upsell")) return "XSell e Upsell não vão juntos.";
  if (kinds.length === 2 && !kinds.includes("FID")) return "Dois tipos só com FID (FID + XSell ou FID + Upsell).";
  for (const k of kinds) if (!(Number(t[k]) > 0)) return `Indique o valor de ${k} (€/mês).`;
  return null;
}

export function proposalPoints(t: SaleTypes, walletKind: "NC" | "FC" = "NC"): number {
  let p = 0;
  for (const k of SALE_KINDS) if (t[k]) p += (t[k] as number) * POINTS_PER_EURO[k];
  return Math.round(p * (walletKind === "FC" ? 0.5 : 1));
}

/** Valor mensal da proposta para o Pipeline (soma dos valores indicados). */
export function proposalValue(t: SaleTypes): number {
  return Math.round(SALE_KINDS.reduce((a, k) => a + (t[k] ?? 0), 0) * 100) / 100;
}

/** Próximo escalão acima de um total de pontos (null se já passou o último). */
export function nextTier(points: number): { points: number; bonus: number } | null {
  const t = TIERS.find(([p]) => p > points);
  return t ? { points: t[0], bonus: t[1] } : null;
}

/**
 * Receita NOS da empresa (documento de faturação, só gerência): a NOS paga um multiplicador sobre o valor mensal do aditivo.
 * FID 1,5× · Upsell 1,5× · XSell 4,5× · NN 7,5×; FC conta metade. Valem até ao último ciclo antes do primeiro plano por escalões.
 */
export const DEFAULT_NOS_MULTIPLIERS: Record<SaleKind, number> = { FID: 1.5, Upsell: 1.5, XSell: 4.5, NN: 7.5 };
export function nosRevenue(t: SaleTypes, walletKind: "NC" | "FC" = "NC", m: Record<SaleKind, number> = DEFAULT_NOS_MULTIPLIERS): number {
  let v = 0;
  for (const k of SALE_KINDS) if (t[k]) v += (t[k] as number) * (m[k] ?? 0);
  return Math.round(v * (walletKind === "FC" ? 0.5 : 1) * 100) / 100;
}

/**
 * 16/12/2026 (Leonardo): plano oficial da NOS para 2027 — a partir do C1/2027 o multiplicador depende do escalão,
 * escolhido pelo valor de NN do ciclo da empresa toda (todas as vendas NN ativadas no ciclo) e aplica-se a todo o ciclo.
 * Substitui a ideia do «NN 8,5×».
 */
export type NosRevenueTier = { minNN: number; m: Record<SaleKind, number> };
export type NosRevenuePlan = { fromCycle: string; tiers: NosRevenueTier[] };
export const DEFAULT_NOS_REVENUE_PLANS: NosRevenuePlan[] = [{
  fromCycle: "C1/2027",
  tiers: [
    { minNN: 0, m: { NN: 6, XSell: 3, Upsell: 1, FID: 1 } },
    { minNN: 250, m: { NN: 7, XSell: 4, Upsell: 1.5, FID: 1.1 } },
    { minNN: 500, m: { NN: 8, XSell: 5, Upsell: 2, FID: 1.25 } },
    { minNN: 750, m: { NN: 9, XSell: 6, Upsell: 2.5, FID: 1.5 } },
  ],
}];

const cycleOrder = (label: string) => {
  const m = /^C(\d{1,2})\/(\d{4})$/.exec(label);
  return m ? Number(m[2]) * 100 + Number(m[1]) : NaN;
};

/**
 * Multiplicadores da Receita NOS de um ciclo: o plano mais recente que já começou; dentro dele, o escalão mais alto
 * cujo mínimo de NN a empresa atingiu (≥). Antes de qualquer plano, os multiplicadores fixos.
 */
export function nosMultipliersFor(cycle: string, companyNN: number, flat: Record<SaleKind, number>, plans: NosRevenuePlan[] = []): { m: Record<SaleKind, number>; tier: number | null; plan: string | null } {
  const c = cycleOrder(cycle);
  const plan = [...plans].filter((p) => cycleOrder(p.fromCycle) <= c).sort((a, b) => cycleOrder(b.fromCycle) - cycleOrder(a.fromCycle))[0];
  if (!plan || !plan.tiers.length) return { m: flat, tier: null, plan: null };
  const tiers = [...plan.tiers].sort((a, b) => a.minNN - b.minNN);
  let i = 0;
  tiers.forEach((t, k) => { if (companyNN >= t.minNN) i = k; });
  return { m: tiers[i]!.m, tier: i, plan: plan.fromCycle };
}
