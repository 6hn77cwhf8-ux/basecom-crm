import { DEFAULT_HOLIDAYS, isWorkingDay, type HolidayConfig } from "./holidays.js";
/**
 * Vendas (Arranque B). Regras aprovadas: Fluxos (fluxo 3 e 4), Catálogos operacionais (secções 4 e 5),
 * Regras de faturação (valor concluído e FID incompleta) e decisões do Leonardo de 05 e 07/12/2026.
 * Tudo o que é lista ou prazo é configurável pelo Administrador (Configurações › Vendas).
 */
import type { SaleKind } from "./points.js";

/** Produtos NOS (lista dada pelo Leonardo a 07/12/2026). «quantity» = leva quantidade («Móvel × 3»). */
export type ProductGroup = "pack" | "addon" | "central" | "mobile" | "im" | "tv" | "digital" | "alarm";
export type Product = { id: string; name: string; group: ProductGroup; quantity: boolean; options?: string[]; note?: string; active: boolean };

export const PRODUCT_GROUP_LABEL: Record<ProductGroup, string> = {
  pack: "Pacotes Pro", addon: "Complementos", central: "Centrais", mobile: "Móvel", im: "Internet Móvel", tv: "TV", digital: "Digital", alarm: "Alarme",
};

const SPEEDS = ["1 Gbps", "2,5 Gbps", "10 Gbps"];
export const DEFAULT_PRODUCTS: Product[] = [
  { id: "1p", name: "1P Pro", group: "pack", quantity: false, options: SPEEDS, note: "Net + Wi-Fi", active: true },
  { id: "2p", name: "2P Pro", group: "pack", quantity: false, options: SPEEDS, note: "Net + Telefone", active: true },
  { id: "3p", name: "3P Pro", group: "pack", quantity: false, options: SPEEDS, note: "Net + Voz + TV", active: true },
  { id: "4p", name: "4P Pro", group: "pack", quantity: false, options: SPEEDS, note: "Net + Voz + TV + Móveis", active: true },
  { id: "wifi-pro", name: "Wi-Fi Pro", group: "addon", quantity: false, note: "3 redes, gestão na app WorkPass", active: true },
  { id: "central-one", name: "NOS Central One", group: "central", quantity: true, note: "1 morada, até 5 fixos e 5 móveis", active: true },
  { id: "central-pro", name: "NOS Central Pro", group: "central", quantity: true, note: "Uma ou várias moradas (até 20)", active: true },
  { id: "movel", name: "Móvel", group: "mobile", quantity: true, note: "Plano Móvel Pro", active: true },
  { id: "im", name: "IM", group: "im", quantity: true, note: "Internet Móvel", active: true },
  { id: "tv", name: "TV", group: "tv", quantity: false, note: "Incluída no 3P e no 4P; box escolhida no VPRO", active: true },
  { id: "web-segura", name: "Web Segura Pro", group: "digital", quantity: false, active: true },
  { id: "m365", name: "Microsoft 365", group: "digital", quantity: true, note: "Por licença", active: true },
  { id: "alarme", name: "Alarme NOS Securitas", group: "alarm", quantity: false, active: true },
];

/**
 * Serviços incluídos na venda (14/12/2026): as categorias do RGU da ficha, com quantidade (1 por omissão).
 * Quando a venda fica ativa, substituem o RGU da empresa.
 */
export const RGU_SERVICES: { key: string; label: string }[] = [
  { key: "VM", label: "Voz Móvel" }, { key: "DM", label: "Dados Móveis" }, { key: "IM", label: "Internet Móvel" },
  { key: "VF", label: "Voz Fixa" }, { key: "DF", label: "Dados Fixos" }, { key: "IF", label: "Internet Fixa" },
  { key: "TV", label: "TV" }, { key: "IT", label: "IT" }, { key: "Alarmes", label: "Alarmes" },
];
/** «Voz Móvel × 3 · TV» (ou null sem serviços). */
export function servicesText(s: Record<string, number> | null | undefined): string | null {
  if (!s) return null;
  const parts = RGU_SERVICES.filter((x) => (s[x.key] ?? 0) > 0).map((x) => `${x.label}${s[x.key]! > 1 ? ` × ${s[x.key]}` : ""}`);
  return parts.length ? parts.join(" · ") : null;
}
/** Só categorias conhecidas e quantidades inteiras de 1 a 999. */
export function cleanServices(s: Record<string, unknown> | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of RGU_SERVICES) {
    const n = Number(s?.[x.key]);
    if (Number.isInteger(n) && n > 0) out[x.key] = Math.min(n, 999);
  }
  return out;
}

/** Estados da linha (Fluxos, fluxo 3). */
export const LINE_STATES = ["sold", "activating", "active", "deactivated", "cancelled", "not_activated"] as const;
export type LineState = (typeof LINE_STATES)[number];
export const LINE_STATE_LABEL: Record<LineState, string> = {
  sold: "Vendida", activating: "Em ativação", active: "Ativa", deactivated: "Desativada (chargeback)", cancelled: "Cancelada", not_activated: "Não ativada",
};
/** Passagens permitidas. O comercial só submete (Vendida → Em ativação); o resto é do Administrador. */
export const LINE_TRANSITIONS: Record<LineState, LineState[]> = {
  sold: ["activating", "cancelled"],
  activating: ["active", "cancelled", "not_activated"],
  // 23/12/2026 (Leonardo): o Administrador desfaz uma ativação errada (ex.: processo 1/2 ativado por inteiro), com justificação.
  active: ["deactivated", "activating"],
  deactivated: [],
  cancelled: [],
  not_activated: [],
};
/** Estados que exigem motivo (Fluxos: Cancelada, Não ativada e Desativada). */
export const STATE_NEEDS_REASON: LineState[] = ["cancelled", "not_activated", "deactivated"];

export type LineStateError = string | null;
export function lineTransitionError(from: LineState, to: LineState, opts: { isAdmin: boolean; openPendencies: number; reasonId?: string | null; activatedOn?: string | null; note?: string | null }): LineStateError {
  if (!LINE_TRANSITIONS[from].includes(to)) return `Não é possível passar de «${LINE_STATE_LABEL[from]}» a «${LINE_STATE_LABEL[to]}».`;
  if (!opts.isAdmin && !(from === "sold" && (to === "activating" || to === "cancelled"))) return "Só o Administrador muda este estado.";
  if (from === "active" && to === "activating" && (opts.note ?? "").trim().length < 5) return "Escreva a justificação para desfazer a ativação.";
  if (to === "active" && opts.openPendencies > 0) return "Há uma pendência aberta: resolva-a antes de ativar.";
  if (to === "active" && !opts.activatedOn) return "Indique a data de ativação.";
  if (STATE_NEEDS_REASON.includes(to) && !opts.reasonId) return "Escolha o motivo.";
  return null;
}

/** Linha de venda (decisões de 07/12): mensalidade = total da linha; XSell/Upsell com antes e depois; FID com meses por cumprir. */
export type SaleLineInput = {
  kind: SaleKind;
  productId: string;
  option?: string | null;
  quantity: number;
  /** Mensalidade nova da linha (total, €/mês). */
  monthly: number;
  /** XSell e Upsell: mensalidade que o cliente pagava antes (€/mês). */
  previousMonthly?: number | null;
  /** Fidelização da linha (24 ou 36 meses). */
  contractMonths: 24 | 36;
  /** FID: meses que faltavam cumprir no contrato antigo. */
  monthsLeft?: number | null;
};

export type SaleValueRules = { fidDivisor: number };
export const DEFAULT_SALE_VALUE_RULES: SaleValueRules = { fidDivisor: 15 };

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Valor concluído previsto da linha (€/mês), até chegar a Receita Ponderada do RUN da NOS.
 * NN: mensalidade inteira. XSell/Upsell: só o aumento (nova − anterior).
 * FID: meses ganhos = fidelização nova − meses por cumprir. Com 15 ou mais meses ganhos conta a mensalidade inteira
 * (é o mesmo que ≤ 9 meses por cumprir para 24, ou ≤ 21 para 36); com menos é FID incompleta: mensalidade ÷ 15 × meses ganhos.
 * Exemplo aprovado: 100 € com 25 meses por cumprir, renovado para 36 (11 meses ganhos) = 73,33 €.
 */
export function lineValue(l: SaleLineInput, rules: SaleValueRules = DEFAULT_SALE_VALUE_RULES): number {
  if (l.kind === "NN") return r2(l.monthly);
  if (l.kind === "XSell" || l.kind === "Upsell") return r2(Math.max(0, l.monthly - (l.previousMonthly ?? 0)));
  const gained = Math.max(0, l.contractMonths - (l.monthsLeft ?? 0));
  return gained >= rules.fidDivisor ? r2(l.monthly) : r2((l.monthly / rules.fidDivisor) * gained);
}

/** FID incompleta? (para mostrar o aviso ao comercial). */
export function isIncompleteFid(l: SaleLineInput, rules: SaleValueRules = DEFAULT_SALE_VALUE_RULES): boolean {
  return l.kind === "FID" && Math.max(0, l.contractMonths - (l.monthsLeft ?? 0)) < rules.fidDivisor;
}

export function saleLineError(l: SaleLineInput, products: Product[]): string | null {
  const p = products.find((x) => x.id === l.productId);
  if (!p || !p.active) return "Escolha o produto.";
  if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 999) return `${p.name}: a quantidade tem de ser 1 ou mais.`;
  if (!p.quantity && l.quantity !== 1) return `${p.name}: este produto não leva quantidade.`;
  if (p.options?.length && !p.options.includes(l.option ?? "")) return `${p.name}: escolha a velocidade.`;
  if (!(l.monthly > 0)) return `${p.name}: indique a mensalidade (€/mês).`;
  if (l.contractMonths !== 24 && l.contractMonths !== 36) return `${p.name}: a fidelização é de 24 ou 36 meses.`;
  if ((l.kind === "XSell" || l.kind === "Upsell") && !(typeof l.previousMonthly === "number" && l.previousMonthly >= 0)) return `${p.name}: indique a mensalidade que o cliente pagava antes.`;
  if ((l.kind === "XSell" || l.kind === "Upsell") && l.monthly <= (l.previousMonthly ?? 0)) return `${p.name}: num ${l.kind} a mensalidade nova tem de ser maior do que a anterior.`;
  if (l.kind === "FID" && !(Number.isInteger(l.monthsLeft) && (l.monthsLeft as number) >= 0 && (l.monthsLeft as number) <= 60)) return `${p.name}: indique os meses que faltavam cumprir.`;
  return null;
}

/** Motivos das mudanças de estado (Catálogos, secção 4). */
export type SaleReasons = { not_activated: string[]; cancelled: string[]; deactivated: string[]; badConduct: string[] };
export const DEFAULT_SALE_REASONS: SaleReasons = {
  not_activated: ["Documentação incompleta ou inválida", "Recusa na análise de crédito da NOS", "Sem viabilidade técnica ou cobertura", "Portabilidade recusada", "Cliente desistiu antes da ativação", "Erro na submissão", "Má atuação comercial", "Outro"],
  cancelled: ["Cliente desistiu", "Registo duplicado", "Erro no registo", "Má atuação comercial", "Outro"],
  deactivated: ["Rescisão pelo cliente", "Falta de pagamento", "Portabilidade para outra operadora", "Má atuação comercial", "Outro"],
  badConduct: ["Informação incorreta ou enganosa", "Promessas comerciais não cumpridas", "Falta de acompanhamento", "Falta de apoio comercial", "Outra situação de má atuação"],
};

/** Pendências (Catálogos, secção 5): tipo e prazo de alerta em dias úteis. «exteriors» usa a tabela da Rede de Exteriores. */
export type PendencyType = { id: string; label: string; days: number | null; exteriors?: boolean; active: boolean };
export const DEFAULT_PENDENCY_TYPES: PendencyType[] = [
  { id: "docs", label: "Documentação em falta", days: 3, active: true },
  { id: "signature", label: "Assinatura em falta", days: 3, active: true },
  { id: "data", label: "Dados incorretos (NIF, morada, IBAN)", days: 2, active: true },
  { id: "credit", label: "Análise de crédito", days: 5, active: true },
  { id: "technical", label: "Viabilidade técnica ou instalação", days: 5, active: true },
  { id: "exteriors", label: "Aguarda Rede de Exteriores (equipa técnica tem de ir ao local)", days: null, exteriors: true, active: true },
  { id: "portability", label: "Portabilidade (dados do operador de origem)", days: 3, active: true },
  { id: "equipment", label: "Equipamento ou stock", days: 5, active: true },
  { id: "redo", label: "Refazer processo", days: 3, active: true },
  { id: "other", label: "Outro", days: 3, active: true },
  // Abertas pela importação do ficheiro de processos da NOS (07/12/2026); fecham sozinhas quando o processo avança.
  { id: "nos_pending", label: "Pendente na NOS", days: 3, active: true },
  { id: "nos_cancelled", label: "NOS indica cancelado: confirmar com o cliente", days: 3, active: true },
];
/** Rede de Exteriores: dias úteis por estado de elegibilidade e rede. null = «Próximo slot disponível» (sem prazo). */
export type ExteriorsTable = { networks: string[]; states: { id: string; description: string; days: (number | null)[] }[] };
export const DEFAULT_EXTERIORS: ExteriorsTable = {
  networks: ["NOS / XGS NOS", "DST", "FBG", "VDF / XGS Vodafone", "FFR"],
  states: [
    { id: "A", description: "A UA está preparada para instalação de fibra — vender FTTH", days: [null, 1, 6, 1, 1] },
    { id: "C", description: "O recurso precisa de iluminação de fibra ou construção de conector — vender FTTH", days: [7, 21, 12, 7, 12] },
    { id: "G", description: "O recurso precisa de construção do conector ou ampliação do PLC — vender FTTH", days: [24, 24, 30, 32, 20] },
  ],
};

/** Soma N dias úteis (segunda a sexta, sem feriados) a uma data «AAAA-MM-DD». */
export function addWorkingDays(isoDay: string, n: number, holidays: HolidayConfig | null = DEFAULT_HOLIDAYS): string {
  let d = isoDay;
  let left = n;
  while (left > 0) {
    const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10);
    if (isWorkingDay(d, holidays)) left--;
  }
  return d;
}

/** Prazo de uma pendência: data «AAAA-MM-DD», ou null quando é «Próximo slot disponível». */
export function pendencyDueDate(type: PendencyType, openedOn: string, exteriors: ExteriorsTable = DEFAULT_EXTERIORS, ext?: { state: string; network: string }, holidays: HolidayConfig | null = DEFAULT_HOLIDAYS): string | null {
  if (type.exteriors) {
    const row = exteriors.states.find((s) => s.id === ext?.state);
    const col = exteriors.networks.indexOf(ext?.network ?? "");
    if (!row || col < 0) return null;
    const days = row.days[col];
    return days == null ? null : addWorkingDays(openedOn, days, holidays);
  }
  return type.days == null ? null : addWorkingDays(openedOn, type.days, holidays);
}
