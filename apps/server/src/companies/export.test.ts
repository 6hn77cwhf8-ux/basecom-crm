/** Exportação da base de empresas (28/12/2026). Dados inventados. */
import { afterAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, companyContacts, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { companiesXlsx } from "./export.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Exportar empresas", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const d = `Distrito X${tag}`;
  const ids: string[] = [];
  const uids: string[] = [];
  afterAll(async () => {
    await db.delete(companies).where(inArray(companies.id, ids));
    await db.execute(sql`delete from audit_log where user_id in ${uids}`);
    await db.delete(users).where(inArray(users.id, uids));
    await pool.end();
  });

  it("só o Administrador; com os filtros; uma linha por empresa com os contactos; fica na auditoria", async () => {
    const mk = (nm: string, role: "sales" | "admin") => db.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-exp${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    const ana = await mk("ana", "sales"), adm = await mk("adm", "admin");
    uids.push(ana.id, adm.id);
    const [a] = await db.insert(companies).values({ nif: `7${tag}10`, name: `Export ${tag} A`, nameKey: `export ${tag} a`, accountType: "client", district: d, ownerId: ana.id, l2bMonthly: "120.5", rgu: { VM: 2, IF: 1 } }).returning();
    const [b] = await db.insert(companies).values({ nif: `7${tag}20`, name: `Export ${tag} B`, nameKey: `export ${tag} b`, accountType: "prospect", district: d, municipality: "Ovar" }).returning();
    ids.push(a!.id, b!.id);
    await db.insert(companyContacts).values([
      { companyId: a!.id, kind: "phone", value: "912345678", personName: "Maria Teste" },
      { companyId: a!.id, kind: "email", value: "geral@exemplo.pt" },
      { companyId: a!.id, kind: "phone", value: "212345678", status: "invalid" },
    ]);
    await expect(companiesXlsx(db, toPublic(ana), { district: [d] })).rejects.toThrow(/Só o Administrador/);
    const read = async (buf: Buffer) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as never); return wb.getWorksheet("Empresas")!; };
    const ws = await read(await companiesXlsx(db, toPublic(adm), { district: [d] }));
    expect(ws.rowCount).toBe(3);
    const head = (ws.getRow(1).values as string[]).slice(1);
    const row = Object.fromEntries(head.map((h, i) => [h, ws.getRow(2).getCell(i + 1).value]));
    expect(row).toMatchObject({ NIF: `7${tag}10`, Tipo: "Cliente", Carteira: `ana ${tag}`, "Valor L2B (€/mês)": 120.5, "Serviços (RGU)": "IF 1 · VM 2", Emails: "geral@exemplo.pt" });
    expect(row.Telefones).toBe("912345678 · Maria Teste; 212345678 (incorreto)");
    expect((await read(await companiesXlsx(db, toPublic(adm), { district: [d], municipality: ["Ovar"] }))).rowCount).toBe(2);
    const [log] = (await db.execute(sql`select details from audit_log where user_id = ${adm.id} and action = 'exportacao_empresas' order by at desc limit 1`)).rows as { details: string }[];
    expect(log!.details).toMatch(/^1 empresas · filtros: district=/);
  });
});
