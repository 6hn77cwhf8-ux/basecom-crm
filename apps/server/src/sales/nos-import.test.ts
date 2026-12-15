/** Importação do ficheiro de processos da NOS (07/12/2026). Dados inventados. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createOpportunity, winOpportunity } from "../opportunities/service.js";
import { registerSale } from "./service.js";
import { importNosProcesses } from "./nos-import.js";

const url = process.env.DATABASE_URL;
const H = ["NIF Cliente", "Nome Cliente", "Comercial", "Estado Processo", "Tipo Movimento", "Nº Processo", "Tarifário", "Subestado", "Concluído em", "Observações"];

async function xlsx(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(H);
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
    await db.delete(users).where(inArray(users.id, [ana.id, adm.id]));
    await pool.end();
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
    const notes = (await db.execute(sql`select n.text from company_notes n join companies c on c.id = n.company_id where c.nif = ${a} and n.text like 'Comentário da NOS%'`)).rows as { text: string }[];
    expect(notes.map((x) => x.text)).toContain(`Comentário da NOS · processo ${P("1")} (Concluído): cliente pediu 2.ª via da fatura`);
    expect((await importNosProcesses(db, toPublic(adm), file3, false)).summary.changes).toBe(0);
  });

  it("outro ficheiro: recusa e diz as colunas que faltam", async () => {
    const wb = new ExcelJS.Workbook(); wb.addWorksheet("x").addRow(["NIF", "Nome"]);
    await expect(importNosProcesses(db, toPublic(adm), Buffer.from(await wb.xlsx.writeBuffer()), false)).rejects.toThrow(/Nº Processo/);
  });
});
