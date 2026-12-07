import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { calls, companies, companyContacts, incomingCalls, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { callLog, missedCount } from "./service.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Registo de chamadas (05/12/2026)", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  type U = typeof users.$inferSelect;
  let ana: U, bia: U, adm: U, coId: string;
  const num = `21${tag}9`.slice(0, 9);
  beforeAll(async () => {
    const mk = (nm: string, role: "sales" | "admin") => db.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-cl${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    ana = await mk("ana", "sales"); bia = await mk("bia", "sales"); adm = await mk("adm", "admin");
    const [c] = await db.insert(companies).values({ nif: `4${tag}11`, name: `Chamadas ${tag}`, nameKey: `chamadas ${tag}`, accountType: "prospect" }).returning();
    coId = c!.id;
    await db.insert(companyContacts).values({ companyId: coId, kind: "phone", value: num } as typeof companyContacts.$inferInsert);
  });
  afterAll(async () => {
    await db.delete(incomingCalls).where(inArray(incomingCalls.userId, [ana.id, bia.id, adm.id]));
    await db.delete(companies).where(inArray(companies.id, [coId]));
    await db.execute(sql`delete from audit_log where user_id in ${[ana.id, bia.id, adm.id]}`);
    await db.delete(users).where(inArray(users.id, [ana.id, bia.id, adm.id]));
    await pool.end();
  });

  it("junta feitas e perdidas; cada um vê as suas; perdida fica «Por retribuir» até alguém da empresa ligar", async () => {
    const t0 = new Date(Date.now() - 3_600_000);
    await db.insert(incomingCalls).values({ userId: ana.id, number: num, ringingAt: t0, answered: false, endedAt: new Date(t0.getTime() + 20_000) });
    await db.insert(calls).values({ companyId: coId, userId: ana.id, phone: num, source: "ficha", startedAt: new Date(t0.getTime() - 600_000), endedAt: new Date(t0.getTime() - 540_000) });
    let mine = await callLog(db, toPublic(ana));
    const lost = mine.find((r) => r.dir === "in" && r.number === num)!;
    expect(lost).toMatchObject({ missed: true, returnedAt: null, companyId: coId });
    expect(mine.some((r) => r.dir === "out" && r.durationSeconds === 60)).toBe(true);
    expect(await missedCount(db, ana.id)).toBe(1);
    expect((await callLog(db, toPublic(bia))).some((r) => r.number === num)).toBe(false);
    expect((await callLog(db, toPublic(adm), { ownerId: ana.id })).length).toBe(mine.length);
    await expect(callLog(db, toPublic(bia), { ownerId: ana.id })).rejects.toThrow(/Não pode/);
    // A Bia (outra pessoa da empresa) retribui: deixa de estar por retribuir para a Ana.
    await db.insert(calls).values({ companyId: coId, userId: bia.id, phone: num, source: "ficha", startedAt: new Date() });
    mine = await callLog(db, toPublic(ana));
    expect(mine.find((r) => r.dir === "in" && r.number === num)!.returnedAt).not.toBeNull();
    expect(await missedCount(db, ana.id)).toBe(0);
  });
});
