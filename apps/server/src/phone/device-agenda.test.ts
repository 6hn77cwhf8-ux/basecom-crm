/** Agenda na app Android (09/12/2026): o telemóvel vê só a Agenda de quem o emparelhou. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { calls, companies, companyContacts, tasks, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { buildApp } from "../app.js";
import { createPairingCode, pairDevice } from "./service.js";

const url = process.env.DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");

describe.skipIf(!url)("Agenda na app Android", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const app = buildApp({ db, encryptionKey: KEY });
  const tag = String(Date.now()).slice(-6);
  let rui: typeof users.$inferSelect, eva: typeof users.$inferSelect, coId = "", at = new Date();
  beforeAll(async () => {
    [rui] = await db.insert(users).values({ name: `Rui ${tag}`, email: `rui-ag${tag}@basecom.pt`, role: "sales", fieldSales: true, passwordHash: "x", mustChangePassword: false }).returning() as [typeof users.$inferSelect];
    [eva] = await db.insert(users).values({ name: `Eva ${tag}`, email: `eva-ag${tag}@basecom.pt`, role: "sales", passwordHash: "x", mustChangePassword: false }).returning() as [typeof users.$inferSelect];
    const [c] = await db.insert(companies).values({ nif: `2${tag}77`, name: `Clínica ${tag}`, nameKey: `clinica ${tag}`, accountType: "prospect", address: "Rua das Flores 120", postalCode: "4000-001", locality: "Porto" }).returning();
    coId = c!.id;
    await db.insert(companyContacts).values({ companyId: coId, kind: "phone", value: `96${tag}2`, isPrimary: true, personName: "Dra. Joana" });
    at = new Date(Math.floor((Date.now() + 3 * 3600_000) / 1000) * 1000);
    await db.insert(tasks).values([
      { companyId: coId, type: "Reunião", assignedTo: rui.id, dueAt: at, origin: "call", description: "Tipologia: NC · Decisor: Dra. Joana" },
      { companyId: coId, type: "Ligar", assignedTo: eva.id, dueAt: at, origin: "manual" },
    ]);
  });
  afterAll(async () => {
    await db.delete(calls).where(eq(calls.companyId, coId));
    await db.delete(companies).where(eq(companies.id, coId));
    for (const u of [rui, eva]) await db.execute(sql`delete from audit_log where user_id = ${u.id}`);
    await db.execute(sql`delete from devices where user_id in (${rui.id}::uuid, ${eva.id}::uuid)`);
    await db.delete(users).where(inArray(users.id, [rui.id, eva.id]));
    await pool.end();
  });

  it("lista só as tarefas do dono do telemóvel, com morada e telefone; liga e termina", async () => {
    const { token } = await pairDevice(db, (await createPairingCode(db, toPublic(rui))).code, "TCL 505");
    const h = { authorization: `Device ${token}` };
    expect((await app.inject({ method: "GET", url: "/device/agenda" })).statusCode).toBe(401);
    const r = (await app.inject({ method: "GET", url: "/device/agenda", headers: h })).json();
    expect(r.meetingMinutes).toBeGreaterThan(0);
    expect(r.tasks).toHaveLength(1);
    // 14/12/2026: a data vai em ISO (a app Android só lê este formato).
    expect(r.tasks[0].dueAt).toBe(at.toISOString().replace(".000Z", "Z"));
    expect(r.tasks[0]).toMatchObject({ type: "Reunião", company: `Clínica ${tag}`, address: "Rua das Flores 120", locality: "Porto", phone: `96${tag}2`, person: "Dra. Joana" });
    const id = r.tasks[0].id;
    const call = await app.inject({ method: "POST", url: `/device/agenda/${id}/call`, headers: h });
    expect(call.json().phone).toBe(`96${tag}2`);
    expect((await app.inject({ method: "POST", url: `/device/agenda/${id}/close`, headers: h, payload: { note: "Proposta apresentada" } })).statusCode).toBe(200);
    const after = (await app.inject({ method: "GET", url: "/device/agenda", headers: h })).json();
    expect(after.tasks[0]).toMatchObject({ id, status: "done" });
    // Tarefa de outra pessoa: recusada.
    const evaTask = (await db.select().from(tasks).where(eq(tasks.assignedTo, eva.id)))[0]!;
    expect((await app.inject({ method: "POST", url: `/device/agenda/${evaTask.id}/close`, headers: h, payload: { note: "não é minha" } })).statusCode).toBe(404);
  });
});
