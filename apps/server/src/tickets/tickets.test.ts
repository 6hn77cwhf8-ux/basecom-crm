/** Solicitações (16/12/2026). Dados inventados. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, tickets, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createTicket, getTicket, listTickets, staleTicketAlerts, updateTicket } from "./service.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Solicitações", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  type U = typeof users.$inferSelect;
  let ana: U, rui: U, ce: U, adm: U, coId = "", noOwnerId = "";
  const ids = () => [ana.id, rui.id, ce.id, adm.id];
  beforeAll(async () => {
    const mk = (nm: string, role: "sales" | "admin" | "team_lead") => db.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-tk${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    ana = await mk("ana", "sales"); rui = await mk("rui", "sales"); ce = await mk("ce", "team_lead"); adm = await mk("adm", "admin");
    const [c] = await db.insert(companies).values({ nif: `4${tag}11`, name: `Sol ${tag}`, nameKey: `sol ${tag}`, accountType: "client", ownerId: ana.id }).returning();
    const [d] = await db.insert(companies).values({ nif: `4${tag}22`, name: `SemDono ${tag}`, nameKey: `semdono ${tag}`, accountType: "client" }).returning();
    coId = c!.id; noOwnerId = d!.id;
  });
  afterAll(async () => {
    await db.delete(companies).where(inArray(companies.id, [coId, noOwnerId]));
    await db.execute(sql`delete from notifications where user_id in ${ids()} or about_user_id in ${ids()}`);
    await db.delete(users).where(inArray(users.id, ids()));
    await pool.end();
  });

  it("responsável = dono da carteira; sem carteira fica sem responsável; tipo tem de estar na lista", async () => {
    const t = await createTicket(db, toPublic(rui), { companyId: coId, type: "Avaria", description: "Linha fixa sem sinal" });
    expect(t.ownerId).toBe(ana.id);
    const u = await createTicket(db, toPublic(rui), { companyId: noOwnerId, type: "Pendente", description: "Falta documento" });
    expect(u.ownerId).toBeNull();
    await expect(createTicket(db, toPublic(rui), { companyId: coId, type: "Inventado", description: "x x x" })).rejects.toThrow(/tipo da lista/);
  });

  it("comercial vê as suas (criadas ou de que é responsável); CE e Administrador veem tudo", async () => {
    const t = await createTicket(db, toPublic(adm), { companyId: noOwnerId, type: "Portabilidade", description: "Portar 2 números" });
    expect((await listTickets(db, toPublic(ana))).some((r) => r.id === t.id)).toBe(false);
    await expect(getTicket(db, toPublic(ana), t.id)).rejects.toThrow(/não encontrada/);
    expect((await listTickets(db, toPublic(ce))).some((r) => r.id === t.id)).toBe(true);
    expect((await listTickets(db, toPublic(ana))).filter((r) => r.companyId === coId).length).toBeGreaterThan(0);
  });

  it("Reclamação e Cancelamento avisam o responsável e o Administrador", async () => {
    await createTicket(db, toPublic(rui), { companyId: coId, type: "Cancelamento", description: "Quer cancelar o móvel" });
    const n = await db.execute(sql`select user_id, text from notifications where kind = 'ticket_new' and company_id = ${coId}::uuid`);
    const to = n.rows.map((r) => r.user_id);
    expect(to).toContain(ana.id); expect(to).toContain(adm.id); expect(to).not.toContain(rui.id);
    expect(String(n.rows[0]!.text)).toMatch(/risco de chargeback/);
  });

  it("estados: resolver e fechar pedem a resolução; fecha só o responsável ou o Administrador", async () => {
    const t = await createTicket(db, toPublic(rui), { companyId: coId, type: "Refazer VPro", description: "Refazer a VPro do contrato" });
    await expect(updateTicket(db, toPublic(rui), t.id, { state: "fechada" })).rejects.toThrow(/Não pode passar/);
    await updateTicket(db, toPublic(rui), t.id, { state: "aguarda_nos", nosRef: "REF-1", note: "Enviado à NOS" });
    await expect(updateTicket(db, toPublic(rui), t.id, { state: "resolvida" })).rejects.toThrow(/resolução/);
    await updateTicket(db, toPublic(rui), t.id, { state: "resolvida", resolution: "VPro refeita pela NOS" });
    await expect(updateTicket(db, toPublic(rui), t.id, { state: "fechada" })).rejects.toThrow(/responsável ou o Administrador/);
    const closed = await updateTicket(db, toPublic(ana), t.id, { state: "fechada" });
    expect(closed).toMatchObject({ state: "fechada", resolution: "VPro refeita pela NOS", closedBy: ana.id });
    expect(closed.events.map((e) => e.kind).sort()).toEqual(["created", "note", "state", "state", "state", "update"]);
    await expect(updateTicket(db, toPublic(adm), t.id, { note: "mais" })).rejects.toThrow(/já está fechada/);
  });

  it("sem movimento há 2 dias úteis: avisa o responsável e o Administrador uma vez", async () => {
    const t = await createTicket(db, toPublic(rui), { companyId: coId, type: "Pendente", description: "Aguarda morada" });
    // Quarta 12/03/2031 às 15h; última mudança na sexta 07/03 (2 dias úteis = segunda e terça) → parada.
    await db.update(tickets).set({ changedAt: new Date("2031-03-07T10:00:00Z") }).where(eq(tickets.id, t.id));
    const now = new Date("2031-03-12T15:00:00Z");
    await staleTicketAlerts(db, now); await staleTicketAlerts(db, now);
    const n = await db.execute(sql`select user_id from notifications where kind = 'ticket_stale' and company_id = ${coId}::uuid and text like ${`%nº ${t.number} %`}`);
    expect(n.rows.map((r) => r.user_id).filter((x) => ids().includes(String(x))).sort()).toEqual([ana.id, adm.id].sort());
    // Mexeu na segunda 10/03 → ainda não está parada na quarta.
    await db.update(tickets).set({ changedAt: new Date("2031-03-10T16:00:00Z") }).where(eq(tickets.id, t.id));
    expect((await listTickets(db, toPublic(adm), { q: String(t.number) })).find((r) => r.id === t.id)?.stale).toBe(false);
  });
});
