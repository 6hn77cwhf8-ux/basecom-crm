/** Importação do RUN / CB da NOS (09/12/2026). Dados inventados. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, nosRunImports, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createOpportunity, winOpportunity } from "../opportunities/service.js";
import { registerSale } from "./service.js";
import { importNosRun, listNosClaims, nosClaimsXlsx, revertNosRun, updateNosClaim } from "./run-import.js";

const url = process.env.DATABASE_URL;
const RUN_H = ["Nome do DC", "NIF", "Nome Cliente", "Tipo Movimento", "Cross-Sell/Up-Sell", "Receita Liquida Cliente_inicio Ciclo", "Receita Liquida Cliente_Final Ciclo", "Receita Liquida", "Receita Ponderada", "Valor do cliente", "MULTIPLO COMISSIONAMENTO 2º ESCALÃO", "VALOR DA COMISSÃO COM PENALIZAÇÕES DE PEX"];
const CB_H = ["Nome", "NIF", "Nome Cliente", "Tipo Movimento", "% Chargeback", "CicloPagamento", "Mensalidade Final_Ciclo Comissionamento", "Mensalidade Atual", "Redução de Receita", "Tipo CB", "Multiplos Finais", "Charge Back a atribuir"];

async function xlsx(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("RUN");
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe.skipIf(!url)("Importação do RUN / CB", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const year = 2100 + (Number(tag) % 800);
  type U = typeof users.$inferSelect;
  let ana: U, adm: U;
  const nifA = `5${tag}01`, nifB = `5${tag}02`, nifC = `5${tag}03`, nifD = `5${tag}04`;
  const runIds: string[] = [];

  beforeAll(async () => {
    const mk = (nm: string, role: "sales" | "admin") => db.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-run${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    ana = await mk("ana", "sales"); adm = await mk("adm", "admin");
    const [c] = await db.insert(companies).values({ nif: nifA, name: `RUN ${tag} A`, nameKey: `run ${tag} a`, accountType: "prospect" }).returning();
    const o = await createOpportunity(db, toPublic(ana), { companyId: c!.id });
    await winOpportunity(db, toPublic(ana), o.id, { soldTypes: { NN: 100 }, nosOp: `73${tag}`.slice(0, 7), l2b: { monthly: 100, contractMonths: 24 } });
    await registerSale(db, toPublic(ana), o.id, [{ kind: "NN", productId: "4p", option: "1 Gbps", quantity: 1, monthly: 100, contractMonths: 24 }]);
  });
  afterAll(async () => {
    await db.delete(nosRunImports).where(inArray(nosRunImports.id, runIds));
    await db.delete(companies).where(inArray(companies.nif, [nifA, nifB, nifC, nifD]));
    await db.execute(sql`delete from audit_log where user_id in ${[ana.id, adm.id]}`);
    await db.execute(sql`delete from opportunities where owner_id in ${[ana.id, adm.id]}`);
    await db.delete(users).where(inArray(users.id, [ana.id, adm.id]));
    await pool.end();
  });
  const valueOf = async (nif: string) => (await db.execute(sql`select l.value::float as v, s.owner_id as "ownerId", l.state, l.cycle from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id where c.nif = ${nif}`)).rows as { v: number; ownerId: string; state: string; cycle: string }[];
  const idOf = async (n: number) => (await db.select({ id: nosRunImports.id }).from(nosRunImports).where(sql`number = ${n}`))[0]!.id;

  it("liga a venda do CRM, cria venda antiga, marca «não paga» e verifica os chargebacks", async () => {
    const run = await xlsx([
      RUN_H,
      ["Ana", nifA, "A LDA", "Receita angariada", "", 0, 100, 100, 100, 100, 7.5, 750],
      ["Ana", nifB, "B LDA", "Receita adicionada", "Cross-Sell", 50, 40, -10, 20, 0, 4.5, 0],
      [null, null, null, null, null, null, null, null, null, null, "total", 750],
    ]);
    const c1 = `C01/${year}`;
    const before = (await valueOf(nifA))[0]!.v;
    // Pré-visualização: não grava nada.
    const pre = await importNosRun(db, toPublic(adm), "RUN.xlsx", run, false, c1);
    expect(pre.summary.run).toMatchObject({ lines: 2, linked: 1, created: 1, newCompanies: 1, notPaid: 1, commission: 750 });
    expect(pre.run[1]!.warnings.join()).toMatch(/não paga pela NOS/);
    expect(await valueOf(nifB)).toHaveLength(0);
    await expect(importNosRun(db, toPublic(ana), "RUN.xlsx", run, false, c1)).rejects.toThrow(/Só o Administrador/);

    const done = await importNosRun(db, toPublic(adm), "RUN.xlsx", run, true, c1);
    runIds.push(await idOf(done.number!));
    expect((await valueOf(nifA))[0]!.v).toBe(100);
    const b = (await valueOf(nifB))[0]!;
    expect(b).toMatchObject({ v: 20, state: "active", cycle: c1 });
    await expect(importNosRun(db, toPublic(adm), "RUN.xlsx", run, true, c1)).rejects.toThrow(/já foi gravado/);

    // CB provisório do ciclo seguinte: dois descontos da mesma venda; o segundo passa o que ela rendeu.
    const cb = await xlsx([
      ["cb provisorio"], [],
      CB_H,
      ["Ana", nifA, "A LDA", "Receita angariada", 1, `${year}/C01`, 100, 60, -40, "CB Parcial", 7.5, -300],
      ["Ana", nifA, "A LDA", "Receita angariada", 1, `${year}/C01`, 60, 0, -60, "CB Total", 7.5, -500],
      ["Ana", `5${tag}99`, "Z LDA", "Receita angariada", 1, `${year}/C01`, 10, 0, -10, "CB Total", 7.5, -75],
    ]);
    const cbDone = await importNosRun(db, toPublic(adm), "CB provisorio.xlsx", cb, true, `C02/${year}`);
    runIds.push(await idOf(cbDone.number!));
    expect(cbDone.summary.provisional).toBe(true);
    expect(cbDone.cb.map((c) => c.check.status)).toEqual(["ok", "over", "unverified"]);
    expect(cbDone.summary.cb).toMatchObject({ lines: 3, over: 1, overAmount: 50 });

    // A reclamar à NOS: só o que devolve a mais, com estado e Excel.
    const claims = (await listNosClaims(db)).filter((c) => c.nif === nifA);
    expect(claims).toHaveLength(1);
    expect(claims[0]!.status).toBe("open");
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await nosClaimsXlsx(db)) as unknown as ArrayBuffer);
    expect(wb.worksheets[0]!.getRow(1).getCell(3).value).toBe("NIF");
    await updateNosClaim(db, toPublic(adm), claims[0]!.id, "resolved", "NOS aceitou");
    expect((await listNosClaims(db)).find((c) => c.id === claims[0]!.id)).toMatchObject({ status: "resolved", note: "NOS aceitou" });

    // Um novo CB da mesma venda já conta com os 800 € gravados.
    const more = await xlsx([CB_H, ["Ana", nifA, "A LDA", "Receita angariada", 1, `${year}/C01`, 0, 0, 0, "CB Total", 7.5, -10]]);
    const again = await importNosRun(db, toPublic(adm), "CB.xlsx", more, false, `C03/${year}`);
    expect(again.cb[0]!.check).toMatchObject({ status: "over", returned: 810, earned: 750 });

    // Anular o RUN: a venda antiga e a empresa criada desaparecem; a venda do CRM volta ao valor anterior.
    await revertNosRun(db, toPublic(adm), runIds[0]!);
    expect(await valueOf(nifB)).toHaveLength(0);
    expect((await db.select().from(companies).where(inArray(companies.nif, [nifB]))).length).toBe(0);
    expect((await valueOf(nifA))[0]!.v).toBe(before);
  });
  it("28/12/2026: o RUN manda no tipo — muda o tipo da linha do CRM, avisa, e anular o RUN repõe", async () => {
    const [c] = await db.insert(companies).values({ nif: nifD, name: `RUN ${tag} D`, nameKey: `run ${tag} d`, accountType: "prospect" }).returning();
    const o = await createOpportunity(db, toPublic(ana), { companyId: c!.id });
    await winOpportunity(db, toPublic(ana), o.id, { soldTypes: { NN: 80 }, nosOp: `74${tag}`.slice(0, 7), l2b: { monthly: 80, contractMonths: 24 } });
    await registerSale(db, toPublic(ana), o.id, [{ kind: "NN", productId: "4p", option: "1 Gbps", quantity: 1, monthly: 80, contractMonths: 24 }]);
    const kindOf = async () => ((await db.execute(sql`select l.kind from sale_lines l join sales s on s.id = l.sale_id where s.company_id = ${c!.id}`)).rows as { kind: string }[]).map((x) => x.kind);
    const run = await xlsx([RUN_H, ["Ana", nifD, "D LDA", "Receita adicionada", "Cross-Sell", 0, 80, 80, 60, 80, 4.5, 0]]);
    const r = await importNosRun(db, toPublic(adm), "RUN.xlsx", run, true, `C05/${year}`);
    runIds.push(await idOf(r.number!));
    const line = r.run.find((x) => x.nif === nifD)!;
    expect(line.match).toBe("linked");
    expect(line.warnings.join(" ")).toMatch(/O tipo muda de NN \(CRM\) para XSell \(RUN\)/);
    expect(await kindOf()).toEqual(["XSell"]);
    await revertNosRun(db, toPublic(adm), runIds[runIds.length - 1]!);
    expect(await kindOf()).toEqual(["NN"]);
  });

  it("16 dez: venda dividida por moradas — o RUN liga à parte da morada desse ciclo e avisa para confirmar", async () => {
    const [c] = await db.insert(companies).values({ nif: nifC, name: `RUN ${tag} C`, nameKey: `run ${tag} c`, accountType: "prospect" }).returning();
    const o = await createOpportunity(db, toPublic(ana), { companyId: c!.id });
    await winOpportunity(db, toPublic(ana), o.id, { soldTypes: { NN: 100 }, nosOp: `74${tag}`.slice(0, 7), l2b: { monthly: 100, contractMonths: 24 } });
    await registerSale(db, toPublic(ana), o.id, [{ kind: "NN", productId: "4p", option: "1 Gbps", quantity: 1, monthly: 100, contractMonths: 24 }]);
    const c5 = `C05/${year}`, c6 = `C06/${year}`;
    await db.execute(sql`update sale_lines set value = 50, monthly = 50, state = 'active', cycle = ${c5}, nos_site = 1, nos_sites = 2 where sale_id in (select id from sales where company_id = ${c!.id})`);
    await db.execute(sql`insert into sale_lines (sale_id, kind, product_id, product_name, monthly, contract_months, value, state, cycle, nos_site, nos_sites)
      select sale_id, kind, product_id, product_name, monthly, contract_months, value, 'active', ${c6}, 2, 2 from sale_lines where sale_id in (select id from sales where company_id = ${c!.id})`);
    const run = await xlsx([RUN_H, ["Ana", nifC, "C LDA", "Receita angariada", "", 0, 50, 50, 50, 50, 7.5, 375]]);
    const pre = await importNosRun(db, toPublic(adm), "RUN.xlsx", run, false, c6);
    expect(pre.run[0]).toMatchObject({ match: "linked" });
    expect(pre.run[0]!.warnings.join()).toMatch(/dividida por 2 moradas \(esta é a 2\/2\)/);
  });
});
