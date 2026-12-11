import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, companyContacts, meetings, users } from "../db/schema.js";
import { deviceCreateMeeting, deviceMeetingForm, deviceNif } from "./device-agenda.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("11 dez: o comercial de rua marca reuniões na app, para si", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  let rui = "", ana = "", coId = "";
  const nif = `5${tag}77`;
  beforeAll(async () => {
    const mk = (n: string, field: boolean) => db.insert(users).values({ name: `${n} ${tag}`, email: `${n}-dm${tag}@basecom.pt`, role: "sales", fieldSales: field, zones: [`Zona ${tag}`], passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!.id);
    rui = await mk("rui", true); ana = await mk("ana", false);
    const [c] = await db.insert(companies).values({ nif, name: `Reunião App ${tag}`, nameKey: `reuniao app ${tag}`, accountType: "prospect", address: "Rua Inventada 1", postalCode: "4000-001", municipality: `Zona ${tag}` }).returning();
    coId = c!.id;
    await db.insert(companyContacts).values({ companyId: coId, kind: "phone", value: `93${tag}7`, isPrimary: true, personName: "Teste Ensaio" });
  });
  afterAll(async () => {
    await db.delete(meetings).where(eq(meetings.companyId, coId));
    await db.execute(sql`delete from tasks where company_id = ${coId}::uuid`);
    await db.execute(sql`delete from company_notes where company_id = ${coId}::uuid`);
    await db.delete(companies).where(eq(companies.id, coId));
    await db.execute(sql`delete from audit_log where user_id in (${rui}::uuid, ${ana}::uuid)`);
    await db.delete(users).where(inArray(users.id, [rui, ana]));
    await pool.end();
  });

  it("NIF preenche a empresa; a reunião fica na agenda do próprio; quem não é de rua não marca", async () => {
    expect((await deviceMeetingForm(db, rui)).statuses.length).toBeGreaterThan(0);
    await expect(deviceMeetingForm(db, ana)).rejects.toThrow(/comercial de rua/);
    const r = await deviceNif(db, rui, nif);
    expect(r.found && r.company.id).toBe(coId);
    const at = new Date(Date.now() + 3 * 86400_000).toISOString();
    await deviceCreateMeeting(db, rui, coId, { mode: "meeting", at, status: "Agendado", kind: "NN", decisor: "Teste Ensaio", phone: `93${tag}7`, address: "Rua Inventada 1", postalCode: "4000-001", municipality: `Zona ${tag}` });
    const [m] = await db.select().from(meetings).where(eq(meetings.companyId, coId));
    expect(m).toMatchObject({ assignedTo: rui, bookedBy: rui, status: "Agendado" });
    await expect(deviceCreateMeeting(db, ana, coId, { mode: "meeting", at, status: "Agendado", kind: "NN", decisor: "x", phone: "1", address: "x" })).rejects.toThrow(/comercial de rua/);
  });
});
