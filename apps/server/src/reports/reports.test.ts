/** Relatórios (16/12/2026). Dados inventados. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { calls, companies, opportunities, timeEntries, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { callsReport, opportunitiesReport, reportXlsx } from "./service.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Relatórios", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  type U = typeof users.$inferSelect;
  let ana: U, adm: U, coId = "";
  const day = "2031-03-12";
  const at = (h: number) => new Date(`${day}T${String(h).padStart(2, "0")}:00:00Z`);
  beforeAll(async () => {
    const mk = (nm: string, role: "sales" | "admin") => db.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-rep${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    ana = await mk("ana", "sales"); adm = await mk("adm", "admin");
    const [c] = await db.insert(companies).values({ nif: `3${tag}55`, name: `Rel ${tag}`, nameKey: `rel ${tag}`, accountType: "prospect" }).returning();
    coId = c!.id;
    const call = (outcomeId: string, h: number) => ({ companyId: coId, userId: ana.id, source: "new", startedAt: at(h), savedAt: at(h), outcomeId });
    await db.insert(calls).values([call("no_answer", 9), call("no_answer", 10), call("not_interested", 10), call("call_later", 11), call("proposal_sent", 11), call("sale", 12)]);
    // 2 h de login no dia.
    await db.insert(timeEntries).values({ userId: ana.id, state: "working", startedAt: at(9), endedAt: at(11), lastSeenAt: at(11) });
    await db.insert(opportunities).values([
      { companyId: coId, ownerId: ana.id, stage: "proposal" },
      { companyId: coId, ownerId: ana.id, stage: "lost", lostReasonId: "price", closedAt: at(15) },
      { companyId: coId, ownerId: ana.id, stage: "won", closedAt: at(15) },
    ]);
  });
  afterAll(async () => {
    await db.delete(companies).where(inArray(companies.id, [coId]));
    await db.delete(timeEntries).where(inArray(timeEntries.userId, [ana.id]));
    await db.execute(sql`delete from audit_log where user_id in ${[ana.id, adm.id]}`);
    await db.delete(users).where(inArray(users.id, [ana.id, adm.id]));
    await pool.end();
  });

  it("resultados de chamadas: atendidas = tudo menos «Não atende»; por hora = chamadas ÷ horas de login", async () => {
    const r = await callsReport(db, toPublic(adm), { from: day, to: day, userId: ana.id });
    expect(r.people).toEqual([expect.objectContaining({ calls: 6, answered: 4, loginSeconds: 7200, perHour: 3 })]);
    expect(r.outcomes.find((o) => o.outcome === "Não atendeu")).toMatchObject({ campaign: "Sem campanha", n: 2 });
    await expect(callsReport(db, toPublic(ana), { from: day, to: day })).rejects.toThrow(/Administrador e do Chefe de Equipa/);
  });

  it("oportunidades: abertas por etapa e perdidas por motivo; só o Administrador exporta", async () => {
    const r = await opportunitiesReport(db, toPublic(adm), { from: day, to: day, userId: ana.id });
    expect(r.stages).toEqual([expect.objectContaining({ stage: "proposal", n: 1, d7: 1 })]);
    expect(r).toMatchObject({ won: 1, lost: 1 });
    expect(r.lostReasons[0]!.n).toBe(1);
    const buf = await reportXlsx(db, toPublic(adm), "opportunities", { from: day, to: day, userId: ana.id });
    expect(buf.length).toBeGreaterThan(1000);
  });
});
