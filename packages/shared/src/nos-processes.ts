import type { SaleKind } from "./points.js";
import type { LineState } from "./sales.js";

/**
 * Ficheiro «processo negócios» da NOS (export de processos, 07/12/2026).
 * Serve só para atualizar as vendas que já estão no CRM: pendentes e negócios concluídos.
 * Cada tarifário vem numa linha à parte, com os dados do processo repetidos: agrupa-se pelo Nº Processo.
 * Os processos que não correspondem a nenhuma venda do CRM são ignorados (decisão do Leonardo).
 */
export type NosProcessState = "concluded" | "in_progress" | "pending" | "cancelled";

export interface NosProcessRules {
  /** Texto do «Estado Processo» → estado. */
  states: Record<string, NosProcessState>;
  /** Texto do «Tipo Movimento» → tipo de venda. */
  kinds: Record<string, SaleKind>;
}

export const DEFAULT_NOS_PROCESS_RULES: NosProcessRules = {
  states: { "Concluído": "concluded", "Em Curso": "in_progress", "Pendente": "pending", "Cancelado": "cancelled" },
  kinds: { "Novo NIF": "NN", "Cross Selling": "XSell", "Up Selling": "Upsell", "Fidelizada": "FID" },
};

/** Colunas usadas (nome exato do cabeçalho no export da NOS). */
export const NOS_PROCESS_COLUMNS = {
  nif: "NIF Cliente", name: "Nome Cliente", seller: "Comercial", process: "Nº Processo", state: "Estado Processo",
  kind: "Tipo Movimento", substate: "Subestado", notes: "Observações", concludedAt: "Concluído em", tariff: "Tarifário", createdOn: "Data Criação Processo",
} as const;

/**
 * 14/12/2026: export «Processos» (pendentes) do portal, com outros nomes de colunas. A importação aceita os dois.
 * «Notas (processo)» junta-se às observações.
 */
export const NOS_PROCESS_ALIASES: Partial<Record<keyof typeof NOS_PROCESS_COLUMNS | "processNotes", string[]>> = {
  nif: ["NIF"], name: ["Cliente"], process: ["Processo"], state: ["Estado"], substate: ["Subestado Negócio"],
  notes: ["Observações (negócio)"], createdOn: ["Criado em"], processNotes: ["Notas (processo)"],
};

export interface NosProcess {
  process: string;
  nif: string;
  name: string;
  seller: string;
  /** null = texto do estado desconhecido (fica no relatório, não mexe em nada). */
  state: NosProcessState | null;
  stateText: string;
  kind: SaleKind | null;
  kindText: string;
  substate: string;
  notes: string;
  /** AAAA-MM-DD, a partir de «Concluído em». */
  concludedOn: string | null;
  tariffs: string[];
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
const text = (v: unknown) => (v == null ? "" : v instanceof Date ? v.toISOString() : String(v)).trim();

/** «18/06/2026 12:47», «18-06-2026» ou data do Excel → «2026-06-18». */
export function nosDate(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(text(v)) ?? null;
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(v));
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
}

/** Lê a folha e agrupa por processo. Devolve também as colunas em falta (o ficheiro não é deste tipo). */
export function parseNosProcesses(headers: string[], rows: unknown[][], rules: NosProcessRules = DEFAULT_NOS_PROCESS_RULES) {
  const find = (names: string[]) => { for (const h of names) { const i = headers.findIndex((x) => norm(x) === norm(h)); if (i >= 0) return i; } return -1; };
  const cols = { ...NOS_PROCESS_COLUMNS, processNotes: "" } as Record<keyof typeof NOS_PROCESS_COLUMNS | "processNotes", string>;
  const idx = Object.fromEntries(Object.entries(cols).map(([k, h]) => [k, find([h, ...(NOS_PROCESS_ALIASES[k as keyof typeof cols] ?? [])].filter(Boolean))])) as Record<keyof typeof cols, number>;
  const missing = (["nif", "process", "state", "kind"] as const).filter((k) => idx[k] < 0).map((k) => NOS_PROCESS_COLUMNS[k]);
  if (missing.length) return { processes: [] as NosProcess[], missing };
  const get = (r: unknown[], k: keyof typeof cols) => (idx[k] >= 0 ? text(r[idx[k]]) : "");
  const stateOf = (t: string) => Object.entries(rules.states).find(([k]) => norm(k) === norm(t))?.[1] ?? null;
  const kindOf = (t: string) => Object.entries(rules.kinds).find(([k]) => norm(k) === norm(t))?.[1] ?? null;
  const byProcess = new Map<string, NosProcess>();
  for (const r of rows) {
    const process = get(r, "process");
    if (!process) continue;
    const tariff = get(r, "tariff");
    const found = byProcess.get(process);
    if (found) { if (tariff && !found.tariffs.includes(tariff)) found.tariffs.push(tariff); continue; }
    const stateText = get(r, "state");
    const kindText = get(r, "kind");
    byProcess.set(process, {
      process, nif: get(r, "nif").replace(/\D/g, ""), name: get(r, "name"), seller: get(r, "seller"),
      state: stateOf(stateText), stateText, kind: kindOf(kindText), kindText,
      substate: get(r, "substate"), notes: [get(r, "notes"), get(r, "processNotes")].filter(Boolean).join(" · "),
      concludedOn: idx.concludedAt >= 0 ? nosDate(r[idx.concludedAt]) : null,
      tariffs: tariff ? [tariff] : [],
    });
  }
  return { processes: [...byProcess.values()], missing };
}

/** Uma linha de venda do CRM ligada ao processo, com as pendências abertas. */
export interface PlanLine {
  id: string;
  state: LineState;
  /** Pendências abertas: as da NOS (abertas por esta importação) e as do CRM. */
  openNos: { id: string; typeId: string; detail: string | null }[];
  openOther: number;
}

export type PlanStep =
  | { do: "state"; lineId: string; to: LineState; activatedOn?: string }
  | { do: "openPendency"; lineId: string; typeId: "nos_pending" | "nos_cancelled"; detail: string }
  | { do: "updatePendency"; pendencyId: string; detail: string }
  | { do: "resolvePendency"; pendencyId: string; resolution: string }
  | { do: "warn"; lineId: string; message: string };

export const NOS_PENDENCY_TYPES = { pending: "nos_pending", cancelled: "nos_cancelled" } as const;

/** Detalhe da pendência: subestado e observações da NOS. */
export const nosDetail = (p: Pick<NosProcess, "process" | "substate" | "notes">) =>
  [`Processo ${p.process}`, p.substate, p.notes].filter(Boolean).join(" · ").slice(0, 1000);

/**
 * O que muda em cada linha (decisões de 07/12/2026):
 *  - Concluído → Ativa, com a data «Concluído em» (a linha conta no ciclo dessa data);
 *  - Em Curso → Em ativação;
 *  - Pendente → Em ativação e pendência «Pendente na NOS» com o subestado e as observações;
 *  - Cancelado → NÃO cancela: abre a pendência «NOS indica cancelado» para a equipa confirmar com o cliente.
 * A pendência da NOS fecha sozinha quando o processo sai de Pendente (ou de Cancelado).
 * Uma pendência aberta no CRM (não da NOS) continua a impedir a ativação: fica um aviso.
 */
export function planNosProcess(p: NosProcess, lines: PlanLine[]): PlanStep[] {
  const steps: PlanStep[] = [];
  if (!p.state) return steps;
  for (const l of lines) {
    if (l.state !== "sold" && l.state !== "activating") continue;
    const nosPending = l.openNos.find((x) => x.typeId === NOS_PENDENCY_TYPES.pending);
    const nosCancelled = l.openNos.find((x) => x.typeId === NOS_PENDENCY_TYPES.cancelled);
    const detail = nosDetail(p);
    const resolve = (x: { id: string } | undefined, why: string) => { if (x) steps.push({ do: "resolvePendency", pendencyId: x.id, resolution: why }); };
    const toActivating = () => { if (l.state === "sold") steps.push({ do: "state", lineId: l.id, to: "activating" }); };
    if (p.state === "pending" || p.state === "cancelled") {
      toActivating();
      const typeId = p.state === "pending" ? NOS_PENDENCY_TYPES.pending : NOS_PENDENCY_TYPES.cancelled;
      const mine = p.state === "pending" ? nosPending : nosCancelled;
      resolve(p.state === "pending" ? nosCancelled : nosPending, `NOS: processo passou a ${p.stateText}`);
      if (!mine) steps.push({ do: "openPendency", lineId: l.id, typeId, detail });
      else if ((mine.detail ?? "") !== detail) steps.push({ do: "updatePendency", pendencyId: mine.id, detail });
      continue;
    }
    resolve(nosPending, `NOS: processo passou a ${p.stateText}`);
    resolve(nosCancelled, `NOS: processo passou a ${p.stateText}`);
    toActivating();
    if (p.state === "concluded") {
      if (!p.concludedOn) steps.push({ do: "warn", lineId: l.id, message: "Concluído sem data «Concluído em»: ative à mão." });
      else if (l.openOther > 0) steps.push({ do: "warn", lineId: l.id, message: "Concluído na NOS, mas há uma pendência aberta no CRM: resolva-a e ative à mão." });
      else steps.push({ do: "state", lineId: l.id, to: "active", activatedOn: p.concludedOn });
    }
  }
  return steps;
}
