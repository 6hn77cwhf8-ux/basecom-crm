import { and, desc, eq, inArray, or } from "drizzle-orm";
import { cycleForDate, LINE_STATE_LABEL, nosDate, nosKindOf, nosStateOf, nosProcessRecords as recordsOf, type LineState, type NosDealRecord } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { auditLog, backofficeFeedback, nosProcessHistory, nosProcessRecords, saleLines, sales, users } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { canSee, visibleUserIds } from "../teams/service.js";
import { getSetting } from "../settings.js";

type Fields = [string, string][];
const dealName = (d: NosDealRecord, i: number) => `Negócio ${i + 1}${d.tariff ? ` (${d.tariff})` : ""}`;
const DEAL_LABEL: [keyof NosDealRecord, string][] = [["state", "estado"], ["concludedAt", "concluído em"], ["installedOn", "instalação"], ["substate", "subestado"], ["notes", "observações"]];

/** O que mudou na ficha entre duas importações, em frases curtas. */
export function recordChanges(old: { fields: Fields; deals: NosDealRecord[] } | null, fields: Fields, deals: NosDealRecord[]): string[] {
  if (!old) return ["Processo importado pela primeira vez."];
  const out: string[] = [];
  const before = new Map(old.fields);
  for (const [k, v] of fields) if ((before.get(k) ?? "") !== v) out.push(`${k}: ${before.get(k) || "—"} → ${v || "—"}`);
  for (const [k, v] of old.fields) if (v && !fields.some(([h]) => h === k)) out.push(`${k}: ${v} → —`);
  deals.forEach((d, i) => {
    const o = old.deals[i]?.tariff === d.tariff ? old.deals[i] : old.deals.find((x) => x.tariff === d.tariff) ?? old.deals[i];
    if (!o) { out.push(`${dealName(d, i)}: novo${d.state ? ` · ${d.state}` : ""}`); return; }
    for (const [k, l] of DEAL_LABEL) if ((o[k] ?? "") !== d[k]) out.push(`${dealName(d, i)} · ${l}: ${o[k] || "—"} → ${d[k] || "—"}`);
  });
  if (old.deals.length > deals.length) out.push(`Negócios: ${old.deals.length} → ${deals.length}`);
  return out;
}

/** Grava a ficha de cada processo do ficheiro; o histórico só leva entrada quando algo mudou. */
export async function saveProcessRecords(db: Db, userId: string, headers: string[], rows: unknown[][], nifOf: (process: string) => string | null) {
  const recs = recordsOf(headers, rows);
  if (!recs.length) return 0;
  const old = new Map((await db.select().from(nosProcessRecords).where(inArray(nosProcessRecords.process, recs.map((r) => r.process)))).map((r) => [r.process, r]));
  let changed = 0;
  const now = new Date();
  for (const r of recs) {
    const o = old.get(r.process);
    const changes = recordChanges(o ? { fields: o.fields as Fields, deals: o.deals as NosDealRecord[] } : null, r.fields, r.deals);
    if (!changes.length) continue;
    changed++;
    await db.insert(nosProcessRecords).values({ process: r.process, nif: nifOf(r.process), fields: r.fields, deals: r.deals, updatedAt: now, updatedBy: userId })
      .onConflictDoUpdate({ target: nosProcessRecords.process, set: { nif: nifOf(r.process), fields: r.fields, deals: r.deals, updatedAt: now, updatedBy: userId } });
    await db.insert(nosProcessHistory).values({ process: r.process, at: now, userId, changes });
  }
  return changed;
}

/**
 * Ficha do processo (só leitura). O Administrador vê todos; os outros só os processos ligados a vendas que já veem
 * (comercial as suas, Chefe de Equipa as da equipa).
 */
export async function processRecord(db: Db, user: PublicUser, process: string) {
  const lines = await db.select({ id: saleLines.id, state: saleLines.state, kind: saleLines.kind, monthly: saleLines.monthly, cycle: saleLines.cycle, activatedOn: saleLines.activatedOn,
    nosSite: saleLines.nosSite, nosSites: saleLines.nosSites, productName: saleLines.productName, ownerId: sales.ownerId, owner: users.name, companyId: sales.companyId, nosOp: sales.nosOp })
    .from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).innerJoin(users, eq(users.id, sales.ownerId)).where(eq(saleLines.nosProcess, process));
  if (user.role !== "admin") {
    let ok = false;
    for (const l of lines) if (l.ownerId === user.id || (user.role !== "sales" && (await canSee(db, user, l.ownerId)))) { ok = true; break; }
    if (!ok) throw new AuthError(404, "Processo não encontrado.");
  }
  const [rec] = await db.select().from(nosProcessRecords).where(eq(nosProcessRecords.process, process));
  const history = await db.select({ at: nosProcessHistory.at, user: users.name, changes: nosProcessHistory.changes }).from(nosProcessHistory)
    .leftJoin(users, eq(users.id, nosProcessHistory.userId)).where(and(eq(nosProcessHistory.process, process))).orderBy(desc(nosProcessHistory.at)).limit(1);
  // 28/12/2026 (Leonardo): o feedback do backoffice fica dentro da ficha do processo; das importações só interessa a última.
  const feedback = await db.select({ at: backofficeFeedback.at, kind: backofficeFeedback.kind, text: backofficeFeedback.text, user: users.name }).from(backofficeFeedback)
    .leftJoin(users, eq(users.id, backofficeFeedback.userId)).where(lines.length ? or(eq(backofficeFeedback.process, process), inArray(backofficeFeedback.lineId, lines.map((l) => l.id))) : eq(backofficeFeedback.process, process)).orderBy(desc(backofficeFeedback.at)).limit(200);
  return {
    process,
    fields: (rec?.fields ?? []) as Fields,
    deals: (rec?.deals ?? []) as NosDealRecord[],
    updatedAt: rec?.updatedAt ?? null,
    lines: lines.map((l) => ({ ...l, stateLabel: LINE_STATE_LABEL[l.state as LineState] })),
    lastChange: history[0] ? { at: history[0].at, user: history[0].user, changes: history[0].changes as string[] } : null,
    feedback,
  };
}

/**
 * 23/12/2026 (Leonardo): lista dos processos, como no portal. O Administrador vê todos (também os que não têm venda
 * no CRM); os outros só os ligados a vendas que já veem.
 */
export type ProcessFilter = { q?: string; state?: string; crm?: "with" | "without"; saleCycle?: string; activationCycle?: string; kind?: string; ownerId?: string; minValue?: number; maxValue?: number };
export async function listProcessRecords(db: Db, user: PublicUser, f: ProcessFilter = {}) {
  const recs = await db.select().from(nosProcessRecords).orderBy(desc(nosProcessRecords.updatedAt)).limit(5000);
  const links = recs.length ? await db.select({ process: saleLines.nosProcess, state: saleLines.state, ownerId: sales.ownerId, owner: users.name, companyId: sales.companyId,
    kind: saleLines.kind, createdAt: saleLines.createdAt, cycle: saleLines.cycle, commissionCycle: saleLines.commissionCycle, monthly: saleLines.monthly })
    .from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).innerJoin(users, eq(users.id, sales.ownerId))
    .where(inArray(saleLines.nosProcess, recs.map((r) => r.process))) : [];
  const vis = await visibleUserIds(db, user);
  const rules = await getSetting(db, "nosProcessRules");
  const q = (f.q ?? "").trim().toLowerCase();
  const rows = recs.map((r) => {
    const fields = new Map(r.fields as Fields);
    const get = (...ks: string[]) => ks.map((k) => fields.get(k)).find(Boolean) ?? "";
    const deals = r.deals as NosDealRecord[];
    const ls = links.filter((l) => l.process === r.process);
    const stateText = get("Estado Processo", "Estado");
    const state = stateText ? nosStateOf(stateText, rules) : null;
    const kindText = get("Tipo Movimento");
    // 28/12/2026 (Leonardo): ciclo de venda = ciclo em que a venda foi registada no CRM (ou, sem venda, o da criação do processo);
    // ciclo de ativação = o ciclo em que as linhas Ativas contam (ou, sem venda, o do último negócio concluído).
    const cyc = (d: string | null) => (d ? cycleForDate(new Date(`${d}T12:00:00Z`)).label : null);
    const firstSale = ls.map((l) => l.createdAt).sort((x, y) => x.getTime() - y.getTime())[0];
    const saleCycle = firstSale ? cycleForDate(firstSale).label : cyc(nosDate(get("Data Criação Processo", "Data Criação")));
    const activeCycles = [...new Set(ls.filter((l) => l.state === "active").map((l) => l.commissionCycle ?? l.cycle).filter((c): c is string => !!c))];
    const lastDone = deals.filter((d) => nosStateOf(d.state, rules) === "concluded").map((d) => nosDate(d.concludedAt)).filter((d): d is string => !!d).sort().pop() ?? null;
    const activationCycles = ls.length ? activeCycles : state === "concluded" || lastDone ? [cyc(lastDone)].filter((c): c is string => !!c) : [];
    return {
      process: r.process, nif: r.nif ?? get("NIF Cliente", "NIF"), name: get("Nome Cliente", "Cliente"), partnerOwner: get("Comercial"),
      kindText, kind: ls[0]?.kind ?? nosKindOf(kindText, rules), nosKind: nosKindOf(kindText, rules),
      kindMismatch: ls.length > 0 && !!nosKindOf(kindText, rules) && ls.some((l) => l.kind !== nosKindOf(kindText, rules)), saleCycle, activationCycles, monthly: ls.length ? Math.round(ls.reduce((a, l) => a + Number(l.monthly ?? 0), 0) * 100) / 100 : null, ownerIds: [...new Set(ls.map((l) => l.ownerId))],
      createdText: get("Data Criação Processo", "Data Criação"), stateText, state,
      deals: deals.length, dealsDone: deals.filter((d) => nosStateOf(d.state, rules) === "concluded").length, counter: get("Negócios"),
      nextInstall: deals.map((d) => d.installedOn).filter(Boolean).sort()[0] ?? "",
      updatedAt: r.updatedAt, crmLines: ls.length, crmOwners: [...new Set(ls.map((l) => l.owner))], companyId: ls[0]?.companyId ?? null,
      crmStates: [...new Set(ls.map((l) => LINE_STATE_LABEL[l.state as LineState]))],
      visible: vis === null || ls.some((l) => vis.includes(l.ownerId)),
    };
  }).filter((r) => r.visible
    && (!f.state || r.state === f.state)
    && (!f.crm || (f.crm === "with" ? r.crmLines > 0 : r.crmLines === 0))
    && (!f.kind || r.kind === f.kind)
    && (!f.saleCycle || r.saleCycle === f.saleCycle)
    && (!f.activationCycle || r.activationCycles.includes(f.activationCycle))
    && (!f.ownerId || r.ownerIds.includes(f.ownerId))
    && (f.minValue == null || (r.monthly != null && r.monthly >= f.minValue))
    && (f.maxValue == null || (r.monthly != null && r.monthly <= f.maxValue))
    && (!q || `${r.process} ${r.nif} ${r.name} ${r.partnerOwner} ${r.crmOwners.join(" ")}`.toLowerCase().includes(q)));
  return { processes: rows.map(({ visible: _v, ownerIds: _o, ...r }) => r) };
}

/**
 * 23/12/2026 (Leonardo): exporta a lista dos processos (com os filtros escolhidos) para Excel, um negócio por linha —
 * as mesmas colunas do ficheiro «Negócios» (pode voltar a ser importado), mais o estado no CRM.
 */
export async function nosProcessesXlsx(db: Db, user: PublicUser, f: ProcessFilter = {}) {
  const ExcelJS = (await import("exceljs")).default;
  const { processes } = await listProcessRecords(db, user, f);
  const recs = new Map(processes.length ? (await db.select().from(nosProcessRecords).where(inArray(nosProcessRecords.process, processes.map((p) => p.process)))).map((r) => [r.process, r]) : []);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Negócios");
  ws.columns = [
    ["Nº Processo", 13], ["NIF Cliente", 12], ["Nome Cliente", 36], ["Comercial", 22], ["Estado Processo", 15], ["Tipo Movimento", 20], ["Negócios", 10],
    ["Tarifário", 14], ["Estado Negócio", 15], ["Concluído em", 17], ["Data Instalação", 15], ["Subestado", 16], ["Observações", 40], ["Notas (processo)", 40],
    ["Data Criação Processo", 19], ["Estado no CRM", 22], ["Comercial no CRM", 22], ["Atualizado no CRM", 17],
  ].map(([header, width]) => ({ header: header as string, key: header as string, width: width as number }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const pt = (d: Date) => d.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "short", timeStyle: "short" });
  for (const p of processes) {
    const r = recs.get(p.process);
    const fields = new Map((r?.fields ?? []) as Fields);
    const deals = (r?.deals ?? []) as NosDealRecord[];
    const base = {
      "Nº Processo": p.process, "NIF Cliente": p.nif, "Nome Cliente": p.name, "Comercial": p.partnerOwner, "Estado Processo": p.stateText, "Tipo Movimento": p.kindText,
      "Negócios": p.counter, "Notas (processo)": fields.get("Notas (processo)") ?? "", "Data Criação Processo": p.createdText,
      "Estado no CRM": p.crmLines ? p.crmStates.join(", ") : "Sem venda", "Comercial no CRM": p.crmOwners.join(", "), "Atualizado no CRM": pt(new Date(p.updatedAt)),
    };
    for (const d of deals.length ? deals : [null]) ws.addRow({ ...base, ...(d ? {
      "Tarifário": d.tariff, "Estado Negócio": d.state, "Concluído em": d.concludedAt, "Data Instalação": d.installedOn, "Subestado": d.substate, "Observações": d.notes,
    } : {}) });
  }
  ws.autoFilter = { from: "A1", to: "R1" };
  await db.insert(auditLog).values({ userId: user.id, action: "exportacao_processos_nos", details: `${processes.length} processos${f.state ? ` · ${f.state}` : ""}${f.crm ? ` · ${f.crm}` : ""}${f.q ? ` · «${f.q}»` : ""}` });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
