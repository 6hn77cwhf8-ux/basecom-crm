import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { campaignEntries, companies, companyContacts, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { enqueueRecontacts, nextEntry } from "./service.js";
import { createCampaign } from "../campaigns/service.js";
import { campaigns } from "../db/schema.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("10 dez: Recontactos — chegou o prazo de uma recusa, entra no Ligar com prioridade", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  type U = typeof users.$inferSelect;
  let admin: U, ana: U, bia: U;
  const coIds: string[] = [];
  let kA = "";

  async function company(i: number, recontactAt: string, ownerId: string | null, phone = true) {
    const [c] = await db.insert(companies).values({ nif: `6${tag}${String(i).padStart(2, "0")}`, name: `Recontacto ${tag} ${i}`, nameKey: `recontacto ${tag} ${i}`, accountType: "prospect", ownerId, recontactAt, recontactReason: "Vodafone · fim de fidelização 14/12/2026 · recusou a 10/03/2026", loyaltyEnd: "2026-12-14", operator: "Vodafone" }).returning();
    if (phone) await db.insert(companyContacts).values({ companyId: c!.id, kind: "phone", value: `92${tag}${i}`, isPrimary: true });
    coIds.push(c!.id);
    return c!.id;
  }

  beforeAll(async () => {
    const mk = (n: string, role: "admin" | "sales") => db.insert(users).values({ name: `${n} ${tag}`, email: `${n}-r${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    admin = await mk("adm", "admin"); ana = await mk("ana", "sales"); bia = await mk("bia", "sales");
    kA = (await createCampaign(db, toPublic(admin), { name: `Atendimento ${tag}`, mode: "new", script: "", filters: { districts: [`Nenhum ${tag}`] }, memberIds: [ana.id, bia.id] })).id;
  });
  afterAll(async () => {
    await db.delete(campaigns).where(eq(campaigns.id, kA));
    await db.delete(companies).where(inArray(companies.id, coIds));
    // A fila automática pode ter nascido com este Administrador de teste: passa para outro ou, se não houver (base vazia), apaga-se.
    await db.execute(sql`update campaigns set created_by = (select id from users where role = 'admin' and id <> ${admin.id}::uuid order by created_at limit 1) where created_by = ${admin.id}::uuid and filters->>'system' = 'recontact' and exists (select 1 from users where role = 'admin' and id <> ${admin.id}::uuid)`);
    await db.execute(sql`delete from campaigns where created_by = ${admin.id}::uuid and filters->>'system' = 'recontact'`);
    await db.execute(sql`delete from audit_log where user_id in ${[admin.id, ana.id, bia.id]}`);
    await db.delete(users).where(inArray(users.id, [admin.id, ana.id, bia.id]));
    await pool.end();
  });

  it("só as que chegaram ao prazo e têm telefone entram; as de carteira só para o dono; vem à frente com o motivo", async () => {
    const due = await company(1, "2026-01-05", ana.id);
    const future = await company(2, "2099-01-04", ana.id);
    const noPhone = await company(3, "2026-01-05", ana.id, false);
    expect(await enqueueRecontacts(db, admin.id)).toBeGreaterThanOrEqual(1);
    const entries = await db.select().from(campaignEntries).where(inArray(campaignEntries.companyId, [due, future, noPhone]));
    expect(entries.map((e) => e.companyId)).toEqual([due]);
    expect(entries[0]!.assignedTo).toBe(ana.id);
    // O prazo foi consumido (não volta a entrar); a futura mantém a data.
    expect((await db.query.companies.findFirst({ where: eq(companies.id, due) }))!.recontactAt).toBeNull();
    expect((await db.query.companies.findFirst({ where: eq(companies.id, future) }))!.recontactAt).toBe("2099-01-04");
    // Correr de novo não duplica.
    await db.update(companies).set({ recontactAt: "2026-01-05" }).where(eq(companies.id, due));
    await enqueueRecontacts(db, admin.id);
    expect((await db.select().from(campaignEntries).where(eq(campaignEntries.companyId, due))).length).toBe(1);

    // A Bia (não é dona) não a recebe; a Ana recebe-a primeiro, com o aviso.
    const b = await nextEntry(db, toPublic(bia), kA);
    expect(b?.company.id).not.toBe(due);
    if (b) await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null }).where(eq(campaignEntries.id, b.entry.id));
    const n = (await nextEntry(db, toPublic(ana), kA))!;
    expect(n.company.id).toBe(due);
    expect(n.recontact).toMatchObject({ reason: "Vodafone · fim de fidelização 14/12/2026 · recusou a 10/03/2026", operator: "Vodafone" });
  });
});
