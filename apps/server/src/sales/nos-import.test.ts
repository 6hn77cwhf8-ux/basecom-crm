/** Importação do ficheiro de processos da NOS (07/12/2026). Dados inventados. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { cycleForDate, parseNosProcesses } from "@basecom/shared";
import { readWorkbook } from "../imports/excel.js";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createOpportunity, winOpportunity } from "../opportunities/service.js";
import { listProcessRecords, nosProcessesXlsx, processRecord } from "./nos-process-records.js";
import { cycleInput } from "../commissions/service.js";
import { changeLineState, setCommissionCycle, listBackofficeFeedback, registerSale } from "./service.js";
import { importNosProcesses } from "./nos-import.js";

const url = process.env.DATABASE_URL;
const H = ["NIF Cliente", "Nome Cliente", "Comercial", "Estado Processo", "Tipo Movimento", "Nº Processo", "Tarifário", "Subestado", "Concluído em", "Observações"];

async function xlsx(rows: unknown[][], head = H) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(head);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe.skipIf(!url)("Importação de processos NOS", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  type U = typeof users.$inferSelect;
  let ana: U, adm: U;
  const ids: string[] = [];
  const nifs: string[] = [];
  let n = 0;
  async function soldLine() {
    const nif = `3${tag}${String(++n).padStart(2, "0")}`;
    const [c] = await db.insert(companies).values({ nif, name: `NOS ${tag} ${n}`, nameKey: `nos ${tag} ${n}`, accountType: "prospect" }).returning();
    ids.push(c!.id); nifs.push(nif);
    const o = await createOpportunity(db, toPublic(ana), { companyId: c!.id });
    await winOpportunity(db, toPublic(ana), o.id, { soldTypes: { NN: 100 }, nosOp: `72${tag}`.slice(0, 7), l2b: { monthly: 100, contractMonths: 24 } });
    await registerSale(db, toPublic(ana), o.id, [{ kind: "NN", productId: "4p", option: "1 Gbps", quantity: 1, monthly: 100, contractMonths: 24 }]);
    return nif;
  }
  const lineOf = async (nif: string) => (await db.execute(sql`select l.id, l.state, l.activated_on::text as "activatedOn", l.cycle, l.nos_process as "nosProcess" from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id where c.nif = ${nif}`)).rows[0] as { id: string; state: string; activatedOn: string | null; cycle: string | null; nosProcess: string | null };
  const pendsOf = async (id: string) => (await db.execute(sql`select type_id as "typeId", status, detail from pendencies where line_id = ${id}::uuid order by created_at`)).rows as { typeId: string; status: string; detail: string }[];

  beforeAll(async () => {
    const mk = (nm: string, role: "sales" | "admin") => db.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-nos${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    ana = await mk("ana", "sales"); adm = await mk("adm", "admin");
  });
  afterAll(async () => {
    await db.delete(companies).where(inArray(companies.id, ids));
    await db.execute(sql`delete from audit_log where user_id in ${[ana.id, adm.id]}`);
    await db.execute(sql`delete from nos_process_history where user_id in ${[ana.id, adm.id]}`);
    await db.execute(sql`delete from nos_process_records where updated_by in ${[ana.id, adm.id]}`);
    await db.delete(users).where(inArray(users.id, [ana.id, adm.id]));
    await pool.end();
  });

  it("16 dez: processo com 2 moradas — a linha divide-se em partes iguais e cada morada ativa no seu ciclo", async () => {
    const a = await soldLine();
    const P = `P${tag}M`;
    const HM = [...H, "Estado Negócio"];
    const linesOf = async () => (await db.execute(sql`select l.state, l.monthly::float as monthly, l.value::float as value, l.cycle, l.activated_on::text as "activatedOn", l.nos_site as site, l.nos_sites as sites, l.nos_process as process
      from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id where c.nif = ${a} order by l.nos_site`)).rows as { state: string; monthly: number; value: number; cycle: string | null; activatedOn: string | null; site: number; sites: number; process: string }[];
    const value = (await linesOf())[0]!.value;
    const f1 = await xlsx([
      [a, "A", "Ana", "Em Curso", "Novo NIF", P, "4PRO", "", "04/12/2026 10:00", "morada 1", "concluido"],
      [a, "A", "Ana", "Em Curso", "Novo NIF", P, "4PRO", "Em Agendamento", null, "morada 2", "em_curso"],
    ], HM);
    const prev = await importNosProcesses(db, toPublic(adm), f1, false);
    expect(prev.processes[0]!.changes.join(" | ")).toMatch(/dividida em 2 moradas/);
    expect((await linesOf())).toHaveLength(1); // a pré-visualização não grava
    await importNosProcesses(db, toPublic(adm), f1, true);
    const ls = await linesOf();
    expect(ls.map((l) => [l.site, l.sites, l.state, l.monthly, l.cycle, l.process])).toEqual([[1, 2, "active", 50, "C12/2026", P], [2, 2, "activating", 50, null, P]]);
    expect(ls[0]!.value + ls[1]!.value).toBeCloseTo(value, 2);
    // Mesma importação outra vez: nada muda.
    expect((await importNosProcesses(db, toPublic(adm), f1, false)).summary.changes).toBe(0);
    // A 2.ª morada conclui no ciclo seguinte: essa parte conta no C13.
    const f2 = await xlsx([
      [a, "A", "Ana", "Concluído", "Novo NIF", P, "4PRO", "", "04/12/2026 10:00", "morada 1", "concluido"],
      [a, "A", "Ana", "Concluído", "Novo NIF", P, "4PRO", "", "10/12/2026 15:00", "morada 2", "concluido"],
    ], HM);
    await importNosProcesses(db, toPublic(adm), f2, true);
    expect((await linesOf()).map((l) => [l.site, l.state, l.activatedOn, l.cycle])).toEqual([[1, "active", "2026-12-04", "C12/2026"], [2, "active", "2026-12-10", "C13/2026"]]);
  });

  it("22/12/2026: ficheiro sem «Estado Negócio» com um negócio concluído e outro em curso — só ativa a parte concluída", async () => {
    const a = await soldLine();
    const P = `P${tag}L`;
    const H5 = ["Processo", "NIF", "Cliente", "Estado", "Tipo Movimento", "Tarifário", "Concluído em", "Observações (negócio)"];
    const f = await xlsx([
      [P, a, "A", "Em Curso", "Novo NIF", "3PRO", null, "Rua A 26/12 13h 18h"],
      [P, a, "A", "Concluído", "Novo NIF", "4PRO", "04/12/2026 17:21", "Rua B"],
    ], H5);
    const prev = await importNosProcesses(db, toPublic(adm), f, false);
    expect(prev.processes[0]!.changes.join(" | ")).toMatch(/dividida em 2 moradas/);
    await importNosProcesses(db, toPublic(adm), f, true);
    const ls = (await db.execute(sql`select l.state from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id where c.nif = ${a} order by l.nos_site`)).rows as { state: string }[];
    expect(ls.map((l) => l.state)).toEqual(["activating", "active"]);
  });

  it("22/12/2026: contador «Negócios» 1/2 com as duas linhas «Concluído» — só metade ativa", async () => {
    const a = await soldLine();
    const P = `P${tag}C`;
    const H6 = ["NIF Cliente", "Nº Processo", "Estado Processo", "Tipo Movimento", "Concluído em", "Tarifário", "Negócios"];
    const f = await xlsx([
      [a, P, "Concluído", "Novo NIF", "04/12/2026 17:21", "3PRO", "1 de 2"],
      [a, P, "Concluído", "Novo NIF", "04/12/2026 17:21", "4PRO", "1 de 2"],
    ], H6);
    await importNosProcesses(db, toPublic(adm), f, true);
    const ls = (await db.execute(sql`select l.state from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id where c.nif = ${a} order by l.nos_site`)).rows as { state: string }[];
    expect(ls.map((l) => l.state)).toEqual(["active", "activating"]);
  });

  it("23/12/2026: ativação errada (processo 1/2 ativado por inteiro) — o Administrador volta a Em ativação e a importação divide", async () => {
    const a = await soldLine();
    const P = `P${tag}U`;
    const H6 = ["NIF Cliente", "Nº Processo", "Estado Processo", "Tipo Movimento", "Concluído em", "Tarifário"];
    await importNosProcesses(db, toPublic(adm), await xlsx([[a, P, "Concluído", "Novo NIF", "04/12/2026 17:21", "4PRO"]], H6), true);
    const l = await lineOf(a);
    expect(l.state).toBe("active");
    await expect(changeLineState(db, toPublic(ana), l.id, "activating", { note: "Processo 1 de 2" })).rejects.toThrow(/Administrador/);
    await expect(changeLineState(db, toPublic(adm), l.id, "activating", {})).rejects.toThrow(/justificação/);
    await changeLineState(db, toPublic(adm), l.id, "activating", { note: "Processo 1 de 2 na NOS" });
    expect(await lineOf(a)).toMatchObject({ state: "activating", activatedOn: null, cycle: null });
    const H7 = [...H6, "Negócios", "Estado Negócio"];
    await importNosProcesses(db, toPublic(adm), await xlsx([
      [a, P, "Em Curso", "Novo NIF", null, "3PRO", "1 de 2", "Em Curso"],
      [a, P, "Em Curso", "Novo NIF", "04/12/2026 17:21", "4PRO", "1 de 2", "Concluido"],
    ], H7), true);
    const ls = (await db.execute(sql`select l.state from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id where c.nif = ${a} order by l.nos_site`)).rows as { state: string }[];
    expect(ls.map((x) => x.state)).toEqual(["activating", "active"]);
    // Ficha do processo: o que o último ficheiro trouxe e o histórico das mudanças; o comercial vê a sua.
    const f = await processRecord(db, toPublic(ana), P);
    expect(f.fields).toContainEqual(["Estado Processo", "Em Curso"]);
    expect(f.fields).toContainEqual(["Negócios", "1 de 2"]);
    expect(f.deals.map((x) => [x.tariff, x.state])).toEqual([["3PRO", "Em Curso"], ["4PRO", "Concluido"]]);
    expect(f.lines).toHaveLength(2);
    expect(f.history).toHaveLength(2);
    expect(f.history[0]!.changes).toContain("Estado Processo: Concluído → Em Curso");
    expect(f.history[1]!.changes).toEqual(["Processo importado pela primeira vez."]);
    // Importar o mesmo ficheiro outra vez não cria histórico.
    await importNosProcesses(db, toPublic(adm), await xlsx([
      [a, P, "Em Curso", "Novo NIF", null, "3PRO", "1 de 2", "Em Curso"],
      [a, P, "Em Curso", "Novo NIF", "04/12/2026 17:21", "4PRO", "1 de 2", "Concluido"],
    ], H7), true);
    expect((await processRecord(db, toPublic(adm), P)).history).toHaveLength(2);
    // Lista dos processos: o comercial vê o seu; um processo sem venda no CRM só o Administrador vê.
    await importNosProcesses(db, toPublic(adm), await xlsx([[a, `${P}X`, "Pendente", "Novo NIF", null, "4PRO", "0 de 1", "Pendente"]], H7), true);
    const mine = (await listProcessRecords(db, toPublic(ana), { q: P })).processes;
    expect(mine.map((x) => x.process)).toEqual([P]);
    expect(mine[0]).toMatchObject({ state: "in_progress", deals: 2, dealsDone: 1, counter: "1 de 2", crmLines: 2 });
    expect((await listProcessRecords(db, toPublic(adm), { q: P, crm: "without" })).processes.map((x) => x.process)).toEqual([`${P}X`]);
    expect((await listProcessRecords(db, toPublic(adm), { q: P, state: "pending" })).processes.map((x) => x.process)).toEqual([`${P}X`]);
    // 28/12/2026: filtros por tipo de venda, ciclo de venda, ciclo de ativação e comercial.
    const now = cycleForDate(new Date()).label;
    expect((await listProcessRecords(db, toPublic(adm), { q: P, kind: "NN" })).processes.map((x) => x.process)).toEqual([P, `${P}X`].sort().reverse());
    expect((await listProcessRecords(db, toPublic(adm), { q: P, kind: "XSell" })).processes).toEqual([]);
    expect((await listProcessRecords(db, toPublic(adm), { q: P, saleCycle: now })).processes.map((x) => x.process)).toContain(P);
    expect((await listProcessRecords(db, toPublic(adm), { q: P, activationCycle: "C12/2026" })).processes.map((x) => x.process)).toEqual([P]);
    expect((await listProcessRecords(db, toPublic(adm), { q: P, activationCycle: "C11/2026" })).processes).toEqual([]);
    expect((await listProcessRecords(db, toPublic(adm), { q: P, ownerId: ana.id })).processes.map((x) => x.process)).toEqual([P]);
    expect((await listProcessRecords(db, toPublic(adm), { q: P, ownerId: adm.id })).processes).toEqual([]);
    // Exportar: um negócio por linha, com as colunas do ficheiro «Negócios» — volta a ler-se igual.
    const buf = await nosProcessesXlsx(db, toPublic(ana), { q: P });
    const sheets = await readWorkbook(buf);
    const back = parseNosProcesses(sheets[0]!.headers, sheets[0]!.rows).processes;
    expect(back.map((x) => [x.process, x.stateText, x.sites.map((y) => y.state)])).toEqual([[P, "Em Curso (1/2)", ["in_progress", "concluded"]]]);
    expect(sheets[0]!.headers).toContain("Estado no CRM");
  });

  it("23/12/2026: ciclo por exceção — o Administrador põe uma linha Ativa a contar noutro ciclo, com justificação", async () => {
    const a = await soldLine();
    const P = `P${tag}C`;
    const dbg = await importNosProcesses(db, toPublic(adm), await xlsx([[a, P, "Concluído", "Novo NIF", "04/12/2026 10:00", "4PRO"]], ["NIF Cliente", "Nº Processo", "Estado Processo", "Tipo Movimento", "Concluído em", "Tarifário"]), true);
    expect(dbg.summary.changes).toBe(1);
    // (as vendas de teste partilham a OP: lê-se a linha pelo processo)
    const byProc = async () => (await db.execute(sql`select l.id, l.state, l.cycle, l.commission_cycle as "commissionCycle", c.nif from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id where l.nos_process = ${P}`)).rows[0] as { id: string; state: string; cycle: string; commissionCycle: string | null; nif: string };
    const l = await byProc();
    expect(l).toMatchObject({ state: "active", cycle: "C12/2026" });
    const inCycle = async (c: string) => [...(await cycleInput(db, c)).people.values()].flatMap((p) => p.lines).filter((x) => x.nif === l.nif).length;
    const c12 = await inCycle("C12/2026"), c13 = await inCycle("C13/2026");
    expect(c12).toBeGreaterThan(0);
    await expect(setCommissionCycle(db, toPublic(ana), l.id, "C13/2026", "Atraso da NOS")).rejects.toThrow(/Administrador/);
    await expect(setCommissionCycle(db, toPublic(adm), l.id, "C13/2026", "")).rejects.toThrow(/justificação/);
    await expect(setCommissionCycle(db, toPublic(adm), l.id, "C02/2027", "Atraso da NOS")).rejects.toThrow(/futuro/);
    await setCommissionCycle(db, toPublic(adm), l.id, "C13/2026", "Atraso da NOS");
    expect(await byProc()).toMatchObject({ cycle: "C12/2026", commissionCycle: "C13/2026" });
    expect(await inCycle("C12/2026")).toBe(c12 - 1);
    expect(await inCycle("C13/2026")).toBe(c13 + 1);
    // Volta ao ciclo da ativação.
    await setCommissionCycle(db, toPublic(adm), l.id, "C12/2026", "Afinal fica no ciclo da ativação");
    expect(await byProc()).toMatchObject({ commissionCycle: null });
    expect(await inCycle("C12/2026")).toBe(c12);
  });

  it("28/12/2026: tipo diferente na NOS — avisa e mantém o do CRM", async () => {
    const H = ["NIF Cliente", "Nº Processo", "Estado Processo", "Tipo Movimento"];
    const a = await soldLine();
    const P = `P${tag}T1`;
    await importNosProcesses(db, toPublic(adm), await xlsx([[a, P, "Em Curso", "Novo NIF"]], H), true);
    const r = await importNosProcesses(db, toPublic(adm), await xlsx([[a, P, "Em Curso", "Cross Selling"]], H), true);
    expect(r.processes[0]!.warnings.join(" ")).toMatch(/na NOS o tipo é «Cross Selling» \(XSell\), no CRM está NN/);
    const [l] = (await db.execute(sql`select kind from sale_lines where nos_process = ${P}`)).rows as { kind: string }[];
    expect(l!.kind).toBe("NN");
    const [row] = (await listProcessRecords(db, toPublic(adm), { q: P })).processes;
    expect(row).toMatchObject({ kind: "NN", nosKind: "XSell", kindMismatch: true });
  });

  it("28/12/2026: processo com vários negócios sem nenhum concluído — uma linha e UMA pendência; as partes divididas antes juntam-se", async () => {
    const H = ["NIF Cliente", "Nº Processo", "Estado Processo", "Tipo Movimento", "Concluído em", "Tarifário", "Negócios", "Estado Negócio", "Observações"];
    const rows = (a: string, P: string) => [
      [a, P, "Pendente", "Novo NIF", null, "4PRO", "0 de 2", "Pendente", "falta contrato assinado"],
      [a, P, "Pendente", "Novo NIF", null, "ALARME", "0 de 2", "Em Curso", "aguarda técnico"],
    ];
    const linesOfP = async (P: string) => (await db.execute(sql`select l.id, l.monthly::float as monthly, l.nos_site as "nosSite", l.nos_sites as "nosSites",
      (select count(*)::int from pendencies d where d.line_id = l.id and d.status = 'open' and d.type_id like 'nos_%') as pend,
      (select string_agg(d.detail, ' / ') from pendencies d where d.line_id = l.id and d.status = 'open') as detail
      from sale_lines l where l.nos_process = ${P} order by l.nos_site nulls first`)).rows as { id: string; monthly: number; nosSite: number | null; nosSites: number | null; pend: number; detail: string }[];
    // Venda nova: não se divide.
    const a = await soldLine();
    const P = `P${tag}Q1`;
    await importNosProcesses(db, toPublic(adm), await xlsx(rows(a, P), H), true);
    let ls = await linesOfP(P);
    expect(ls).toHaveLength(1);
    expect(ls[0]).toMatchObject({ monthly: 100, nosSites: null, pend: 1 });
    expect(ls[0]!.detail).toContain("4PRO: falta contrato assinado");
    expect(ls[0]!.detail).toContain("ALARME: aguarda técnico");
    // Venda dividida antes (regra antiga), com uma pendência em cada parte: junta-se e fica uma pendência.
    const b = await soldLine();
    const Q = `P${tag}Q2`;
    await importNosProcesses(db, toPublic(adm), await xlsx([[b, Q, "Pendente", "Novo NIF", null, "4PRO", "0 de 1", "Pendente", "x"]], H), true);
    const [one] = await linesOfP(Q);
    await db.execute(sql`update sale_lines set monthly = 50, value = value / 2, nos_site = 1, nos_sites = 2 where id = ${one!.id}::uuid`);
    await db.execute(sql`insert into sale_lines (sale_id, kind, product_id, product_name, option, quantity, monthly, contract_months, value, state, nos_process, nos_site, nos_sites)
      select sale_id, kind, product_id, product_name, option, quantity, 50, contract_months, value, state, nos_process, 2, 2 from sale_lines where id = ${one!.id}::uuid`);
    const [, two] = await linesOfP(Q);
    await db.execute(sql`insert into pendencies (line_id, company_id, owner_id, type_id, type_label, detail, opened_on, created_by)
      select ${two!.id}::uuid, company_id, owner_id, type_id, type_label, 'antiga', opened_on, created_by from pendencies where line_id = ${one!.id}::uuid`);
    const r = await importNosProcesses(db, toPublic(adm), await xlsx(rows(b, Q), H), true);
    expect(r.processes[0]!.changes.join(" ")).toMatch(/voltam a ser uma linha/);
    ls = await linesOfP(Q);
    expect(ls).toHaveLength(1);
    expect(ls[0]).toMatchObject({ monthly: 100, nosSite: null, nosSites: null, pend: 1 });
  });

  it("pré-visualiza sem mexer; grava; Pendente abre pendência que fecha quando conclui; Cancelado não cancela", async () => {
    const [a, b, c] = [await soldLine(), await soldLine(), await soldLine()];
    const P = (x: string) => `P${tag}${x}`;
    const file1 = await xlsx([
      [a, "A", "Ana", "Pendente", "Novo NIF", P("1"), "4PRO", "Ler o Campo Observações", null, "falta doc"],
      [a, "A", "Ana", "Pendente", "Novo NIF", P("1"), "PASSE DESPORTO", "Ler o Campo Observações", null, "falta doc"],
      [b, "B", "Ana", "Concluído", "Novo NIF", P("2"), "3PRO", "Em Agendamento", "04/12/2026 10:00", ""],
      [c, "C", "Ana", "Cancelado", "Novo NIF", P("3"), "2PRO", "", null, "scoring recusado"],
      ["509999999", "Sem venda", "Ana", "Concluído", "Novo NIF", P("9"), "4PRO", "", "01/12/2026", ""],
    ]);
    await expect(importNosProcesses(db, toPublic(ana), file1, false)).rejects.toThrow(/Administrador/);
    const prev = await importNosProcesses(db, toPublic(adm), file1, false);
    expect(prev.summary).toMatchObject({ processes: 4, linked: 3, ignored: 1 });
    expect((await lineOf(a)).state).toBe("sold"); // nada gravado

    await importNosProcesses(db, toPublic(adm), file1, true);
    expect(await lineOf(a)).toMatchObject({ state: "activating", nosProcess: P("1") });
    expect(await pendsOf((await lineOf(a)).id)).toMatchObject([{ typeId: "nos_pending", status: "open", detail: `Processo ${P("1")} · Ler o Campo Observações · falta doc` }]);
    expect(await lineOf(b)).toMatchObject({ state: "active", activatedOn: "2026-12-04", cycle: "C12/2026" });
    expect((await lineOf(c)).state).toBe("activating"); // não passa a Cancelada
    expect(await pendsOf((await lineOf(c)).id)).toMatchObject([{ typeId: "nos_cancelled", status: "open" }]);

    // Segunda importação: o mesmo ficheiro não repete nada.
    expect((await importNosProcesses(db, toPublic(adm), file1, false)).summary.changes).toBe(0);

    // 18/12: ainda Pendente, com comentário novo — atualiza a pendência (a mesma linha no feedback), sem «Comentário» nem histórico.
    const file1b = await xlsx([
      [a, "A", "Ana", "Pendente", "Novo NIF", P("1"), "4PRO", "Ler o Campo Observações", null, "falta doc assinado"],
      [a, "A", "Ana", "Pendente", "Novo NIF", P("1"), "PASSE DESPORTO", "Ler o Campo Observações", null, "falta doc assinado"],
    ]);
    await importNosProcesses(db, toPublic(adm), file1b, true);
    const fbA = (await db.execute(sql`select b.kind, b.text from backoffice_feedback b where b.line_id = ${(await lineOf(a)).id}::uuid`)).rows as { kind: string; text: string }[];
    expect(fbA.filter((x) => x.kind === "comment")).toEqual([]);
    expect(fbA.filter((x) => x.kind === "pendency_open").map((x) => x.text)).toEqual([`Pendência aberta: Pendente na NOS · Processo ${P("1")} · Ler o Campo Observações · falta doc assinado`]);
    expect((await pendsOf((await lineOf(a)).id))[0]!.detail).toBe(`Processo ${P("1")} · Ler o Campo Observações · falta doc assinado`);

    // O processo pendente conclui: fecha a pendência da NOS e ativa.
    const file2 = await xlsx([[a, "A", "Ana", "Concluído", "Novo NIF", P("1"), "4PRO", "", "05/12/2026 09:00", "ok"]]);
    await importNosProcesses(db, toPublic(adm), file2, true);
    expect(await lineOf(a)).toMatchObject({ state: "active", activatedOn: "2026-12-05" });
    expect((await pendsOf((await lineOf(a)).id))[0]!.status).toBe("resolved");

    // 15 dez: comentário novo sem mudança de estado também entra (nota na ficha); repetir não duplica.
    const file3 = await xlsx([[a, "A", "Ana", "Concluído", "Novo NIF", P("1"), "4PRO", "", "05/12/2026 09:00", "cliente pediu 2.ª via da fatura"]]);
    const prev3 = await importNosProcesses(db, toPublic(adm), file3, false);
    expect(prev3.processes[0]!.changes).toEqual(["Comentário novo da NOS: cliente pediu 2.ª via da fatura"]);
    await importNosProcesses(db, toPublic(adm), file3, true);
    // 15 dez: o feedback da NOS vai para o feedback do backoffice, não para o histórico da empresa.
    const fb = (await db.execute(sql`select b.kind, b.text from backoffice_feedback b join companies c on c.id = b.company_id where c.nif = ${a} order by b.at`)).rows as { kind: string; text: string }[];
    expect(fb.map((x) => x.text)).toContain("Concluído: cliente pediu 2.ª via da fatura");
    expect(fb.map((x) => x.kind)).toEqual(expect.arrayContaining(["pendency_open", "pendency_resolved", "state", "comment"]));
    expect((await db.execute(sql`select count(*)::int as n from company_notes n join companies c on c.id = n.company_id where c.nif = ${a} and (n.text like '%NOS%' or n.text like '%processo%')`)).rows[0]).toMatchObject({ n: 0 });
    expect((await importNosProcesses(db, toPublic(adm), file3, false)).summary.changes).toBe(0);
    // 21/12: sem histórico — a lista mostra só o feedback atual da linha (o comentário mais recente da NOS).
    const coA = (await db.execute(sql`select id from companies where nif = ${a}`)).rows[0] as { id: string };
    const list = (await listBackofficeFeedback(db, toPublic(adm), { companyId: coA.id })) as { lineId: string; text: string }[];
    expect(list).toHaveLength(1);
    expect(list[0]!.text).toBe("Concluído: cliente pediu 2.ª via da fatura");
    // Ao abrir a linha vê-se tudo.
    expect((await listBackofficeFeedback(db, toPublic(adm), { lineId: list[0]!.lineId })).length).toBeGreaterThan(1);
  });

  it("15 dez: o agendamento da instalação no comentário vai para a Agenda do comercial (uma tarefa; reagenda se mudar)", async () => {
    const d = await soldLine();
    const P = `PI${tag}`;
    const row = (when: string) => [d, "D", "Ana", "Pendente", "Novo NIF", P, "4PRO", "Em Agendamento", null, `Rua Fictícia, 1, ${when} Cliente avisado`];
    await importNosProcesses(db, toPublic(adm), await xlsx([row("18/12/2030 9h-13h")]), true);
    const t1 = (await db.execute(sql`select t.type, t.origin, t.assigned_to as "assignedTo", t.due_at as "dueAt", t.description from tasks t join companies c on c.id = t.company_id where c.nif = ${d} and t.status = 'open'`)).rows as { type: string; origin: string; assignedTo: string; dueAt: Date; description: string }[];
    expect(t1).toHaveLength(1);
    expect(t1[0]).toMatchObject({ type: "Instalação NOS", origin: "nos_install", assignedTo: ana.id, description: `Instalação NOS 18/12/2030 09h-13h · processo ${P}` });
    expect(new Date(t1[0]!.dueAt).toISOString()).toBe("2030-12-18T09:00:00.000Z");
    expect((await importNosProcesses(db, toPublic(adm), await xlsx([row("18/12/2030 9h-13h")]), false)).summary.changes).toBe(0);
    await importNosProcesses(db, toPublic(adm), await xlsx([row("20/12/2030 14h-18h")]), true);
    const t2 = (await db.execute(sql`select t.due_at as "dueAt" from tasks t join companies c on c.id = t.company_id where c.nif = ${d} and t.status = 'open'`)).rows as { dueAt: Date }[];
    expect(t2.map((x) => new Date(x.dueAt).toISOString())).toEqual(["2030-12-20T14:00:00.000Z"]);
  });

  it("outro ficheiro: recusa e diz as colunas que faltam", async () => {
    const wb = new ExcelJS.Workbook(); wb.addWorksheet("x").addRow(["NIF", "Nome"]);
    await expect(importNosProcesses(db, toPublic(adm), Buffer.from(await wb.xlsx.writeBuffer()), false)).rejects.toThrow(/Nº Processo/);
  });
});
