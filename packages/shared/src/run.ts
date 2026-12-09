/**
 * Ficheiros RUN/CB da NOS (enviados pelo parceiro NOPTIS) — regras puras, testadas.
 *
 * O ficheiro tem uma folha com dois blocos, cada um com o seu cabeçalho:
 * - RUN: uma linha por NIF e tipo de movimento (Receita angariada = NN, adicionada = XSell/Upsell, fidelizada = FID);
 * - CB: os chargebacks do ciclo, com o ciclo da venda original (CicloPagamento).
 * As colunas mudam de ciclo para ciclo: procuram-se pelo nome. Totais escritos à mão (sem NIF) são ignorados.
 */
import type { SaleKind } from "./points.js";

export interface RunLine {
  row: number;
  nif: string;
  name: string | null;
  dc: string | null;
  movement: string;
  kind: SaleKind | null;
  revenueStart: number | null;
  revenueEnd: number | null;
  revenueNet: number | null;
  /** Receita Ponderada: é o Valor concluído da venda. */
  weighted: number | null;
  permanenceEnd: number | null;
  permanenceFactor: number | null;
  /** O que a NOS paga (0 = downgrade que a NOS deixou de pagar, mas mostra no RUN). */
  clientValue: number | null;
  multiple: number | null;
  /** Comissão NOS desta linha (só gerência). */
  commission: number | null;
}

export interface CbLine {
  row: number;
  nif: string;
  name: string | null;
  dc: string | null;
  movement: string;
  kind: SaleKind | null;
  /** 1 = 100 %, 0,5 = 50 %. */
  percent: number | null;
  /** Ciclo da venda original, no formato do CRM (C04/2026). */
  originCycle: string | null;
  monthlyBefore: number | null;
  monthlyNow: number | null;
  reduction: number | null;
  type: "total" | "partial" | null;
  multiple: number | null;
  /** Valor a devolver (negativo). */
  amount: number | null;
}

export interface RunFile { run: RunLine[]; cb: CbLine[]; warnings: string[] }

/** Minúsculas, sem acentos nem espaços a mais («Permanência  Ponderada» → «permanencia ponderada»). */
export function normHeader(h: unknown): string {
  return String(h ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/º/g, "o").toLowerCase().replace(/\s+/g, " ").trim();
}

export function parseNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  const s = String(v).trim().replace(/\s|€/g, "");
  if (!s) return null;
  const n = Number(/,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, ""));
  return isFinite(n) ? n : null;
}

/** NIF com 9 algarismos (o Excel pode trazê-lo como número). */
export function parseNif(v: unknown): string | null {
  const s = String(v ?? "").replace(/\D/g, "");
  return /^\d{9}$/.test(s) ? s : null;
}

/** «2026/C04», «C4/2026», «C4_26» → «C04/2026». */
export function parseCycle(v: unknown): string | null {
  const s = String(v ?? "").toUpperCase();
  let m = s.match(/(2\d{3})\s*\/\s*C\s*(\d{1,2})/);
  if (m) return `C${m[2]!.padStart(2, "0")}/${m[1]}`;
  m = s.match(/C\s*(\d{1,2})\s*\/\s*(2\d{3})(?!\d)/);
  if (m) return `C${m[1]!.padStart(2, "0")}/${m[2]}`;
  m = s.match(/C\s*(\d{1,2})\s*[/_\- ]\s*(20)?(\d{2})(?!\d)/);
  if (m) return `C${m[1]!.padStart(2, "0")}/20${m[3]}`;
  return null;
}

/** Tipo de movimento do RUN → tipo de venda do CRM. */
export function movementKind(movement: unknown, crossUp?: unknown): SaleKind | null {
  const m = normHeader(movement);
  if (m.includes("angariad")) return "NN";
  if (m.includes("fidelizad")) return "FID";
  if (m.includes("adicionad")) return normHeader(crossUp).startsWith("up") ? "Upsell" : "XSell";
  return null;
}

type Col = (h: string) => boolean;
const eq = (s: string): Col => (h) => h === s;
const starts = (s: string): Col => (h) => h.startsWith(s);

const RUN_COLS = {
  nif: eq("nif"), name: eq("nome cliente"), dc: eq("nome do dc"), movement: eq("tipo movimento"), crossUp: eq("cross-sell/up-sell"),
  revenueStart: starts("receita liquida cliente_inicio"), revenueEnd: starts("receita liquida cliente_final"), revenueNet: eq("receita liquida"),
  weighted: eq("receita ponderada"), permanenceEnd: starts("permanencia ponderada final"), permanenceFactor: eq("ponderador permanencia"),
  clientValue: eq("valor do cliente"), multiple: starts("multiplo comissionamento"), commission: starts("valor da comissao"),
} satisfies Record<string, Col>;

const CB_COLS = {
  dc: eq("nome"), nif: eq("nif"), name: eq("nome cliente"), movement: eq("tipo movimento"), percent: eq("% chargeback"), originCycle: eq("ciclopagamento"),
  monthlyBefore: starts("mensalidade final"), monthlyNow: eq("mensalidade atual"), reduction: starts("reducao de receita"), type: eq("tipo cb"),
  multiple: starts("multiplos finais"), amount: starts("charge back a atribuir"),
} satisfies Record<string, Col>;

function columns<K extends string>(header: string[], spec: Record<K, Col>) {
  const out = {} as Record<K, number>;
  for (const k of Object.keys(spec) as K[]) out[k] = header.findIndex(spec[k]);
  return out;
}

function blockKind(header: string[]): "run" | "cb" | null {
  if (!header.includes("nif")) return null;
  if (header.includes("tipo cb") || header.some((h) => h.startsWith("charge back a atribuir"))) return "cb";
  if (header.includes("receita ponderada")) return "run";
  return null;
}

/** Lê as linhas de uma folha (a 1.ª linha incluída) e separa os blocos RUN e CB. */
export function parseRunSheet(rows: unknown[][]): RunFile {
  const out: RunFile = { run: [], cb: [], warnings: [] };
  let block: { kind: "run" | "cb"; col: Record<string, number> } | null = null;
  let unknownMovements = 0;
  let handNotes = 0;
  let orphanRun = 0;
  let lastRun: Record<string, number> | null = null;
  rows.forEach((raw, i) => {
    const r = raw ?? [];
    const header = r.map(normHeader);
    const k = blockKind(header);
    if (k) { block = { kind: k, col: k === "run" ? columns(header, RUN_COLS) : columns(header, CB_COLS) }; if (k === "run") lastRun = block.col; return; }
    if (!block) return;
    let c = block.col;
    let kindHere = block.kind;
    // Linhas do RUN coladas por baixo do bloco CB sem cabeçalho (visto no C2/2026): lêem-se com as colunas do RUN.
    if (kindHere === "cb" && lastRun && !movementKind(r[c.movement!]) && movementKind(r[lastRun.movement!]) && parseNif(r[lastRun.nif!])) {
      c = lastRun; kindHere = "run"; orphanRun++;
    }
    const get = (name: string) => (c[name]! >= 0 ? r[c[name]!] : null);
    const nif = parseNif(get("nif"));
    if (!nif) return; // linhas em branco, totais e notas escritas à mão
    const str = (name: string) => { const v = get(name); const s = v === null || v === undefined ? "" : String(v).trim(); return s && s !== "__" ? s : null; };
    const num = (name: string) => parseNum(get(name));
    const movement = str("movement") ?? "";
    // Notas escritas à mão dentro do bloco (NIF com valores soltos): o tipo de movimento não tem letras.
    if (!/[a-z]/i.test(movement)) { handNotes++; return; }
    if (kindHere === "run") {
      const kind = movementKind(movement, get("crossUp"));
      if (!kind) unknownMovements++;
      out.run.push({
        row: i + 1, nif, name: str("name"), dc: str("dc"), movement, kind,
        revenueStart: num("revenueStart"), revenueEnd: num("revenueEnd"), revenueNet: num("revenueNet"), weighted: num("weighted"),
        permanenceEnd: num("permanenceEnd"), permanenceFactor: num("permanenceFactor"), clientValue: num("clientValue"), multiple: num("multiple"), commission: num("commission"),
      });
    } else {
      const t = normHeader(get("type"));
      out.cb.push({
        row: i + 1, nif, name: str("name"), dc: str("dc"), movement, kind: movementKind(movement),
        percent: num("percent"), originCycle: parseCycle(get("originCycle")), monthlyBefore: num("monthlyBefore"), monthlyNow: num("monthlyNow"),
        reduction: num("reduction"), type: t.includes("total") ? "total" : t.includes("parcial") ? "partial" : null, multiple: num("multiple"), amount: num("amount"),
      });
    }
  });
  if (orphanRun) out.warnings.push(`${orphanRun} linha(s) do RUN por baixo dos chargebacks, sem cabeçalho: lidas com as colunas do RUN.`);
  if (handNotes) out.warnings.push(`${handNotes} linha(s) com NIF mas sem tipo de movimento (notas à mão): ignoradas.`);
  if (unknownMovements) out.warnings.push(`${unknownMovements} linha(s) do RUN com tipo de movimento desconhecido.`);
  if (!out.run.length && !out.cb.length) out.warnings.push("Não encontrei o bloco RUN nem o bloco CB (procurei as colunas «NIF» com «Receita Ponderada» ou «Tipo CB»).");
  return out;
}

// ───────── Verificação dos chargebacks ─────────

export interface CbRules {
  /** A partir de quantos meses a NOS cobra 50 % (em vez de 100 %). */
  halfAfterMonths: number;
  /** Depois de quantos meses deixa de haver chargeback. */
  maxMonths: number;
}
export const DEFAULT_CB_RULES: CbRules = { halfAfterMonths: 6, maxMonths: 12 };

export interface CbOrigin {
  cycle: string;
  /** Comissão NOS que a venda rendeu. */
  commission: number | null;
  multiple: number | null;
  revenueNet: number | null;
  /** Chargebacks já descontados antes deste (negativos). */
  previousCb: number;
}

export type CbStatus = "ok" | "over" | "warning" | "unverified";
/** returned: total devolvido desta venda, já com os chargebacks anteriores. */
export interface CbCheck { status: CbStatus; earned: number | null; returned: number; messages: string[] }

/** «C04/2026» → número de ordem (C1/2026 = 0). */
export function cycleIndex(label: string): number | null {
  const m = /^C(\d{1,2})\/(\d{4})$/.exec(label);
  if (!m) return null;
  return (Number(m[2]) - 2026) * 13 + Number(m[1]) - 1;
}

const eur = (v: number) => `${v.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/**
 * Pedido do Leonardo (09/12/2026): «não estamos a devolver mais do que aquilo que ganhámos».
 * Compara cada chargeback com a venda original (do RUN do ciclo de origem) e com os chargebacks já descontados.
 */
export function checkChargeback(cb: CbLine, cycle: string, origin: CbOrigin | null, rules: CbRules = DEFAULT_CB_RULES): CbCheck {
  const returned = Math.abs(cb.amount ?? 0);
  const messages: string[] = [];
  let status: CbStatus = "ok";
  const warn = (m: string) => { messages.push(m); if (status === "ok") status = "warning"; };

  const from = cb.originCycle ? cycleIndex(cb.originCycle) : null;
  const to = cycleIndex(cycle);
  if (from !== null && to !== null) {
    const months = ((to - from) * 28) / 30.4375;
    if (months > rules.maxMonths) warn(`Chargeback com mais de ${rules.maxMonths} meses (venda de ${cb.originCycle}).`);
    else if (cb.percent !== null && cb.percent >= 0.99 && months > rules.halfAfterMonths) warn(`Cobrado a 100 % mas a venda tem mais de ${rules.halfAfterMonths} meses: devia ser 50 %.`);
  }
  if (cb.amount !== null && cb.amount > 0) warn("O valor do chargeback está positivo.");

  if (!origin) {
    messages.unshift(`A venda original (${cb.originCycle ?? "ciclo desconhecido"}) não está no CRM: não dá para confirmar o que ganhámos.`);
    return { status: status === "ok" ? "unverified" : status, earned: null, returned, messages };
  }
  const earned = origin.commission ?? null;
  const total = returned + Math.abs(origin.previousCb);
  if (earned !== null && total > earned + 0.01) {
    status = "over";
    messages.unshift(`Devolve ${eur(total)}${origin.previousCb ? ` (com ${eur(Math.abs(origin.previousCb))} já descontados)` : ""} mas a venda rendeu ${eur(earned)}.`);
  }
  if (cb.multiple !== null && origin.multiple !== null && cb.multiple > origin.multiple + 0.001) {
    if (status !== "over") status = "over";
    messages.push(`Múltiplo do chargeback (${cb.multiple}) maior do que o da venda (${origin.multiple}).`);
  }
  if (cb.type === "partial" && cb.reduction !== null && origin.revenueNet !== null && Math.abs(cb.reduction) > Math.abs(origin.revenueNet) + 0.01) {
    warn(`Redução de receita (${eur(Math.abs(cb.reduction))}) maior do que a receita da venda (${eur(Math.abs(origin.revenueNet))}).`);
  }
  return { status, earned, returned: Math.round(total * 100) / 100, messages };
}
