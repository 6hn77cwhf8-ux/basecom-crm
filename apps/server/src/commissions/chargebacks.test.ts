/** Conta-corrente: desconto de chargeback ao comercial (regra de 10/12/2026). Dados inventados. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, nosRunImports, opportunities, saleLines, sales, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { importNosRun } from "../sales/run-import.js";
import { commissionsReport } from "./service.js";
import { nextPayCycle } from "./chargebacks.js";

const url = process.env.DATABASE_URL;
const RUN_H = ["NIF", "Nome Cliente", "Tipo Movimento", "Receita Liquida", "Receita Ponderada", "Valor do cliente", "MULTIPLO COMISSIONAMENTO 2º ESCALÃO", "VALOR DA COMISSÃO COM PENALIZAÇÕES DE PEX"];
const CB_H = ["Nome", "NIF", "Nome Cliente", "Tipo Movimento", "% Chargeback", "CicloPagamento", "Mensalidade Final_Ciclo Comissionamento", "Mensalidade Atual", "Redução de Receita", "Tipo CB", "Multiplos Finais", "Charge Back a atribuir"];
async function xlsx(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("RUN"); rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe.skipIf(!url)("Conta-corrente dos chargebacks", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const year = 2100 + (Number(tag) % 800);
  const c1 = `C01/${year}`;
  type U = typeof users.$inferSelect;
  let ana: U, adm: U;
  const nifs = [`6${tag}01`, `6${tag}02`];
  const runIds: string[] = [];

  beforeAll(async () => {
    const mk = (nm: string, role: "sales" | "admin") => db.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-cc${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    ana = await mk("ana", "sales"); adm = await mk("adm", "admin");
    // Ciclo C1: NN 100 € (600 pontos) + NN 441,67 € (2.650 pontos) = 3.250 pontos → 400 €.
    for (const [i, value] of [[0, "100"], [1, "441.67"]] as const) {
      const [c] = await db.insert(companies).values({ nif: nifs[i]!, name: `CC ${tag} ${i}`, nameKey: `cc ${tag} ${i}`, accountType: "client", ownerId: ana.id }).returning();
      const [o] = await db.insert(opportunities).values({ companyId: c!.id, ownerId: ana.id, stage: "won" }).returning();
      const [s] = await db.insert(sales).values({ opportunityId: o!.id, companyId: c!.id, ownerId: ana.id, walletKind: "NC", createdBy: adm.id }).returning();
      await db.insert(saleLines).values({ saleId: s!.id, kind: "NN", productId: "x", productName: "x", monthly: value, contractMonths: 24, value, state: "active", cycle: c1, activatedOn: `${year}-01-10` });
    }
  });
  afterAll(async () => {
    await db.delete(nosRunImports).where(inArray(nosRunImports.id, runIds));
    await db.delete(companies).where(inArray(companies.nif, nifs));
    await db.execute(sql`delete from audit_log where user_id in ${[ana.id, adm.id]}`);
    await db.delete(users).where(inArray(users.id, [ana.id, adm.id]));
    await pool.end();
  });
  const idOf = async (n: number) => (await db.select({ id: nosRunImports.id }).from(nosRunImports).where(sql`number = ${n}`))[0]!.id;

  it("CB Total desconta a parte do NIF; CB Parcial a parte da redução; nunca passa os pontos da linha", async () => {
    const run = await importNosRun(db, toPublic(adm), "RUN.xlsx", await xlsx([RUN_H, [nifs[0], "A", "Receita angariada", 100, 100, 100, 7.5, 750], [nifs[1], "B", "Receita angariada", 441.67, 441.67, 441.67, 7.5, 3312.53]]), true, c1);
    runIds.push(await idOf(run.number!));
    // CB Parcial: redução de 25 € = 150 pontos → 400 × 150 / 3.250 = 18,46 €.
    const cb1 = await importNosRun(db, toPublic(adm), "CB.xlsx", await xlsx([CB_H, ["Ana", nifs[0], "A", "Receita angariada", 1, `${year}/C01`, 100, 75, -25, "CB Parcial", 7.5, -187.5]]), true, `C03/${year}`);
    runIds.push(await idOf(cb1.number!));
    expect(cb1).toMatchObject({ discounts: 1, discountTotal: 18.46 });
    // CB Total depois: só os 450 pontos que faltam → 400 × 450 / 3.250 = 55,38 € (600 pontos = 73,85 € no total).
    const cb2 = await importNosRun(db, toPublic(adm), "CB2.xlsx", await xlsx([CB_H, ["Ana", nifs[0], "A", "Receita angariada", 1, `${year}/C01`, 75, 0, -75, "CB Total", 7.5, -562.5]]), true, `C04/${year}`);
    runIds.push(await idOf(cb2.number!));
    expect(cb2.discountTotal).toBe(55.38);
    // Entra na comissão seguinte a receber, à vista da comercial.
    const rep = await commissionsReport(db, toPublic(ana), nextPayCycle());
    const me = rep.people.find((p) => p.userId === ana.id) as { discount: number; carried: number; toPay: number; carryOut: number; total: number };
    expect(me.discount).toBeGreaterThanOrEqual(73.84);
    const net = Math.round((me.total - me.discount - me.carried) * 100) / 100;
    expect(me.toPay).toBe(Math.max(0, net));
    // 16/12/2026: sem comissão que chegue, fica a 0 € e o resto passa para o pagamento seguinte.
    expect(me.carryOut).toBe(Math.max(0, -net));
    if (me.carryOut > 0) {
      const { cycleFromIndex } = await import("@basecom/shared");
      const { cycleIndex } = await import("./service.js");
      const next = await commissionsReport(db, toPublic(ana), cycleFromIndex(cycleIndex(nextPayCycle()) + 1).label);
      const me2 = next.people.find((p) => p.userId === ana.id) as { carried: number };
      expect(me2.carried).toBe(me.carryOut);
    }
    // Mais de 12 meses depois: já não desconta ao comercial.
    const late = await importNosRun(db, toPublic(adm), "CB3.xlsx", await xlsx([CB_H, ["Ana", nifs[1], "B", "Receita angariada", 1, `${year}/C01`, 441.67, 0, -441.67, "CB Total", 7.5, -100]]), true, `C03/${year + 1}`);
    runIds.push(await idOf(late.number!));
    expect(late.discounts).toBe(0);
  });
});
