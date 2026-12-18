/** «Carregar Excel» do Carregador de leads (08/12/2026): mesmo ficheiro, só empresas novas, sem carteira, sem ver dados. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, importBatches, users } from "../db/schema.js";
import { buildApp } from "../app.js";
import { hashPassword } from "../auth/service.js";

const url = process.env.DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");
const HEAD = ["NIF da Empresa", "Nome da Empresa", "Tipo de Conta", "Valor L2B (€)", "Contacto 1", "Comercial Responsável", "Decisor"];
function nif(base8: string) {
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(base8[i]) * (9 - i);
  const r = sum % 11;
  return base8 + String(r < 2 ? 0 : 11 - r);
}

describe.skipIf(!url)("Carregador de leads · Carregar Excel", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const app = buildApp({ db, encryptionKey: KEY });
  const tag = String(Date.now()).slice(-6);
  const email = `leadsxl-${tag}@basecom.pt`;
  const seller = `Vendedora XL ${tag}`;
  const n = (k: number) => nif(`6${tag}${k}`);
  let sellerId = "";
  let createdQueue = false;

  beforeAll(async () => {
    const [loader] = await db.insert(users).values({ name: "PC das leads XL", email, role: "lead_loader", passwordHash: await hashPassword("Correta-123"), mustChangePassword: false }).returning();
    // A fila «Leads novos» fica em nome de um utilizador deste teste (outros testes apagam os seus Administradores).
    if (!(await db.execute(sql`select 1 from campaigns where filters->>'system' = 'leads'`)).rows.length) {
      const { leadsCampaign } = await import("../dialer/service.js");
      await leadsCampaign(db, loader!.id); createdQueue = true;
    }
    const [s] = await db.insert(users).values({ name: seller, email: `vxl-${tag}@basecom.pt`, role: "sales", passwordHash: "x" }).returning();
    sellerId = s!.id;
    // Já existe no CRM, com outro nome: não pode ser alterada.
    await db.insert(companies).values({ nif: n(1), nifValid: true, name: "Existente Original", nameKey: "existente original", accountType: "prospect" });
  });
  afterAll(async () => {
    const lid = sql`(select id from users where email = ${email})`;
    const bs = (await db.execute(sql`select id from import_batches where created_by = ${lid}`)).rows.map((r) => (r as { id: string }).id);
    await db.delete(companies).where(inArray(companies.nif, [n(1), n(2), n(3)]));
    if (createdQueue) await db.execute(sql`delete from campaigns where filters->>'system' = 'leads' and created_by = ${lid}`);
    if (bs.length) { await db.execute(sql`delete from audit_log where entity_id in ${bs}`); await db.delete(importBatches).where(inArray(importBatches.id, bs)); }
    for (const t of ["sessions", "audit_log", "company_notes", "settings"]) await db.execute(sql.raw(`delete from ${t} where ${t === "settings" ? "updated_by" : "user_id"} in (select id from users where email = '${email}')`));
    await db.execute(sql`delete from users where email in (${email}, ${`vxl-${tag}@basecom.pt`})`);
    await pool.end();
  });

  it("cria só as novas, sem carteira; a existente fica igual; só recebe contagens", async () => {
    const login = await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "Correta-123" } });
    const auth = { authorization: `Bearer ${login.json().token}` };
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("NN"); ws.addRow(HEAD);
    ws.addRow([n(1), "Nome Novo Que Não Entra", "Prospeto", 50, "912000001", "", "Sr. A"]);
    // Sem telefone no ficheiro: assim não entram no Ligar dos outros testes que correm ao mesmo tempo (ver abaixo).
    ws.addRow([n(2), "Lead Nova Um", "Prospeto", 80, "", "", "Sr. B"]);
    ws.addRow([n(3), "Lead Nova Dois", "Cliente", 90, "", seller, "Sra. C"]);
    ws.addRow(["", "Sem NIF", "Prospeto", 10, "912000004", "", ""]);
    const data = Buffer.from(await wb.xlsx.writeBuffer());
    const r = await app.inject({ method: "POST", url: "/imports/leads", headers: { ...auth, "content-type": "application/octet-stream", "x-file-name": "leads.xlsx" }, payload: data });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body).toMatchObject({ created: 2, existed: 1, notImported: 1, toCheck: 0 });
    expect(Object.keys(body).sort()).toEqual(["created", "existed", "inCampaigns", "notImported", "number", "toCheck"]);
    const rows = await db.select().from(companies).where(inArray(companies.nif, [n(1), n(2), n(3)]));
    const by = Object.fromEntries(rows.map((c) => [c.nif, c]));
    expect(by[n(1)]!.name).toBe("Existente Original");
    expect(by[n(2)]!.name).toBe("Lead Nova Um");
    expect(by[n(3)]!.ownerId).toBeNull();
    expect(sellerId).toBeTruthy();
    // 16/12/2026: entram logo no Ligar, na fila prioritária «Leads novos» (a existente não).
    // Verificado numa transação que se desfaz no fim: os testes do Ligar, que correm ao mesmo tempo, nunca as veem.
    const { enqueueLeads } = await import("../dialer/service.js");
    await db.transaction(async (tx) => {
      const t = tx as unknown as typeof db;
      await t.execute(sql`insert into company_contacts (company_id, kind, value) select id, 'phone', '91200000' || right(nif, 1) from companies where nif in (${n(2)}, ${n(3)})`);
      expect(await enqueueLeads(t)).toBeGreaterThanOrEqual(2);
      const q = await t.execute(sql`select c.nif, e.status from campaign_entries e join campaigns k on k.id = e.campaign_id join companies c on c.id = e.company_id
        where k.filters->>'system' = 'leads' and c.nif in (${n(1)}, ${n(2)}, ${n(3)})`);
      expect((q.rows as { nif: string; status: string }[]).map((x) => `${x.nif}:${x.status}`).sort()).toEqual([`${n(2)}:pending`, `${n(3)}:pending`]);
      // Cada empresa entra uma só vez: voltar a correr não duplica.
      expect(await enqueueLeads(t)).toBe(0);
      tx.rollback();
    }).catch((e) => { if (!/rollback/i.test(String(e?.message ?? e))) throw e; });
    // O resto da importação continua só para o Administrador.
    expect((await app.inject({ method: "GET", url: "/imports", headers: auth })).statusCode).toBe(403);
  });
});

describe.skipIf(!url)("Carregador de leads · empresa criada à mão (18/12/2026)", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  afterAll(async () => { await pool.end(); });
  it("entra logo na fila prioritária «Leads novos», como as do Excel; criada por um comercial, não", async () => {
    const { createCompany } = await import("../companies/create.js");
    const { enqueueLeads } = await import("../dialer/service.js");
    const { toPublic } = await import("../auth/service.js");
    // Tudo numa transação que se desfaz: os testes do Ligar, que correm ao mesmo tempo, nunca a veem.
    await db.transaction(async (tx) => {
      const t = tx as unknown as typeof db;
      const mk = (nm: string, role: "lead_loader" | "sales") => t.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-man${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => toPublic(r[0]!));
      const loader = await mk("loader", "lead_loader"); const ana = await mk("ana", "sales");
      const a = await createCompany(t, loader, { nif: nif(`7${tag}1`), name: `Lead Manual ${tag}`, kind: "NN", phones: ["912345678"] });
      const b = await createCompany(t, ana, { nif: nif(`7${tag}2`), name: `Comercial Manual ${tag}`, kind: "NN", phones: ["912345679"] });
      // Numa base sem Administrador (CI), a campanha automática fica em nome de quem carregou (só nesta transação).
      expect(await enqueueLeads(t, loader.id)).toBeGreaterThanOrEqual(1);
      const q = await t.execute(sql`select e.company_id from campaign_entries e join campaigns k on k.id = e.campaign_id
        where k.filters->>'system' = 'leads' and e.status = 'pending' and e.company_id in (${a.id}::uuid, ${b.id}::uuid)`);
      expect(q.rows.map((r) => r.company_id)).toEqual([a.id]);
      expect(await enqueueLeads(t)).toBe(0);
      tx.rollback();
    }).catch((e) => { if (!/rollback/i.test(String(e?.message ?? e))) throw e; });
  });
});
