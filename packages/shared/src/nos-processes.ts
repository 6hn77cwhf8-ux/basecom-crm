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
  states: { "Concluído": "concluded", "Em Curso": "in_progress", "Pendente": "pending", "Cancelado": "cancelled", "Anulado": "cancelled" },
  kinds: { "Novo NIF": "NN", "Cross Selling": "XSell", "Up Selling": "Upsell", "Fidelizada": "FID" },
};

/** Colunas usadas (nome exato do cabeçalho no export da NOS). */
export const NOS_PROCESS_COLUMNS = {
  nif: "NIF Cliente", name: "Nome Cliente", seller: "Comercial", process: "Nº Processo", state: "Estado Processo",
  kind: "Tipo Movimento", substate: "Subestado", notes: "Observações", concludedAt: "Concluído em", tariff: "Tarifário", createdOn: "Data Criação Processo", installedAt: "Data Instalação",
} as const;

/**
 * 14/12/2026: export «Processos» (pendentes) do portal, com outros nomes de colunas. A importação aceita os dois.
 * «Notas (processo)» junta-se às observações.
 */
export const NOS_PROCESS_ALIASES: Partial<Record<keyof typeof NOS_PROCESS_COLUMNS | "processNotes", string[]>> = {
  nif: ["NIF"], name: ["Cliente"], process: ["Processo"], state: ["Estado"], substate: ["Subestado Negócio"],
  notes: ["Observações (negócio)"], createdOn: ["Criado em"], processNotes: ["Notas (processo)"],
};

/**
 * 16/12/2026 (Leonardo): um processo com várias moradas (no portal «0/2») vem numa linha por morada (negócio),
 * cada uma com o seu «Estado Negócio» e «Concluído em». O valor da venda divide-se em partes iguais pelas moradas
 * e cada parte conta no ciclo em que a sua morada é concluída (por vezes sai partido em ciclos).
 */
export const NOS_SITE_STATE_COLUMN = "Estado Negócio";
/** Contador de negócios do portal (concluídos/total, ex.: «1/2»). */
export const NOS_COUNT_COLUMNS = ["Negócios", "Negócios Concluídos", "Negócios (concluídos/total)"];

/** Uma morada (negócio) de um processo. */
export interface NosSite {
  state: NosProcessState | null;
  stateText: string;
  concludedOn: string | null;
  substate: string;
  notes: string;
  tariff: string;
}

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
  /** Moradas (uma por linha do ficheiro), só quando o ficheiro traz «Estado Negócio». */
  sites: NosSite[];
  /** Contador do portal (concluídos/total), quando o ficheiro o traz. */
  negocios?: { done: number; total: number };
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/_/g, " ").trim().toLowerCase();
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
  // 16/12/2026 (Leonardo): a data de ativação é a que vier no processo — «Concluído em» ou, sem ela, «Data Instalação».
  const doneOn = (r: unknown[]) => (idx.concludedAt >= 0 ? nosDate(r[idx.concludedAt]) : null) ?? (idx.installedAt >= 0 ? nosDate(r[idx.installedAt]) : null);
  const siteIdx = headers.findIndex((x) => norm(x) === norm(NOS_SITE_STATE_COLUMN));
  const site = (r: unknown[], col = siteIdx): NosSite => {
    const stateText = text(r[col]);
    return { state: stateOf(stateText), stateText, concludedOn: doneOn(r),
      substate: get(r, "substate"), notes: [get(r, "notes"), get(r, "processNotes")].filter(Boolean).join(" · "), tariff: get(r, "tariff") };
  };
  const byProcess = new Map<string, NosProcess>();
  // 22/12/2026 (Latincourage): sem «Estado Negócio», guardam-se as linhas de cada processo; se trouxerem estados diferentes,
  // cada linha é um negócio (nunca se ativa o processo todo pelo estado da primeira linha).
  const rowsOf = new Map<string, unknown[][]>();
  for (const r of rows) {
    if (siteIdx < 0) { const k = get(r, "process"); if (k) rowsOf.set(k, [...(rowsOf.get(k) ?? []), r]); }
    const process = get(r, "process");
    if (!process) continue;
    const tariff = get(r, "tariff");
    const found = byProcess.get(process);
    if (found) {
      if (tariff && !found.tariffs.includes(tariff)) found.tariffs.push(tariff);
      if (siteIdx >= 0) found.sites.push(site(r));
      continue;
    }
    const stateText = get(r, "state");
    const kindText = get(r, "kind");
    byProcess.set(process, {
      process, nif: get(r, "nif").replace(/\D/g, ""), name: get(r, "name"), seller: get(r, "seller"),
      state: stateOf(stateText), stateText, kind: kindOf(kindText), kindText,
      substate: get(r, "substate"), notes: [get(r, "notes"), get(r, "processNotes")].filter(Boolean).join(" · "),
      concludedOn: doneOn(r),
      tariffs: tariff ? [tariff] : [],
      sites: siteIdx >= 0 ? [site(r)] : [],
    });
  }
  // 22/12/2026 (Leonardo): o portal mostra os negócios concluídos/total («1/2»). Com essa coluna, manda o contador:
  // só ficam concluídas tantas partes quantas o portal diz, mesmo que as linhas digam todas «Concluído».
  const countIdx = headers.findIndex((x) => NOS_COUNT_COLUMNS.some((c) => norm(c) === norm(x)));
  if (countIdx >= 0) {
    const firstRow = new Map<string, unknown[]>();
    for (const r of rows) { const k = get(r, "process"); if (k && !firstRow.has(k)) firstRow.set(k, r); }
    for (const p of byProcess.values()) {
      const m = /^\s*(\d+)\s*(?:\/|de)\s*(\d+)\s*$/i.exec(text(firstRow.get(p.process)?.[countIdx]));
      if (!m) continue;
      const done = Number(m[1]), total = Number(m[2]);
      if (total < 1 || done > total) continue;
      p.negocios = { done, total };
      if (total === 1) { if (done === 0 && p.state === "concluded") p.state = "in_progress"; continue; }
      const rest: NosProcessState = p.state === "pending" ? "pending" : p.state === "cancelled" && done === 0 ? "cancelled" : "in_progress";
      const base = p.sites.length === total ? p.sites : Array.from({ length: total }, () => ({ state: p.state, stateText: p.stateText, concludedOn: p.concludedOn, substate: p.substate, notes: p.notes, tariff: "" }));
      // As concluídas primeiro (as que o ficheiro já dá como concluídas, depois as restantes, até ao número do contador).
      const order = base.map((x, i) => i).sort((a, b) => Number(base[b]!.state === "concluded") - Number(base[a]!.state === "concluded"));
      const when = base.find((x) => x.concludedOn)?.concludedOn ?? p.concludedOn;
      p.sites = base.map((x, i) => {
        const isDone = order.indexOf(i) < done;
        return isDone ? { ...x, state: "concluded" as const, stateText: "Concluído", concludedOn: x.concludedOn ?? when }
          // Por concluir: fica o estado do próprio negócio (se o ficheiro o trouxer); só um «Concluído» que o contador desmente muda.
          : x.state && x.state !== "concluded" && p.sites.length === total ? { ...x, concludedOn: null }
          : { ...x, state: rest, stateText: rest === "pending" ? "Pendente" : rest === "cancelled" ? "Cancelado" : "Em Curso", concludedOn: null };
      });
      p.state = done === total ? "concluded" : rest;
      p.stateText = done === total ? "Concluído" : `${rest === "pending" ? "Pendente" : rest === "cancelled" ? "Cancelado" : "Em Curso"} (${done}/${total})`;
    }
  }
  if (siteIdx < 0) for (const p of byProcess.values()) {
    if (p.negocios) continue;
    const rs = rowsOf.get(p.process) ?? [];
    if (rs.length > 1 && new Set(rs.map((r) => stateOf(get(r, "state")) ?? get(r, "state"))).size > 1) {
      p.sites = rs.map((r) => site(r, idx.state));
      // O processo só está concluído quando todos os negócios estão; senão fica «Em Curso» (ou Pendente, se algum estiver).
      const st = p.sites.map((x) => x.state);
      p.state = st.every((x) => x === "concluded") ? "concluded" : st.includes("pending") ? "pending" : st.every((x) => x === "cancelled") ? "cancelled" : "in_progress";
    }
  }
  return { processes: [...byProcess.values()], missing };
}

/** O processo visto só por uma morada (estado, conclusão e comentário dessa morada). */
export function nosSiteProcess(p: NosProcess, s: NosSite): NosProcess {
  return { ...p, state: s.state, stateText: s.stateText, concludedOn: s.concludedOn, substate: s.substate || p.substate, notes: s.notes || p.notes, sites: [] };
}

/** Divide um valor em n partes iguais ao cêntimo; o resto (cêntimos) vai para a última. */
export function splitEqually(total: number, n: number): number[] {
  const cents = Math.round(total * 100);
  const part = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? cents - part * (n - 1) : part) / 100);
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
      if (!p.concludedOn) steps.push({ do: "warn", lineId: l.id, message: "Concluído sem data («Concluído em» ou «Data Instalação»): ative à mão." });
      else if (l.openOther > 0) steps.push({ do: "warn", lineId: l.id, message: "Concluído na NOS, mas há uma pendência aberta no CRM: resolva-a e ative à mão." });
      else steps.push({ do: "state", lineId: l.id, to: "active", activatedOn: p.concludedOn });
    }
  }
  return steps;
}

/**
 * 15/12/2026 (Leonardo): agendamento da instalação que a NOS escreve no comentário, por exemplo
 * «… Rua X, 07/12 13h-18h …». Lê as datas com janela horária (dd/mm[/aaaa] HHh-HHh) e devolve a mais recente
 * que ainda não passou (hoje conta). Sem ano, é o ano de hoje — ou o seguinte se a data ficasse mais de 60 dias para trás.
 */
export function nosInstallSlot(text: string, today: string): { date: string; from: string; to: string } | null {
  const re = /(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?,?\s*(?:das\s*)?(\d{1,2})(?:h|:)(\d{2})?\s*(?:-|–|às|as|a)\s*(\d{1,2})(?:h|:)(\d{2})?/gi;
  const y0 = Number(today.slice(0, 4));
  let best: { date: string; from: string; to: string } | null = null;
  for (const m of text.matchAll(re)) {
    const d = Number(m[1]), mo = Number(m[2]), h1 = Number(m[4]), h2 = Number(m[6]);
    if (d < 1 || d > 31 || mo < 1 || mo > 12 || h1 > 23 || h2 > 23 || h2 <= h1) continue;
    const pad = (n: number) => String(n).padStart(2, "0");
    let y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : y0;
    let date = `${y}-${pad(mo)}-${pad(d)}`;
    if (!m[3] && Date.parse(date) < Date.parse(today) - 60 * 86_400_000) { y++; date = `${y}-${pad(mo)}-${pad(d)}`; }
    if (date < today) continue;
    const slot = { date, from: `${pad(h1)}:${m[5] ?? "00"}`, to: `${pad(h2)}:${m[7] ?? "00"}` };
    if (!best || slot.date > best.date || (slot.date === best.date && slot.from > best.from)) best = slot;
  }
  return best;
}

/** Colunas que são de cada negócio (o resto do ficheiro é do processo). */
const DEAL_COLUMNS: Record<string, keyof NosDealRecord> = {
  "Tarifário": "tariff", "Estado Negócio": "state", "Concluído em": "concludedAt", "Data Instalação": "installedOn",
  "Subestado": "substate", "Subestado Negócio": "substate", "Observações": "notes", "Observações (negócio)": "notes",
};

export interface NosDealRecord { tariff: string; state: string; concludedAt: string; installedOn: string; substate: string; notes: string }
export interface NosProcessRecord { process: string; fields: [string, string][]; deals: NosDealRecord[] }

/** Texto de uma célula para a ficha: datas em dd/mm/aaaa (com a hora, se tiver). */
export function nosCellText(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const iso = v.toISOString();
    const d = `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
    return iso.slice(11, 16) === "00:00" ? d : `${d} ${iso.slice(11, 16)}`;
  }
  return text(v);
}

/**
 * 23/12/2026 (Leonardo): a ficha do processo no CRM, como no portal — o que o ficheiro traz, tal e qual:
 * os dados do processo (primeira linha) e um negócio por linha (tarifário, estado, conclusão, instalação, subestado, observações).
 */
export function nosProcessRecords(headers: string[], rows: unknown[][]): NosProcessRecord[] {
  const pIdx = headers.findIndex((h) => ["Nº Processo", "Processo"].some((x) => norm(x) === norm(h)));
  if (pIdx < 0) return [];
  const dealCol = headers.map((h) => Object.entries(DEAL_COLUMNS).find(([k]) => norm(k) === norm(h))?.[1] ?? null);
  const out = new Map<string, NosProcessRecord>();
  for (const r of rows) {
    const process = text(r[pIdx]);
    if (!process) continue;
    let rec = out.get(process);
    if (!rec) {
      rec = { process, fields: headers.map((h, i) => [h, dealCol[i] ? "" : nosCellText(r[i])] as [string, string]).filter(([h, v], i) => !dealCol[i] && h.trim() && v !== ""), deals: [] };
      out.set(process, rec);
    }
    const d: NosDealRecord = { tariff: "", state: "", concludedAt: "", installedOn: "", substate: "", notes: "" };
    headers.forEach((_, i) => { const k = dealCol[i]; if (k) { const v = nosCellText(r[i]); if (v) d[k] = d[k] ? `${d[k]} · ${v}` : v; } });
    if (Object.values(d).some(Boolean)) rec.deals.push(d);
  }
  return [...out.values()];
}

/** Estado de um texto do portal («Concluido», «Em Curso», …) pelas regras configuradas; null se não for conhecido. */
export function nosStateOf(text: string, rules: NosProcessRules = DEFAULT_NOS_PROCESS_RULES): NosProcessState | null {
  return Object.entries(rules.states).find(([k]) => norm(k) === norm(text))?.[1] ?? null;
}

/** Tipo de venda de um «Tipo Movimento» do portal (Novo NIF → NN, …) pelas regras configuradas; null se não for conhecido. */
export function nosKindOf(text: string, rules: NosProcessRules = DEFAULT_NOS_PROCESS_RULES): SaleKind | null {
  return Object.entries(rules.kinds).find(([k]) => norm(k) === norm(text))?.[1] ?? null;
}
