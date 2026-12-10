import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { calls, campaignEntries, campaigns, companies, companyContacts, companyNotes, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createCampaign } from "../campaigns/service.js";
import { companyScriptView, endCall, nextEntry, saveResult, startCall } from "../dialer/service.js";
import { createCompany } from "./create.js";
import { createOpportunity, loseOpportunity, pipelineStats } from "../opportunities/service.js";
import { tasks } from "../db/schema.js";
import { opportunities } from "../db/schema.js";
import { callStats } from "../time/service.js";
import { editCompanyData, editL2B, liftDissatisfied, markFormerClient } from "./status.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("correções de 18/11: ex-cliente, L2B, Insatisfeito NOS, quarentena, religar", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const district = `ST ${tag}`;
  type U = typeof users.$inferSelect;
  let admin: U, ana: U;
  const coIds: string[] = [], campIds: string[] = [];
  let kCurrent = "", kFormer = "", kLow = "", kHigh = "";

  async function company(i: number, o: Partial<typeof companies.$inferInsert> = {}, phones = 1) {
    const [c] = await db.insert(companies).values({ nif: `7${tag}${String(i).padStart(2, "0")}`, name: `Est ${tag} ${i}`, nameKey: `est ${tag} ${i}`, accountType: "prospect", district, ...o }).returning();
    for (let p = 0; p < phones; p++) await db.insert(companyContacts).values({ companyId: c!.id, kind: "phone", value: `91${tag}${i}${p}`.slice(0, 9), isPrimary: p === 0 });
    coIds.push(c!.id);
    return c!.id;
  }
  /** NIF válido e único para cada corrida (dígito de controlo certo). */
  const validNif = (p: string) => { const d = p.split("").map(Number); const r = 11 - (d.reduce((a, x, i) => a + x * (9 - i), 0) % 11); return p + (r >= 10 ? 0 : r); };
  const entries = async (coId: string) => (await db.select().from(campaignEntries).where(and(eq(campaignEntries.companyId, coId), eq(campaignEntries.status, "pending")))).map((e) => e.campaignId);

  beforeAll(async () => {
    const mk = (n: string, role: "admin" | "sales") => db.insert(users).values({ name: `${n} ${tag}`, email: `${n}-st${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    admin = await mk("adm", "admin"); ana = await mk("ana", "sales");
  });
  afterAll(async () => {
    await db.delete(campaigns).where(inArray(campaigns.id, campIds));
    await db.execute(sql`delete from calls where user_id in ${[ana.id, admin.id]}`);
    await db.execute(sql`delete from time_entries where user_id in ${[ana.id, admin.id]}`);
    await db.delete(companies).where(inArray(companies.id, coIds));
    await db.execute(sql`delete from wallet_changes where created_by in ${[ana.id, admin.id]}`);
    await db.execute(sql`delete from audit_log where user_id in ${[admin.id, ana.id]}`);
    await db.delete(users).where(inArray(users.id, [admin.id, ana.id]));
    await pool.end();
  });

  it("ex-cliente: perde a carteira, sai da campanha de clientes e entra na de ex-clientes; a importação não volta atrás", async () => {
    const co = await company(1, { accountType: "client", portalStatus: "CLIENTE", ownerId: ana.id, walletKind: "FC", walletKindConfirmed: true });
    kCurrent = (await createCampaign(db, toPublic(admin), { name: `Atuais ${tag}`, mode: "current", script: "", filters: { districts: [district], accountType: "client" }, memberIds: [ana.id] })).id;
    kFormer = (await createCampaign(db, toPublic(admin), { name: `Ex ${tag}`, mode: "new", script: "", filters: { districts: [district], portalStatus: ["EX-CLIENTE"] }, memberIds: [ana.id] })).id;
    campIds.push(kCurrent, kFormer);
    expect(await entries(co)).toEqual([kCurrent]);
    await expect(markFormerClient(db, toPublic(ana), co, "")).rejects.toThrow(/porque/);
    const r = await markFormerClient(db, toPublic(ana), co, "Cancelou os serviços em outubro");
    expect(r).toMatchObject({ left: [kCurrent], joined: [kFormer] });
    const c = (await db.query.companies.findFirst({ where: eq(companies.id, co) }))!;
    expect(c).toMatchObject({ accountType: "prospect", portalStatus: "EX-CLIENTE", ownerId: null });
    expect(c.statusEditedAt).not.toBeNull();
    expect(await entries(co)).toEqual([kFormer]);
  });

  it("L2B corrigido na ficha: fica no histórico e a empresa troca logo de campanha", async () => {
    const co = await company(2, { accountType: "client", l2bMonthly: "200" });
    kLow = (await createCampaign(db, toPublic(admin), { name: `L2B baixo ${tag}`, mode: "current", script: "", filters: { districts: [district], l2bMax: 150 }, memberIds: [ana.id] })).id;
    kHigh = (await createCampaign(db, toPublic(admin), { name: `L2B alto ${tag}`, mode: "current", script: "", filters: { districts: [district], l2bMin: 150 }, memberIds: [ana.id] })).id;
    campIds.push(kLow, kHigh);
    expect(await entries(co)).toContain(kHigh);
    const r = await editL2B(db, toPublic(ana), co, { l2bMonthly: 130, loyaltyMonths: 8 });
    expect(r.left).toContain(kHigh); expect(r.joined).toContain(kLow);
    const notes = await db.select().from(companyNotes).where(eq(companyNotes.companyId, co));
    expect(notes.map((n) => n.text).join()).toMatch(/L2B: 200,00 € → 130,00 € · Meses de permanência: — → 8/);
  });

  it("Insatisfeito NOS: sai de todas as campanhas durante 12 meses; só o Administrador retira antes", async () => {
    const co = await company(3);
    const k = (await createCampaign(db, toPublic(admin), { name: `Ins ${tag}`, mode: "new", script: "", filters: { districts: [district], accountType: "prospect" }, memberIds: [ana.id] })).id;
    campIds.push(k);
    await db.update(campaignEntries).set({ nextAt: new Date(Date.now() + 86400_000) }).where(and(eq(campaignEntries.campaignId, k), sql`company_id <> ${co}::uuid`));
    const n = (await nextEntry(db, toPublic(ana), k))!;
    expect(n.company.id).toBe(co);
    expect(n.firstNoAnswer).toBe(true);
    const c = await startCall(db, toPublic(ana), { companyId: co, contactId: n.phone?.id, entryId: n.entry.id, source: "new" });
    await endCall(db, toPublic(ana), c.id);
    await saveResult(db, toPublic(ana), c.id, { outcomeId: "not_interested", reasonId: "dissatisfied" });
    const row = (await db.query.companies.findFirst({ where: eq(companies.id, co) }))!;
    const months = (new Date(row.dissatisfiedUntil!).getTime() - Date.now()) / (30.4 * 86400_000);
    expect(Math.round(months)).toBe(12);
    expect(await entries(co)).toEqual([]);
    await expect(liftDissatisfied(db, toPublic(ana), co)).rejects.toThrow(/Administrador/);
    await liftDissatisfied(db, toPublic(admin), co);
    expect((await db.query.companies.findFirst({ where: eq(companies.id, co) }))!.dissatisfiedUntil).toBeNull();
  });

  it("religar a mesma empresa antes de guardar: conta como uma chamada e o tempo de registo continua (não recomeça)", async () => {
    const co = await company(4);
    const before = await callStats(db, ana.id);
    const c1 = await startCall(db, toPublic(ana), { companyId: co, source: "ficha" });
    await db.update(calls).set({ startedAt: new Date(Date.now() - 2000), endedAt: new Date(Date.now() - 20_000 + 18_000) }).where(eq(calls.id, c1.id));
    await db.update(calls).set({ endedAt: new Date(Date.now() - 12_000) }).where(eq(calls.id, c1.id));
    const c2 = await startCall(db, toPublic(ana), { companyId: co, source: "ficha" });
    expect(c2.priorResultSeconds).toBeGreaterThanOrEqual(11);
    await db.update(calls).set({ startedAt: new Date(Date.now() - 30_000), endedAt: new Date(Date.now() - 1000) }).where(eq(calls.id, c2.id));
    const r = await saveResult(db, toPublic(ana), c2.id, { outcomeId: "no_answer" });
    expect(r.resultSeconds).toBeGreaterThanOrEqual(12);
    const after = await callStats(db, ana.id);
    expect(after.calls - before.calls).toBe(1);
    expect(after.short - before.short).toBe(1); // a primeira (religada) fica em «chamadas curtas»
  });

  it("recusa dada fora da campanha (ficha/recebida) fecha a empresa em todas as campanhas; fim de fidelização tem de ser futuro", async () => {
    const co = await company(5);
    const k = (await createCampaign(db, toPublic(admin), { name: `Fora ${tag}`, mode: "new", script: "", filters: { districts: [district], accountType: "prospect" }, memberIds: [ana.id] })).id;
    campIds.push(k);
    expect(await entries(co)).toContain(k);
    const c = await startCall(db, toPublic(ana), { companyId: co, source: "ficha" });
    await endCall(db, toPublic(ana), c.id);
    await expect(saveResult(db, toPublic(ana), c.id, { outcomeId: "not_interested", reasonId: "loyal_other", competitor: { operator: "MEO" }, date: new Date().toISOString().slice(0, 10) })).rejects.toThrow(/futura/);
    await saveResult(db, toPublic(ana), c.id, { outcomeId: "not_interested", reasonId: "price" });
    expect(await entries(co)).toEqual([]);
  });

  it("26 nov: recusa numa campanha anula as outras campanhas, callbacks e oportunidade; a fila salta empresas em prazo; Perdida anula o que está em espera", async () => {
    const co = await company(21);
    const kA = (await createCampaign(db, toPublic(admin), { name: `A ${tag}`, mode: "new", script: "", filters: { districts: [district], accountType: "prospect" }, memberIds: [ana.id] })).id;
    const kB = (await createCampaign(db, toPublic(admin), { name: `B ${tag}`, mode: "new", script: "", filters: { districts: [district], accountType: "prospect" }, memberIds: [ana.id] })).id;
    campIds.push(kA, kB);
    expect(await entries(co)).toEqual(expect.arrayContaining([kA, kB]));
    const opp = await createOpportunity(db, toPublic(ana), { companyId: co });
    await db.insert(tasks).values({ companyId: co, type: "Follow-up WhatsApp", assignedTo: ana.id, dueAt: new Date(Date.now() + 86_400_000), description: "x", origin: "call", opportunityId: opp.id, createdBy: ana.id });
    const eA = (await db.select().from(campaignEntries).where(and(eq(campaignEntries.companyId, co), eq(campaignEntries.campaignId, kA))))[0]!;
    const c = await startCall(db, toPublic(ana), { companyId: co, entryId: eA.id, source: "new" });
    await endCall(db, toPublic(ana), c.id);
    await saveResult(db, toPublic(ana), c.id, { outcomeId: "not_interested", reasonId: "loyal_other", competitor: { operator: "Vodafone" }, date: "2028-10-02" });
    expect(await entries(co)).toEqual([]);
    expect((await db.query.opportunities.findFirst({ where: eq(opportunities.id, opp.id) }))).toMatchObject({ stage: "lost", lostReasonId: "loyal_other", closedVia: "call" });
    const open = await db.select().from(tasks).where(and(eq(tasks.companyId, co), eq(tasks.status, "open")));
    expect(open.map((t) => t.type)).not.toContain("Follow-up WhatsApp"); // a da oportunidade foi anulada
    expect(open).toEqual([]); // 10 dez: a recusa já não cria tarefa — volta pela fila «Recontactos»
    expect((await db.query.companies.findFirst({ where: eq(companies.id, co) }))!.recontactAt).toBe("2028-06-02");
    // Mesmo que alguém volte a pôr a empresa numa fila, o Ligar não a dá enquanto o prazo da recusa durar.
    await db.update(campaignEntries).set({ status: "pending", lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.companyId, co), eq(campaignEntries.campaignId, kB)));
    for (let i = 0; i < 20; i++) { const n = await nextEntry(db, toPublic(ana), kB); if (!n) break; expect(n.company.id).not.toBe(co); await db.update(campaignEntries).set({ status: "done" }).where(eq(campaignEntries.id, n.entry.id)); }

    // Perdida no Pipeline com callback em espera noutra campanha: tudo anulado.
    const co2 = await company(22);
    const opp2 = await createOpportunity(db, toPublic(ana), { companyId: co2 });
    await db.insert(campaignEntries).values({ campaignId: kB, companyId: co2, assignedTo: ana.id, lastOutcome: "call_later", nextAt: new Date(Date.now() + 3600_000) });
    expect((await entries(co2)).length).toBeGreaterThan(0);
    await loseOpportunity(db, toPublic(ana), opp2.id, "approach");
    expect(await entries(co2)).toEqual([]);
  });

  it("30 nov: Perdida depois de proposta pede L2B só a clientes NOS; NN (cliente novo) não tem L2B", async () => {
    // Empresa que ainda não é cliente NOS: não pede L2B.
    const p = await company(31);
    const o1 = await createOpportunity(db, toPublic(ana), { companyId: p, stage: "proposal" });
    await expect(loseOpportunity(db, toPublic(ana), o1.id, "approach")).resolves.not.toThrow();
    // Cliente NOS com proposta FID: continua a pedir a mensalidade (L2B).
    const c = await company(32, { accountType: "client" });
    const o2 = await createOpportunity(db, toPublic(ana), { companyId: c, stage: "proposal" });
    await db.update(opportunities).set({ saleTypes: { FID: 30 } }).where(eq(opportunities.id, o2.id));
    await expect(loseOpportunity(db, toPublic(ana), o2.id, "approach")).rejects.toThrow(/L2B/);
    // Proposta NN: não pede L2B; também em «Cliente desistiu» (Em cliente).
    await db.update(opportunities).set({ saleTypes: { NN: 40 } }).where(eq(opportunities.id, o2.id));
    await expect(loseOpportunity(db, toPublic(ana), o2.id, "approach", undefined, undefined, "client")).resolves.not.toThrow();
  });

  it("script grande de uma recebida: usa a campanha onde a empresa está; sem campanha, o script por omissão", async () => {
    const co = await company(6);
    const k = (await createCampaign(db, toPublic(admin), { name: `Rec ${tag}`, mode: "new", script: "Olá da campanha {empresa}", filters: { districts: [district], accountType: "prospect" }, memberIds: [ana.id] })).id;
    campIds.push(k);
    const v = await companyScriptView(db, toPublic(ana), co);
    expect(v.campaign.id).toBe(k);
    expect(v.entry.id).not.toBe("");
    const lone = (await createCompany(db, toPublic(ana), { nif: validNif(`5${tag}1`), name: `Sem campanha ${tag}`, kind: "NN", phones: ["912345678"] })).id;
    coIds.push(lone);
    const v2 = await companyScriptView(db, toPublic(ana), lone);
    expect(v2.entry.id).toBe("");
    expect(v2.scripts.opening.length).toBeGreaterThan(10);
  });

  it("criar empresa: NIF válido e sem duplicados; NC fica sem carteira e com NC confirmado", async () => {
    await expect(createCompany(db, toPublic(ana), { nif: "123456788", name: "X", kind: "NN" })).rejects.toThrow(/NIF/);
    const r = await createCompany(db, toPublic(ana), { nif: validNif(`5${tag}2`), name: `Nova ${tag}`, kind: "FC", phones: ["931 000 111"], email: "a@b.pt", decisor: "Sr. Rui Exemplo", l2bMonthly: 80 });
    coIds.push(r.id);
    const c = (await db.query.companies.findFirst({ where: eq(companies.id, r.id) }))!;
    expect(c).toMatchObject({ accountType: "client", walletKind: "FC", walletKindConfirmed: true, ownerId: null });
    expect((await createCompany(db, toPublic(ana), { nif: validNif(`5${tag}2`), name: "Outra", kind: "NN" }))).toEqual({ id: r.id, existed: true });
  });

  it("criar empresa com os campos da importação (dimensão, RGU, tags, 2.º decisor…)", async () => {
    const r = await createCompany(db, toPublic(ana), {
      nif: validNif(`5${tag}3`), name: `Completa ${tag}`, kind: "NC", phones: ["931 000 112", "212 000 113", "961 000 114"],
      decisor: "Ana Exemplo", title: "Dra.", decisor2: "Rui Ensaio", title2: "Eng.", email2: "rui@exemplo.pt",
      size: "Pequena", employeesBand: "10-49", economicGroup: "Grupo Exemplo", annualRevenue: 250000, locationsPotential: "2",
      foundedOn: "2015-03-02", product: "4P Pro", technology: "Fibra", portalStatus: "CLIENTE", nosExitMonth: "2025-06", nboCampaign: "Campanha X — Oferta Y",
      tags: ["Empresa nova", " Empresa nova "], rgu: { VM: 3, TV: 1, DM: 0 },
    });
    coIds.push(r.id);
    const c = (await db.query.companies.findFirst({ where: eq(companies.id, r.id) }))!;
    expect(c).toMatchObject({ size: "Pequena", employeesBand: "10-49", economicGroup: "Grupo Exemplo", annualRevenue: "250000.00", foundedOn: "2015-03-02", technology: "Fibra", nosExitMonth: "2025-06", tags: ["Empresa nova"], rgu: { VM: 3, TV: 1 } });
    const cs = await db.select().from(companyContacts).where(eq(companyContacts.companyId, r.id));
    expect(cs.filter((x) => x.kind === "phone")).toHaveLength(3);
    expect(cs.find((x) => x.value === "rui@exemplo.pt")).toMatchObject({ personName: "Rui Ensaio", salutation: "Eng." });
    expect(cs.find((x) => x.isPrimary && x.kind === "phone")).toMatchObject({ personName: "Ana Exemplo", salutation: "Dra." });
  });

  it("Pipeline: comercial em pontos, Administrador em € pela Receita NOS", async () => {
    const co = await company(7, { walletKind: "NC" });
    await db.insert(opportunities).values({ companyId: co, ownerId: ana.id, stage: "proposal", saleTypes: { NN: 100 }, proposedValue: "100" });
    const s1 = await pipelineStats(db, toPublic(ana));
    expect(s1.metric).toBe("points");
    expect(s1.byUser.find((u) => u.id === ana.id)).toMatchObject({ open: 1, openValue: 600 });
    const s2 = await pipelineStats(db, toPublic(admin));
    expect(s2.metric).toBe("eur");
    expect(s2.byUser.find((u) => u.id === ana.id)).toMatchObject({ open: 1, openValue: 750 });
  });

  it("10 dez: editar os dados na ficha — prospeto passa a cliente NC; comercial só nas da sua carteira", async () => {
    const id = await company(90);
    await expect(editCompanyData(db, toPublic(ana), id, { sector: "Restauração" })).rejects.toThrow(/sua carteira/);
    await expect(editCompanyData(db, toPublic(admin), id, { accountType: "client" })).rejects.toThrow(/NC ou FC/);
    await editCompanyData(db, toPublic(admin), id, { accountType: "client", walletKind: "NC", sector: " Restauração ", loyaltyEnd: "2029-09-03" });
    const co = (await db.select().from(companies).where(eq(companies.id, id)))[0]!;
    expect(co).toMatchObject({ accountType: "client", walletKind: "NC", walletKindConfirmed: true, portalStatus: "CLIENTE", sector: "Restauração", loyaltyEnd: "2029-09-03" });
    expect(co.dataEditedAt).not.toBeNull();
    const notes = await db.select().from(companyNotes).where(eq(companyNotes.companyId, id));
    expect(notes.map((n) => n.text).join(" ")).toMatch(/Prospeto → Cliente NOS NC.*Setor: — → Restauração/);
    // Na carteira da Ana, ela também edita.
    await db.update(companies).set({ ownerId: ana.id }).where(eq(companies.id, id));
    await editCompanyData(db, toPublic(ana), id, { operator: "NOS" });
    expect((await db.select().from(companies).where(eq(companies.id, id)))[0]!.operator).toBe("NOS");
  });
});
