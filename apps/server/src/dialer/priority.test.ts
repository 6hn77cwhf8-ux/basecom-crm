import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { campaignEntries, campaigns, companies, companyContacts, opportunities, timeEntries, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createCampaign } from "../campaigns/service.js";
import { getSetting, setSetting } from "../settings.js";
import { dropPriorityTags, nextEntry } from "./service.js";
import { companyNotes } from "../db/schema.js";
import { eq } from "drizzle-orm";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("03 dez: tags prioritárias passam à frente de tudo", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const prioTag = `Empresa nova ${tag}`;
  type U = typeof users.$inferSelect;
  let admin: U, ana: U;
  const coIds: string[] = [];
  const campIds: string[] = [];
  let before: unknown;

  // ownerId: a entrada nasce já atribuída (os testes de outros ficheiros, em paralelo, não a apanham).
  async function company(i: number, district: string, tags: string[] = [], ownerId: string | null = null) {
    const [c] = await db.insert(companies).values({ nif: `5${tag}${String(i).padStart(2, "0")}`, name: `Prio ${tag} ${i}`, nameKey: `prio ${tag} ${i}`, accountType: "prospect", district, tags, ownerId }).returning();
    await db.insert(companyContacts).values({ companyId: c!.id, kind: "phone", value: `91${tag}${i}`, isPrimary: true });
    coIds.push(c!.id);
    return c!.id;
  }

  beforeAll(async () => {
    const mk = (n: string, role: "admin" | "sales") => db.insert(users).values({ name: `${n} ${tag}`, email: `${n}-p${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    admin = await mk("adm", "admin"); ana = await mk("ana", "sales");
    before = await getSetting(db, "tags");
  });
  afterAll(async () => {
    await setSetting(db, "tags", before, admin.id);
    await db.execute(sql`update settings set updated_by = null where updated_by = ${admin.id}::uuid`);
    await db.delete(timeEntries).where(inArray(timeEntries.userId, [admin.id, ana.id]));
    await db.delete(opportunities).where(inArray(opportunities.companyId, coIds));
    await db.delete(campaigns).where(inArray(campaigns.id, campIds));
    await db.delete(companies).where(inArray(companies.id, coIds));
    await db.execute(sql`delete from audit_log where user_id in ${[admin.id, ana.id]}`);
    await db.delete(users).where(inArray(users.id, [admin.id, ana.id]));
    await pool.end();
  });

  it("a comercial está na campanha A, mas a empresa com tag prioritária (na campanha MJ) vem primeiro, mesmo com callback à mesma hora", async () => {
    const normal = await company(1, `PA ${tag}`);
    const cbCo = await company(2, `PA ${tag}`);
    const nova = await company(3, `PM ${tag}`, [prioTag]);
    const kA = (await createCampaign(db, toPublic(admin), { name: `A ${tag}`, mode: "new", script: "", filters: { districts: [`PA ${tag}`] }, memberIds: [ana.id] })).id;
    const kMJ = (await createCampaign(db, toPublic(admin), { name: `MJ ${tag}`, mode: "new", script: "", filters: { districts: [`PM ${tag}`] }, memberIds: [admin.id] })).id;
    campIds.push(kA, kMJ);
    // Só para este teste: a entrada prioritária fica atribuída à Ana (os outros testes em paralelo não a apanham).
    await db.execute(sql`update campaign_entries set assigned_to = ${ana.id}::uuid where company_id = ${nova}::uuid`);
    // Callback da Ana, já na hora.
    await db.execute(sql`update campaign_entries set assigned_to = ${ana.id}::uuid, next_at = now() - interval '1 minute', last_outcome = 'call_later' where company_id = ${cbCo}::uuid`);

    // Sem tag prioritária configurada: vem o callback.
    await setSetting(db, "tags", { ...(before as object), priorityTags: [] }, admin.id);
    expect((await nextEntry(db, toPublic(ana), kA))!.company.id).toBe(cbCo);
    await db.execute(sql`update campaign_entries set locked_by = null, locked_until = null where company_id in (${cbCo}::uuid, ${normal}::uuid)`);

    // Com a tag prioritária: a empresa nova (de outra campanha) passa à frente, incluindo do callback.
    await setSetting(db, "tags", { ...(before as object), priorityTags: [prioTag] }, admin.id);
    const n = (await nextEntry(db, toPublic(ana), kA))!;
    expect(n.company.id).toBe(nova);
    expect(n.campaign.id).toBe(kMJ);
    const entries = await db.select().from(campaignEntries).where(inArray(campaignEntries.companyId, [nova]));
    expect(entries[0]!.lockedBy).toBe(ana.id);

    // Ainda por trabalhar (ex.: «Não atende», nova tentativa): a tag fica.
    expect(await dropPriorityTags(db, ana.id, nova, entries[0]!.id, "Não atendeu")).toBe(false);
    // Fechou na campanha (ex.: Recusa): a tag sai e fica no histórico.
    await db.update(campaignEntries).set({ status: "done" }).where(eq(campaignEntries.id, entries[0]!.id));
    expect(await dropPriorityTags(db, ana.id, nova, entries[0]!.id, "Recusa")).toBe(true);
    const co = (await db.select().from(companies).where(eq(companies.id, nova)))[0]!;
    expect(co.tags).not.toContain(prioTag);
    const notes = await db.select().from(companyNotes).where(eq(companyNotes.companyId, nova));
    expect(notes.some((n) => n.text === `Saiu da prioridade (${prioTag}) · Recusa`)).toBe(true);
    expect(co.tagsRemoved).toContain(prioTag);
  });

  it("entre empresas novas, o callback da comercial (já na hora) vem antes das que ainda não foram chamadas; o Ligar mostra a tag", async () => {
    const fresh = await company(4, `PN ${tag}`, [prioTag], ana.id);
    const cbNova = await company(5, `PN ${tag}`, [prioTag], ana.id);
    const kN = (await createCampaign(db, toPublic(admin), { name: `N ${tag}`, mode: "new", script: "", filters: { districts: [`PN ${tag}`] }, memberIds: [ana.id] })).id;
    campIds.push(kN);
    await setSetting(db, "tags", { ...(before as object), priorityTags: [prioTag] }, admin.id);
    await db.execute(sql`update campaign_entries set assigned_to = ${ana.id}::uuid, locked_by = null, locked_until = null where company_id = ${fresh}::uuid`);
    await db.execute(sql`update campaign_entries set assigned_to = ${ana.id}::uuid, locked_by = null, locked_until = null, next_at = now() - interval '1 minute', last_outcome = 'call_later' where company_id = ${cbNova}::uuid`);
    // Liberta reservas de outras entradas da Ana (teste anterior).
    await db.execute(sql`update campaign_entries set locked_by = null, locked_until = null, status = 'done' where locked_by = ${ana.id}::uuid and company_id not in (${fresh}::uuid, ${cbNova}::uuid)`);
    const n = (await nextEntry(db, toPublic(ana), kN))!;
    expect(n.company.id).toBe(cbNova);
    expect(n.priority).toEqual([prioTag]);
    expect(n.callback?.kind).toBe("callback");
  });

  it("a tag da empresa conta mesmo escrita com outras maiúsculas ou espaços («EMPRESA  NOVA»)", async () => {
    await db.execute(sql`update campaign_entries set locked_by = null, locked_until = null, status = 'done' where locked_by = ${ana.id}::uuid or (assigned_to = ${ana.id}::uuid and status = 'pending')`);
    const odd = await company(6, `PO ${tag}`, [`  ${prioTag.toUpperCase().replace(" ", "  ")} `], ana.id);
    const kO = (await createCampaign(db, toPublic(admin), { name: `O ${tag}`, mode: "new", script: "", filters: { districts: [`PO ${tag}`] }, memberIds: [ana.id] })).id;
    campIds.push(kO);
    await setSetting(db, "tags", { ...(before as object), priorityTags: [prioTag] }, admin.id);
    await db.execute(sql`update campaign_entries set assigned_to = ${ana.id}::uuid where company_id = ${odd}::uuid`);
    const n = (await nextEntry(db, toPublic(ana), kO))!;
    expect(n.company.id).toBe(odd);
    expect(n.priority).toHaveLength(1);
  });
  it("18/12: enquanto um colega está «Em cliente» com a empresa (mesmo mais de 10 min), ela não cai no Ligar de outra comercial", async () => {
    await db.execute(sql`update campaign_entries set locked_by = null, locked_until = null, status = 'done' where locked_by = ${ana.id}::uuid or (assigned_to = ${ana.id}::uuid and status = 'pending')`);
    const busy = await company(7, `PB ${tag}`, [], null);
    const kB = (await createCampaign(db, toPublic(admin), { name: `B ${tag}`, mode: "new", script: "", filters: { districts: [`PB ${tag}`] }, memberIds: [ana.id] })).id;
    campIds.push(kB);
    await setSetting(db, "tags", { ...(before as object), priorityTags: [] }, admin.id);
    // A reserva do colega já acabou (11 min), mas ele continua Em cliente.
    await db.execute(sql`update campaign_entries set assigned_to = ${ana.id}::uuid, locked_by = ${admin.id}::uuid, locked_until = now() - interval '1 minute' where company_id = ${busy}::uuid`);
    const [te] = await db.insert(timeEntries).values({ userId: admin.id, state: "client", companyId: busy, opCode: "1234567", workKind: "sale", startedAt: new Date(Date.now() - 11 * 60_000) }).returning();
    expect((await nextEntry(db, toPublic(ana), kB))?.company.id).not.toBe(busy);
    // Fechou o Em cliente: volta a poder aparecer.
    await db.update(timeEntries).set({ endedAt: new Date() }).where(eq(timeEntries.id, te!.id));
    // (Outros ficheiros de testes, em paralelo, podem pôr empresas à frente: liberta-as e tenta de novo.)
    let got: string | undefined;
    for (let i = 0; i < 5 && got !== busy; i++) {
      const n = await nextEntry(db, toPublic(ana), kB);
      got = n?.company.id;
      if (n && got !== busy) await db.execute(sql`update campaign_entries set locked_by = null, locked_until = null where id = ${n.entry.id}::uuid`);
    }
    expect(got).toBe(busy);
  });
  it("18/12: empresa sem carteira com oportunidade aberta de um colega não cai no Ligar de outra comercial", async () => {
    await db.execute(sql`update campaign_entries set locked_by = null, locked_until = null, status = 'done' where locked_by = ${ana.id}::uuid or (assigned_to = ${ana.id}::uuid and status = 'pending')`);
    const withOpp = await company(8, `PQ ${tag}`, [], null);
    const kQ = (await createCampaign(db, toPublic(admin), { name: `Q ${tag}`, mode: "new", script: "", filters: { districts: [`PQ ${tag}`] }, memberIds: [ana.id] })).id;
    campIds.push(kQ);
    await setSetting(db, "tags", { ...(before as object), priorityTags: [] }, admin.id);
    await db.execute(sql`update campaign_entries set assigned_to = ${ana.id}::uuid where company_id = ${withOpp}::uuid`);
    const [op] = await db.insert(opportunities).values({ companyId: withOpp, ownerId: admin.id, stage: "proposal", nosOp: "7654321" }).returning();
    expect((await nextEntry(db, toPublic(ana), kQ))?.company.id).not.toBe(withOpp);
    // 30 dias sem atividade (Configurações): volta a poder aparecer.
    await db.update(opportunities).set({ lastActivityAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(opportunities.id, op!.id));
    let got: string | undefined;
    for (let i = 0; i < 5 && got !== withOpp; i++) {
      const n = await nextEntry(db, toPublic(ana), kQ);
      got = n?.company.id;
      if (n && got !== withOpp) await db.execute(sql`update campaign_entries set locked_by = null, locked_until = null where id = ${n.entry.id}::uuid`);
    }
    expect(got).toBe(withOpp);
  });
});
