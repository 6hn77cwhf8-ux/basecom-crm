import { createHash } from "node:crypto";
import { and, eq, ilike, inArray, isNull, ne, sql } from "drizzle-orm";
import { checkChargeback, cycleIndex, cycleFromIndex, parseCycle, parseRunSheet, type CbCheck, type CbLine, type CbOrigin, type RunLine, type SaleKind } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { auditLog, companies, nosCbLines, nosRunImports, nosRunLines, opportunities, saleLineEvents, saleLines, sales, users } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { readWorkbook } from "../imports/excel.js";
import { chargebackAdjustment } from "../commissions/chargebacks.js";

/**
 * Importação do RUN / CB da NOS (09/12/2026, decisões do Administrador):
 * - as colunas encontram-se pelo nome (os ficheiros do NOPTIS mudam de formato); os totais escritos à mão são ignorados;
 * - cada linha do RUN liga-se à venda do CRM (empresa + tipo + ciclo) e o valor concluído passa a ser a Receita Ponderada;
 *   se a venda não existir, cria-se uma venda antiga em nome do Leonardo Rocha;
 * - «Valor do cliente» = 0 → «não paga pela NOS» (downgrades: a NOS mostra mas deixou de pagar);
 * - cada chargeback liga-se ao ciclo original e é verificado: não podemos devolver mais do que a venda rendeu.
 * Só o Administrador; gravar e anular pedem o código 2FA. Múltiplos e comissão NOS: só gerência.
 */

export interface RunReportLine extends RunLine { company: "existing" | "new"; match: "linked" | "created" | "none"; warnings: string[] }
export interface CbReportLine extends CbLine { check: CbCheck; originFound: boolean }

const n = (v: string | null | undefined) => (v == null ? null : Number(v));
const s = (v: number | null) => (v == null ? null : String(v));
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Dono das vendas antigas: o Leonardo Rocha (Administrador); se não existir, quem importa. */
async function oldSalesOwner(db: Db, user: PublicUser) {
  const [u] = await db.select({ id: users.id }).from(users).where(and(ilike(users.name, "leonardo rocha"), eq(users.active, true))).limit(1);
  return u?.id ?? user.id;
}

async function readRun(data: Buffer, fileName: string, cycleOverride?: string) {
  let sheets;
  try { sheets = await readWorkbook(data); } catch { throw new AuthError(400, "Não foi possível ler o ficheiro. Use o Excel do RUN (.xlsx)."); }
  const run: RunLine[] = [];
  const cb: CbLine[] = [];
  const warnings: string[] = [];
  for (const sh of sheets) {
    const f = parseRunSheet([sh.headers, ...sh.rows]);
    run.push(...f.run);
    cb.push(...f.cb);
    warnings.push(...f.warnings.map((w) => `${sh.name}: ${w}`));
  }
  if (!run.length && !cb.length) throw new AuthError(400, "Não encontrei linhas do RUN nem de chargebacks. O ficheiro tem de ter as colunas «NIF» e «Receita Ponderada» (RUN) ou «Tipo CB» / «Charge Back a atribuir» (CB).");
  const cycle = cycleOverride ? parseCycle(cycleOverride) : parseCycle(fileName) ?? sheets.map((sh) => parseCycle(sh.name)).find(Boolean) ?? null;
  const provisional = /provis/i.test(fileName) || sheets.some((sh) => /provis/i.test(sh.name) || /provis/i.test(sh.headers.join(" "))) || (!run.length && cb.length > 0);

  // CB provisório: as linhas do RUN que vierem com ele ainda não são as finais (sem comissão) — esperam pelo RUN do ciclo.
  if (provisional && run.length) { warnings.push(`${run.length} linha(s) do RUN provisório não são gravadas: esperam pelo RUN final do ciclo.`); run.length = 0; }
  return { run, cb, warnings, cycle, provisional };
}

/** Comissão, múltiplo e receita do ciclo original de um chargeback, e os chargebacks já gravados para a mesma venda. */
async function originFor(db: Db, cb: CbLine, sameFile: RunLine[], fileCycle: string, pendingCb: Map<string, number>): Promise<CbOrigin | null> {
  if (!cb.originCycle) return null;
  const key = `${cb.nif}|${cb.originCycle}|${cb.kind ?? ""}`;
  const fromDb = await db.select({ commission: nosRunLines.commission, multiple: nosRunLines.multiple, revenueNet: nosRunLines.revenueNet })
    .from(nosRunLines).innerJoin(nosRunImports, eq(nosRunImports.id, nosRunLines.importId))
    .where(and(eq(nosRunImports.status, "committed"), eq(nosRunLines.nif, cb.nif), eq(nosRunLines.cycle, cb.originCycle), cb.kind ? eq(nosRunLines.kind, cb.kind) : sql`true`));
  const lines = [
    ...fromDb.map((l) => ({ commission: n(l.commission), multiple: n(l.multiple), revenueNet: n(l.revenueNet) })),
    ...(cb.originCycle === fileCycle ? sameFile.filter((l) => l.nif === cb.nif && (!cb.kind || l.kind === cb.kind)) : []),
  ];
  if (!lines.length) return null;
  const [prev] = await db.select({ total: sql<string>`coalesce(sum(${nosCbLines.amount}), 0)` }).from(nosCbLines)
    .innerJoin(nosRunImports, eq(nosRunImports.id, nosCbLines.importId))
    .where(and(eq(nosRunImports.status, "committed"), eq(nosCbLines.nif, cb.nif), eq(nosCbLines.originCycle, cb.originCycle), cb.kind ? eq(nosCbLines.kind, cb.kind) : sql`true`));
  const sum = (k: "commission" | "revenueNet") => lines.some((l) => l[k] != null) ? lines.reduce((a, l) => a + (l[k] ?? 0), 0) : null;
  const multiples = lines.map((l) => l.multiple).filter((m): m is number => m != null);
  return {
    cycle: cb.originCycle,
    commission: sum("commission"),
    multiple: multiples.length ? Math.max(...multiples) : null,
    revenueNet: sum("revenueNet"),
    previousCb: Number(prev?.total ?? 0) + (pendingCb.get(key) ?? 0),
  };
}

/** Linha de venda do CRM para um movimento do RUN: mesma empresa e tipo, ainda sem RUN; primeiro a do mesmo ciclo. */
async function findSaleLine(db: Db, companyId: string, l: RunLine, cycle: string, taken: Set<string>) {
  const rows = await db.select({ id: saleLines.id, kind: saleLines.kind, cycle: saleLines.cycle, value: saleLines.value, nosSite: saleLines.nosSite, nosSites: saleLines.nosSites }).from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .leftJoin(nosRunLines, eq(nosRunLines.saleLineId, saleLines.id))
    .where(and(eq(sales.companyId, companyId), isNull(nosRunLines.id), ne(saleLines.state, "cancelled"), ne(saleLines.state, "not_activated")));
  const free = rows.filter((r) => !taken.has(r.id));
  const same = free.filter((r) => r.kind === l.kind);
  const found = same.find((r) => r.cycle === cycle) ?? same.find((r) => !r.cycle) ?? same[0];
  if (found) return found;
  // 28/12/2026 (Leonardo): o RUN manda no tipo. Sem linha do mesmo tipo, liga à linha do mesmo ciclo com outro tipo
  // (só se houver uma) e muda o tipo, com aviso.
  const inCycle = free.filter((r) => r.cycle === cycle);
  const other = inCycle.length ? inCycle : free.filter((r) => !r.cycle);
  return other.length === 1 ? other[0]! : null;
}

/**
 * Lê o ficheiro e mostra (apply=false) ou grava (apply=true) o RUN e os chargebacks.
 * cycleOverride: o ciclo do RUN quando não está no nome do ficheiro (ex.: «C04/2026»).
 */
export async function importNosRun(db: Db, user: PublicUser, fileName: string, data: Buffer, apply: boolean, cycleOverride?: string) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador importa o RUN.");
  const f = await readRun(data, fileName, cycleOverride);
  if (!f.cycle) throw new AuthError(400, "Não consegui saber o ciclo do RUN pelo nome do ficheiro. Indique o ciclo (ex.: C04/2026).");
  const cycle = f.cycle;
  const sha = createHash("sha256").update(data).digest("hex");
  const [same] = await db.select({ number: nosRunImports.number }).from(nosRunImports).where(and(eq(nosRunImports.fileSha256, sha), eq(nosRunImports.status, "committed")));
  const [sameCycle] = await db.select({ number: nosRunImports.number, provisional: nosRunImports.provisional }).from(nosRunImports)
    .where(and(eq(nosRunImports.cycle, cycle), eq(nosRunImports.status, "committed"), eq(nosRunImports.provisional, f.provisional)));
  const blocked = same ? `Este ficheiro já foi gravado (RUN nº ${same.number}).`
    : sameCycle ? `Já existe ${f.provisional ? "um CB provisório" : "um RUN"} de ${cycle} gravado (nº ${sameCycle.number}). Anule-o primeiro para gravar este.` : null;
  if (apply && blocked) throw new AuthError(409, blocked);

  // Empresas pelo NIF.
  const nifs = [...new Set([...f.run, ...f.cb].map((l) => l.nif))];
  const known = nifs.length ? await db.select({ id: companies.id, nif: companies.nif }).from(companies).where(inArray(companies.nif, nifs)) : [];
  const companyOf = new Map(known.map((c) => [c.nif, c.id]));

  // RUN: ligação às vendas do CRM.
  const taken = new Set<string>();
  const runReport: (RunReportLine & { saleLineId: string | null; previousValue: string | null; previousKind: string | null })[] = [];
  for (const l of f.run) {
    const companyId = companyOf.get(l.nif);
    const rep = { ...l, company: companyId ? "existing" as const : "new" as const, match: "none" as RunReportLine["match"], warnings: [] as string[], saleLineId: null as string | null, previousValue: null as string | null, previousKind: null as string | null };
    runReport.push(rep);
    if (!l.kind) { rep.warnings.push(`Tipo de movimento «${l.movement}» desconhecido: fica só no histórico.`); continue; }
    if (l.clientValue === 0) rep.warnings.push("Valor do cliente 0: não paga pela NOS.");
    const found = companyId ? await findSaleLine(db, companyId, l, cycle, taken) : null;
    if (found) {
      taken.add(found.id);
      rep.match = "linked"; rep.saleLineId = found.id; rep.previousValue = found.value;
      if (found.kind !== l.kind) { rep.previousKind = found.kind; rep.warnings.push(`O tipo muda de ${found.kind} (CRM) para ${l.kind} (RUN).`); }
      if (found.cycle && found.cycle !== cycle) rep.warnings.push(`No CRM a venda está em ${found.cycle}; o RUN é de ${cycle}.`);
      // 16/12/2026: processo com várias moradas (valor dividido em partes iguais) — liga à parte da morada deste ciclo.
      if ((found.nosSites ?? 0) > 1) rep.warnings.push(`No CRM esta venda está dividida por ${found.nosSites} moradas (esta é a ${found.nosSite}/${found.nosSites}). Confirme que o valor do RUN é só o desta morada.`);
    } else rep.match = "created";
  }

  // CB: verificação contra o ciclo original (inclui os chargebacks anteriores do mesmo ficheiro).
  const pendingCb = new Map<string, number>();
  const cbReport: CbReportLine[] = [];
  for (const c of f.cb) {
    const origin = await originFor(db, c, f.run, cycle, pendingCb);
    const check = checkChargeback(c, cycle, origin);
    cbReport.push({ ...c, check, originFound: !!origin });
    const key = `${c.nif}|${c.originCycle}|${c.kind ?? ""}`;
    pendingCb.set(key, (pendingCb.get(key) ?? 0) + (c.amount ?? 0));
  }

  const sum = (xs: (number | null)[]) => r2(xs.reduce<number>((a, v) => a + (v ?? 0), 0));
  const summary = {
    cycle, provisional: f.provisional,
    run: {
      lines: f.run.length, linked: runReport.filter((r) => r.match === "linked").length, created: runReport.filter((r) => r.match === "created").length,
      newCompanies: new Set(runReport.filter((r) => r.company === "new" && r.match === "created").map((r) => r.nif)).size,
      notPaid: f.run.filter((l) => l.clientValue === 0).length,
      weighted: sum(f.run.map((l) => l.weighted)), commission: sum(f.run.map((l) => l.commission)),
    },
    cb: {
      lines: f.cb.length, amount: sum(f.cb.map((c) => c.amount)),
      over: cbReport.filter((c) => c.check.status === "over").length, warning: cbReport.filter((c) => c.check.status === "warning").length,
      unverified: cbReport.filter((c) => c.check.status === "unverified").length, ok: cbReport.filter((c) => c.check.status === "ok").length,
      // Quanto se devolve a mais (cada linha conta só a parte dela que passa o que a venda rendeu).
      overAmount: sum(cbReport.map((c) => c.check.earned == null ? null : Math.max(0, Math.min(Math.abs(c.amount ?? 0), c.check.returned - c.check.earned)))),
    },
    warnings: f.warnings,
  };
  const result = { applied: false, blocked, summary, run: runReport.map(({ saleLineId: _a, previousValue: _b, previousKind: _k, ...r }) => r), cb: cbReport, number: null as number | null };
  if (!apply) return result;

  const ownerId = await oldSalesOwner(db, user);
  const cyc = cycleFromIndex(cycleIndex(cycle)!);
  const activatedOn = cyc.start.toISOString().slice(0, 10);
  const applied = { discounts: 0, discountTotal: 0 };
  const number = await db.transaction(async (tx) => {
    const [imp] = await tx.insert(nosRunImports).values({ cycle, fileName, fileSha256: sha, fileData: data, provisional: f.provisional, summary, createdBy: user.id }).returning();
    const createdCompanies = new Set<string>();
    for (const r of runReport) {
      let companyId = companyOf.get(r.nif) ?? null;
      let createdCompany = false;
      if (!companyId && r.kind) {
        const name = r.name?.trim() || `NIF ${r.nif}`;
        const [c] = await tx.insert(companies).values({ nif: r.nif, name, nameKey: name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim(), accountType: "client" }).returning({ id: companies.id });
        companyId = c!.id; companyOf.set(r.nif, companyId); createdCompanies.add(r.nif); createdCompany = true;
      }
      let saleLineId = r.saleLineId;
      let createdOpportunityId: string | null = null;
      if (r.match === "linked" && saleLineId && r.weighted != null) {
        await tx.update(saleLines).set({ value: String(r.weighted), ...(r.previousKind ? { kind: r.kind! } : {}), updatedAt: new Date() }).where(eq(saleLines.id, saleLineId));
        const [st] = r.previousKind ? await tx.select({ state: saleLines.state }).from(saleLines).where(eq(saleLines.id, saleLineId)) : [];
        if (st) await tx.insert(saleLineEvents).values({ lineId: saleLineId, fromState: st.state, toState: st.state, note: `RUN ${cycle}: tipo mudado de ${r.previousKind} para ${r.kind}`, userId: user.id });
      } else if (r.match === "created" && companyId && r.kind) {
        // Venda antiga (anterior ao CRM): em nome do Leonardo Rocha, ativa no ciclo do RUN. Não mexe na carteira.
        const monthly = r.revenueEnd ?? r.revenueNet ?? r.weighted ?? 0;
        const [o] = await tx.insert(opportunities).values({ companyId, ownerId, stage: "won", soldTypes: { [r.kind]: r.revenueNet ?? monthly }, soldValue: String(r.revenueNet ?? monthly), closedAt: cyc.start, closedBy: ownerId, closedVia: "run" }).returning({ id: opportunities.id });
        const [sale] = await tx.insert(sales).values({ opportunityId: o!.id, companyId, ownerId, walletKind: "NC", createdBy: user.id }).returning({ id: sales.id });
        const [line] = await tx.insert(saleLines).values({
          saleId: sale!.id, kind: r.kind, productId: "run", productName: `Venda antiga (RUN ${cycle})`, monthly: String(monthly), previousMonthly: s(r.revenueStart),
          contractMonths: r.permanenceEnd && r.permanenceEnd >= 30 ? 36 : 24, value: String(r.weighted ?? 0), state: "active", activatedOn, cycle,
        }).returning({ id: saleLines.id });
        saleLineId = line!.id; createdOpportunityId = o!.id;
      }
      await tx.insert(nosRunLines).values({
        importId: imp!.id, cycle, row: r.row, nif: r.nif, companyId, name: r.name, dc: r.dc, movement: r.movement, kind: r.kind,
        revenueStart: s(r.revenueStart), revenueEnd: s(r.revenueEnd), revenueNet: s(r.revenueNet), weighted: s(r.weighted),
        permanenceEnd: s(r.permanenceEnd), permanenceFactor: s(r.permanenceFactor), clientValue: s(r.clientValue), notPaid: r.clientValue === 0,
        multiple: s(r.multiple), commission: s(r.commission), saleLineId, previousValue: r.previousValue, previousKind: r.previousKind, createdOpportunityId, createdCompany,
      });
    }
    let discounts = 0, discountTotal = 0;
    for (const c of cbReport) {
      const [cbRow] = await tx.insert(nosCbLines).values({
        importId: imp!.id, cycle, row: c.row, nif: c.nif, companyId: companyOf.get(c.nif) ?? null, name: c.name, dc: c.dc, movement: c.movement, kind: c.kind,
        percent: s(c.percent), originCycle: c.originCycle, monthlyBefore: s(c.monthlyBefore), monthlyNow: s(c.monthlyNow), reduction: s(c.reduction),
        type: c.type, multiple: s(c.multiple), amount: s(c.amount), checkStatus: c.check.status, checkMessages: c.check.messages, claimStatus: c.check.status === "over" ? "open" : null,
        earned: s(c.check.earned), returned: String(c.check.returned),
      }).returning({ id: nosCbLines.id });
      // Conta-corrente (10/12/2026): desconto ao comercial na comissão seguinte a receber.
      const adj = await chargebackAdjustment(tx as unknown as Db, cbRow!.id, c, cycle);
      if ("adjustment" in adj && adj.adjustment) { discounts++; discountTotal += Number(adj.adjustment.amount); }
    }
    applied.discounts = discounts; applied.discountTotal = r2(discountTotal);
    await tx.insert(auditLog).values({ userId: user.id, action: "importacao_run", entity: "nos_run_import", entityId: imp!.id,
      details: `RUN nº ${imp!.number} · ${cycle}${f.provisional ? " (CB provisório)" : ""} · ${summary.run.lines} linhas (${summary.run.linked} ligadas, ${summary.run.created} vendas antigas) · ${summary.cb.lines} chargebacks (${summary.cb.over} acima do ganho)` });
    return imp!.number;
  });
  return { ...result, applied: true, number, ...applied };
}

/** Lista dos RUN gravados (o mais recente primeiro). */
export async function listNosRuns(db: Db) {
  return db.select({ id: nosRunImports.id, number: nosRunImports.number, cycle: nosRunImports.cycle, fileName: nosRunImports.fileName, provisional: nosRunImports.provisional, status: nosRunImports.status, summary: nosRunImports.summary, createdAt: nosRunImports.createdAt, revertedAt: nosRunImports.revertedAt })
    .from(nosRunImports).orderBy(sql`${nosRunImports.number} desc`);
}

/** Chargebacks de um RUN gravado, com a verificação. */
export async function listNosRunCb(db: Db, id: string) {
  return db.select().from(nosCbLines).where(eq(nosCbLines.importId, id)).orderBy(nosCbLines.row);
}

/** Anula um RUN: repõe os valores das vendas ligadas, apaga as vendas antigas e as empresas criadas (se não tiverem mais nada). */
export async function revertNosRun(db: Db, user: PublicUser, id: string) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador anula o RUN.");
  const [imp] = await db.select().from(nosRunImports).where(eq(nosRunImports.id, id));
  if (!imp) throw new AuthError(404, "RUN não encontrado.");
  if (imp.status !== "committed") throw new AuthError(409, "Este RUN já foi anulado.");
  await db.transaction(async (tx) => {
    const lines = await tx.select().from(nosRunLines).where(eq(nosRunLines.importId, id));
    for (const l of lines) {
      if (l.createdOpportunityId) await tx.delete(opportunities).where(eq(opportunities.id, l.createdOpportunityId));
      else if (l.saleLineId && (l.previousValue != null || l.previousKind)) await tx.update(saleLines).set({ ...(l.previousValue != null ? { value: l.previousValue } : {}), ...(l.previousKind ? { kind: l.previousKind as SaleKind } : {}), updatedAt: new Date() }).where(eq(saleLines.id, l.saleLineId));
    }
    const created = [...new Set(lines.filter((l) => l.createdCompany && l.companyId).map((l) => l.companyId!))];
    for (const c of created) {
      const [used] = await tx.select({ id: opportunities.id }).from(opportunities).where(eq(opportunities.companyId, c)).limit(1);
      if (!used) await tx.delete(companies).where(eq(companies.id, c));
    }
    await tx.delete(nosRunLines).where(eq(nosRunLines.importId, id));
    await tx.delete(nosCbLines).where(eq(nosCbLines.importId, id));
    await tx.update(nosRunImports).set({ status: "reverted", revertedAt: new Date() }).where(eq(nosRunImports.id, id));
    await tx.insert(auditLog).values({ userId: user.id, action: "anular_run", entity: "nos_run_import", entityId: id, details: `RUN nº ${imp.number} · ${imp.cycle} anulado` });
  });
  return { ok: true };
}

/** «A reclamar à NOS» (09/12/2026): chargebacks que devolvem mais do que a venda rendeu, com estado aberto/resolvido. */
export async function listNosClaims(db: Db) {
  return db.select({
    id: nosCbLines.id, cycle: nosCbLines.cycle, originCycle: nosCbLines.originCycle, nif: nosCbLines.nif, name: nosCbLines.name, dc: nosCbLines.dc, kind: nosCbLines.kind,
    type: nosCbLines.type, percent: nosCbLines.percent, multiple: nosCbLines.multiple, amount: nosCbLines.amount, earned: nosCbLines.earned, returned: nosCbLines.returned,
    messages: nosCbLines.checkMessages, status: nosCbLines.claimStatus, note: nosCbLines.claimNote, resolvedAt: nosCbLines.claimResolvedAt, runNumber: nosRunImports.number,
  }).from(nosCbLines).innerJoin(nosRunImports, eq(nosRunImports.id, nosCbLines.importId))
    .where(and(eq(nosRunImports.status, "committed"), sql`${nosCbLines.claimStatus} is not null`))
    .orderBy(sql`${nosCbLines.claimStatus} = 'resolved'`, sql`${nosRunImports.number} desc`, nosCbLines.row);
}

export async function updateNosClaim(db: Db, user: PublicUser, id: string, status: "open" | "resolved", note: string | null) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador.");
  const [r] = await db.update(nosCbLines).set({ claimStatus: status, claimNote: note, claimResolvedAt: status === "resolved" ? new Date() : null })
    .where(and(eq(nosCbLines.id, id), sql`${nosCbLines.claimStatus} is not null`)).returning({ nif: nosCbLines.nif, cycle: nosCbLines.cycle });
  if (!r) throw new AuthError(404, "Reclamação não encontrada.");
  await db.insert(auditLog).values({ userId: user.id, action: "reclamacao_cb", entity: "nos_cb_line", entityId: id, details: `CB ${r.cycle} · NIF ${r.nif} → ${status === "resolved" ? "resolvida" : "aberta"}${note ? ` · ${note}` : ""}` });
  return { ok: true };
}

/** Excel para enviar ao NOPTIS / NOS com os chargebacks em aberto (sem comissões dos comerciais). */
export async function nosClaimsXlsx(db: Db) {
  const ExcelJS = (await import("exceljs")).default;
  const rows = (await listNosClaims(db)).filter((r) => r.status === "open");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("A reclamar");
  ws.columns = [
    { header: "Ciclo do CB", key: "cycle", width: 12 }, { header: "Ciclo da venda", key: "originCycle", width: 14 }, { header: "NIF", key: "nif", width: 12 },
    { header: "Nome Cliente", key: "name", width: 36 }, { header: "Tipo", key: "kind", width: 8 }, { header: "Tipo CB", key: "type", width: 10 },
    { header: "% Chargeback", key: "percent", width: 12 }, { header: "Múltiplo do CB", key: "multiple", width: 14 }, { header: "Charge Back", key: "amount", width: 13 },
    { header: "Comissão recebida", key: "earned", width: 17 }, { header: "Total devolvido", key: "returned", width: 15 }, { header: "Motivo", key: "reason", width: 70 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow({
    cycle: r.cycle, originCycle: r.originCycle, nif: r.nif, name: r.name, kind: r.kind, type: r.type === "total" ? "CB Total" : r.type === "partial" ? "CB Parcial" : "",
    percent: n(r.percent), multiple: n(r.multiple), amount: n(r.amount), earned: n(r.earned), returned: n(r.returned), reason: r.messages.join(" "),
  });
  for (const k of ["amount", "earned", "returned"]) ws.getColumn(k).numFmt = '#,##0.00 "€"';
  ws.getColumn("percent").numFmt = "0%";
  return Buffer.from(await wb.xlsx.writeBuffer());
}
