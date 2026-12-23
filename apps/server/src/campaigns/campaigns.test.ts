import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { calls, campaignEntries, campaigns, companies, companyContacts, opportunities, saleLines, sales, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createCompany } from "../companies/create.js";
import { campaignGone, createCampaign, createMyCampaign, listCampaigns, previewCampaign, previewMyCampaign, refillActiveCampaigns, refreshCampaign, repeatMyCampaign, updateCampaign, updateMyCampaign } from "./service.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("campanhas: que empresas entram", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const district = `Distrito ${tag}`;
  type U = typeof users.$inferSelect;
  let admin: U, ana: U, bia: U;
  const co: Record<string, string> = {};
  const created: string[] = [];

  async function company(key: string, extra: Partial<typeof companies.$inferInsert> = {}, phone: "valid" | "incorrect" | null = "valid") {
    const [c] = await db.insert(companies).values({ nif: `7${tag}${String(Object.keys(co).length).padStart(2, "0")}`, name: `${key} ${tag}`, nameKey: `${key} ${tag}`, accountType: "prospect", district, ...extra }).returning();
    if (phone) await db.insert(companyContacts).values({ companyId: c!.id, kind: "phone", value: `91${tag}${Object.keys(co).length}`, status: phone });
    co[key] = c!.id;
  }

  beforeAll(async () => {
    const mk = (n: string, role: "admin" | "sales") => db.insert(users).values({ name: `${n} ${tag}`, email: `${n}-c${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    admin = await mk("adm", "admin"); ana = await mk("ana", "sales"); bia = await mk("bia", "sales");
    await company("livre");
    await company("cliente", { accountType: "client" });
    await company("da_ana", { ownerId: ana.id });
    await company("da_bia", { ownerId: bia.id });
    await company("nao_contactar", { doNotContact: true });
    await company("encerrada", { inactive: true });
    await company("em_prazo", { campaignEligibleFrom: "2099-01-01" });
    await company("sem_telefone", {}, null);
    await company("telefone_incorreto", {}, "incorrect");
  });
  afterAll(async () => {
    await db.delete(campaigns).where(inArray(campaigns.id, created));
    await db.delete(calls).where(inArray(calls.companyId, Object.values(co)));
    await db.delete(companies).where(inArray(companies.id, Object.values(co)));
    await db.execute(sql`delete from audit_log where user_id in (${admin.id}, ${ana.id}, ${bia.id})`);
    await db.delete(users).where(inArray(users.id, [admin.id, ana.id, bia.id]));
    await pool.end();
  });

  it("aplica as regras de exclusão e de carteira", async () => {
    const p = await previewCampaign(db, { districts: [district] }, [ana.id]);
    expect(p).toMatchObject({ total: 3, clients: 1, in_wallet: 1 }); // livre, cliente, da_ana
    // Porque ficam de fora: bloqueadas (não contactar, encerrada), em prazo, sem telefone válido (2), outra carteira.
    expect(p).toMatchObject({ matching: 9, blocked: 2, cooldown: 1, no_phone: 2, other_wallet: 1, other_campaign: 0 });

    const { id, added } = await createCampaign(db, toPublic(admin), { name: `Teste ${tag}`, mode: "new", script: "Olá, o meu nome é {comercial}.", filters: { districts: [district] }, memberIds: [ana.id] });
    created.push(id);
    expect(added).toBe(3);
    const entries = await db.select().from(campaignEntries).where(eq(campaignEntries.campaignId, id));
    const byCo = Object.fromEntries(entries.map((e) => [e.companyId, e.assignedTo]));
    expect(byCo[co.livre!]).toBeNull(); // conjunto comum
    expect(byCo[co.da_ana!]).toBe(ana.id); // a carteira da Ana só vai para a Ana
    expect(co.da_bia! in byCo).toBe(false); // outra carteira nunca entra

    // Uma empresa não fica em duas campanhas ativas.
    // Partilha (13 nov): sem nenhuma chamada atendida, a empresa pode estar também noutra campanha.
    expect(await previewCampaign(db, { districts: [district] }, [ana.id])).toMatchObject({ total: 3, other_campaign: 0 });
    // Depois de uma chamada atendida, fica só na campanha onde está.
    await db.insert(calls).values({ companyId: co.livre!, userId: ana.id, source: "new", savedAt: new Date(), effect: "call_later", outcomeId: "call_later" });
    expect(await previewCampaign(db, { districts: [district] }, [ana.id])).toMatchObject({ total: 2, other_campaign: 1 });
    // Trazer de outras campanhas: inclui as atendidas que ninguém tem reservadas.
    expect((await previewCampaign(db, { districts: [district], takeFromOtherCampaigns: true }, [ana.id])).total).toBe(3);
    // O cliente ainda não foi atendido: pode entrar também numa campanha da Bia.
    const only = await previewCampaign(db, { districts: [district], accountType: "client" }, [bia.id]);
    expect(only.total).toBe(1);
  });

  it("atualizar a lista acrescenta as novas; terminar liberta as pendentes", async () => {
    const id = created[0]!;
    await company("nova");
    expect((await refreshCampaign(db, toPublic(admin), id)).added).toBe(1);
    expect((await refreshCampaign(db, toPublic(admin), id)).added).toBe(0);

    const seenByAna = (await listCampaigns(db, toPublic(ana))).map((c) => (c as { id: string }).id);
    const seenByBia = (await listCampaigns(db, toPublic(bia))).map((c) => (c as { id: string }).id);
    expect(seenByAna).toContain(id);
    expect(seenByBia).not.toContain(id);

    await updateCampaign(db, toPublic(admin), id, { status: "ended" });
    expect((await previewCampaign(db, { districts: [district] }, [ana.id])).total).toBe(4);
  });

  it("tags: entra quem tiver qualquer uma das escolhidas; abaixo do mínimo também se escolhe", async () => {
    await company("com-mj", { tags: ["MJ", "Zona-Porto"] });
    await company("com-porto", { tags: ["Zona-Porto"] });
    await company("sem-tags", {});
    const base = { districts: [district] };
    const all = (await previewCampaign(db, base, [ana.id])).total;
    expect((await previewCampaign(db, { ...base, tags: ["MJ"] }, [ana.id])).total).toBe(1);
    expect((await previewCampaign(db, { ...base, tags: ["MJ", "Zona-Porto"] }, [ana.id])).total).toBe(2);
    expect(all).toBeGreaterThanOrEqual(3);
    // 24 nov: abaixo do mínimo de empresas a tag também se escolhe (o ecrã só avisa).
    created.push((await createCampaign(db, toPublic(admin), { name: `Tags ${tag}`, mode: "new", script: "", filters: { ...base, tags: ["MJ"] }, memberIds: [ana.id] })).id);
    await expect(createCampaign(db, toPublic(admin), { name: `Tags ${tag}`, mode: "new", script: "", filters: { ...base, tags: ["Inventada"] }, memberIds: [ana.id] })).rejects.toThrow(/fora da lista/);
  });

  it("24-25 nov: Tags, meses que faltam, fim de fidelização e NBO juntam (OU); o resto restringe (E); L2B escolhe", async () => {
    const d2 = `${district}J`;
    const mk = async (k: string, o: Partial<typeof companies.$inferInsert>) => { await company(k, { district: d2, ...o }); };
    await mk("tag-a", { tags: ["Fim-Fid-Conc-6-12m"] });
    await mk("meses-5", { loyaltyMonths: 5 });
    await mk("fim-data", { loyaltyEnd: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) });
    await mk("nada", {});
    await mk("tag-porto-fora", { tags: ["Fim-Fid-Conc-6-12m"], district: `${district}X` });
    const base = { districts: [d2] };
    // Tag OU até 9 meses: as duas (e não as que cumprem as duas ao mesmo tempo); o distrito continua a restringir.
    expect((await previewCampaign(db, { ...base, tags: ["Fim-Fid-Conc-6-12m"], loyaltyMonths: ["le9"] }, [ana.id])).total).toBe(3);
    // «Faltam de 0 a 8 meses» usa a data de fim (desconta sozinha) e, sem data, os meses da base.
    expect((await previewCampaign(db, { ...base, monthsLeftMin: 0, monthsLeftMax: 8 }, [ana.id])).total).toBe(2);
    // L2B: a restringir, só as que têm L2B; a juntar, soma.
    await mk("l2b-alto", { l2bMonthly: "300" });
    expect((await previewCampaign(db, { ...base, tags: ["Fim-Fid-Conc-6-12m"], l2bMin: 200 }, [ana.id])).total).toBe(0);
    expect((await previewCampaign(db, { ...base, tags: ["Fim-Fid-Conc-6-12m"], l2bMin: 200, l2bMode: "join" }, [ana.id])).total).toBe(2);
  });

  it("valor L2B e meses para o fim da permanência; trazer de outra campanha move as empresas", async () => {
    await company("barata", { l2bMonthly: "30", loyaltyMonths: 5 });
    await company("media", { l2bMonthly: "150", loyaltyMonths: 18 });
    await company("cara", { l2bMonthly: "700", loyaltyMonths: 30 });
    const base = { districts: [district] };
    expect((await previewCampaign(db, { ...base, l2bRanges: [[0, 50], [500, null]] }, [ana.id])).total).toBe(2);
    expect((await previewCampaign(db, { ...base, l2bMin: 100, l2bMax: 200 }, [ana.id])).total).toBe(1);
    expect((await previewCampaign(db, { ...base, loyaltyMonths: ["le9"] }, [ana.id])).total).toBe(1);
    expect((await previewCampaign(db, { ...base, loyaltyMonths: ["le21"] }, [ana.id])).total).toBe(2);
    expect((await previewCampaign(db, { ...base, loyaltyMonths: ["gt21"] }, [ana.id])).total).toBe(1);

    const a = await createCampaign(db, toPublic(admin), { name: `A ${tag}`, mode: "new", script: "", filters: { ...base, l2bMin: 0 }, memberIds: [ana.id] });
    created.push(a.id);
    const b = await createCampaign(db, toPublic(admin), { name: `B ${tag}`, mode: "new", script: "", filters: { ...base, l2bMin: 100, takeFromOtherCampaigns: true }, memberIds: [ana.id] });
    created.push(b.id);
    expect(b.added).toBe(2); // media e cara passaram de A para B
    const inA = await db.select().from(campaignEntries).where(eq(campaignEntries.campaignId, a.id));
    expect(inA.filter((e) => e.status === "pending").length).toBe(1);
  });

  it("empresa ganha não volta às campanhas; volta se a venda cair toda (10/12/2026)", async () => {
    const d = `${district} V`;
    const [c] = await db.insert(companies).values({ nif: `7${tag}90`, name: `ganha ${tag}`, nameKey: `ganha ${tag}`, accountType: "prospect", district: d }).returning();
    co.ganha = c!.id;
    await db.insert(companyContacts).values({ companyId: c!.id, kind: "phone", value: `92${tag}9`, status: "valid" });
    expect((await previewCampaign(db, { districts: [d] }, [ana.id])).total).toBe(1);
    const [o] = await db.insert(opportunities).values({ companyId: c!.id, ownerId: ana.id, stage: "won" }).returning();
    expect(await previewCampaign(db, { districts: [d] }, [ana.id])).toMatchObject({ total: 0, sold: 1 });
    const [s] = await db.insert(sales).values({ opportunityId: o!.id, companyId: c!.id, ownerId: ana.id, walletKind: "NC", createdBy: admin.id }).returning();
    const [l] = await db.insert(saleLines).values({ saleId: s!.id, kind: "NN", productId: "x", productName: "x", monthly: "10", contractMonths: 24, value: "10", state: "activating" }).returning();
    expect((await previewCampaign(db, { districts: [d] }, [ana.id])).total).toBe(0);
    await db.update(saleLines).set({ state: "not_activated" }).where(eq(saleLines.id, l!.id));
    expect((await previewCampaign(db, { districts: [d] }, [ana.id])).total).toBe(1);
  });

  it("empresa criada à mão entra logo nas campanhas ativas onde encaixa (10/12/2026)", async () => {
    const d = `${district} N`;
    const { id } = await createCampaign(db, toPublic(admin), { name: `Novas ${tag}`, mode: "new", script: "Olá", filters: { districts: [d] }, memberIds: [ana.id] });
    created.push(id);
    const nif = (() => { const b = `5${tag}7`.padEnd(8, "0").slice(0, 8); const s = [...b].reduce((a, x, i) => a + Number(x) * (9 - i), 0); const r = 11 - (s % 11); return b + (r >= 10 ? 0 : r); })();
    const r = await createCompany(db, toPublic(admin), { nif, name: `Lead ${tag}`, kind: "NN", phones: ["912345678"], district: d });
    co.lead = r.id;
    expect(r).toMatchObject({ existed: false, inCampaigns: 1 });
    const e = await db.select().from(campaignEntries).where(eq(campaignEntries.campaignId, id));
    expect(e.map((x) => x.companyId)).toEqual([r.id]);
  });

  it("empresas que ficaram de fora entram sozinhas no acerto automático, sem repor as que saíram (09/12/2026)", async () => {
    const d = `${district} R`;
    const { id } = await createCampaign(db, toPublic(admin), { name: `Retro ${tag}`, mode: "new", script: "Olá", filters: { districts: [d] }, memberIds: [ana.id] });
    created.push(id);
    await company("antiga", { district: d }); // carregada sem passar pelas campanhas
    expect(await refillActiveCampaigns(db)).toBeGreaterThanOrEqual(1);
    const e = await db.select().from(campaignEntries).where(eq(campaignEntries.campaignId, id));
    expect(e.map((x) => x.companyId)).toEqual([co.antiga]);
    await db.update(campaignEntries).set({ status: "removed" }).where(eq(campaignEntries.id, e[0]!.id));
    await refillActiveCampaigns(db);
    const again = await db.select().from(campaignEntries).where(eq(campaignEntries.campaignId, id));
    expect(again.map((x) => x.status)).toEqual(["removed"]);
  });

  it("campanha de marcações do comercial: filtros do ecrã Empresas, carteira, partilha e «Repetir» (10/12/2026)", async () => {
    const d = `${district} M`;
    await company("m_livre", { district: d, municipality: "Braga" });
    await company("m_ana", { district: d, municipality: "Braga", ownerId: ana.id });
    await company("m_bia", { district: d, municipality: "Braga", ownerId: bia.id });
    await company("m_fora", { district: d, municipality: "Guimarães" });
    const list = { district: [d], municipality: ["Braga"] };
    // Carteira dela + sem carteira; nunca a da colega.
    expect(await previewMyCampaign(db, toPublic(ana), list)).toMatchObject({ matching: 3, total: 2, other_wallet: 1 });

    // Partilha: uma empresa já atendida noutra campanha ativa também entra na de marcações.
    const adm = await createCampaign(db, toPublic(admin), { name: `Empresa ${tag}`, mode: "new", script: "", filters: { districts: [d] }, memberIds: [ana.id] });
    created.push(adm.id);
    await db.insert(calls).values({ companyId: co.m_livre!, userId: ana.id, source: "new", savedAt: new Date(), effect: "call_later", outcomeId: "call_later" });
    const mine = await createMyCampaign(db, toPublic(ana), { name: `Segunda ${tag}`, script: "Bom dia", list });
    created.push(mine.id);
    expect(mine.added).toBe(2);
    expect((await listCampaigns(db, toPublic(bia))).some((k) => (k as { id: string }).id === mine.id)).toBe(false);
    // A colega não mexe na campanha da Ana.
    await expect(repeatMyCampaign(db, toPublic(bia), mine.id)).rejects.toThrow("Campanha não encontrada");

    // Semana seguinte: a que não atendeu volta; a que teve resultado fica de fora; entra uma nova.
    const e = await db.select().from(campaignEntries).where(eq(campaignEntries.campaignId, mine.id));
    await db.update(campaignEntries).set({ status: "exhausted", attempts: 3 }).where(eq(campaignEntries.id, e.find((x) => x.companyId === co.m_livre)!.id));
    await db.update(campaignEntries).set({ status: "done", lastOutcome: "meeting" }).where(eq(campaignEntries.id, e.find((x) => x.companyId === co.m_ana)!.id));
    await company("m_nova", { district: d, municipality: "Braga" });
    expect(await repeatMyCampaign(db, toPublic(ana), mine.id)).toEqual({ back: 1, added: 1 });
    const after = Object.fromEntries((await db.select().from(campaignEntries).where(eq(campaignEntries.campaignId, mine.id))).map((x) => [x.companyId, x]));
    expect(after[co.m_livre!]).toMatchObject({ status: "pending", attempts: 0 });
    expect(after[co.m_ana!]!.status).toBe("done");
    expect(after[co.m_nova!]!.status).toBe("pending");

    // Apagar liberta as pendentes.
    await updateMyCampaign(db, toPublic(ana), mine.id, { status: "ended" });
    const end = await db.select().from(campaignEntries).where(eq(campaignEntries.campaignId, mine.id));
    expect(end.filter((x) => x.status === "pending").length).toBe(0);
  });
  it("23/12/2026: uma campanha apagada a meio do acerto automático é saltada, sem erro", async () => {
    const err = await db.execute(sql`insert into campaign_entries (campaign_id, company_id) values (gen_random_uuid(), gen_random_uuid())`).catch((e: unknown) => e);
    expect(campaignGone(err)).toBe(true);
    expect(campaignGone(new Error("outro erro"))).toBe(false);
  });
});
