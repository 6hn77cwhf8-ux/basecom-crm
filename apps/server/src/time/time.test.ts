import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, notifications, timeEntries, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { startCall } from "../dialer/service.js";
import { closeStale, daySummary, heartbeat, pontoRows, setState } from "./service.js";
import { lisbonDay } from "@basecom/shared";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("estados e registo de ponto", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  type U = typeof users.$inferSelect;
  let admin: U, ana: U, bia: U;

  beforeAll(async () => {
    const mk = (n: string, role: "admin" | "sales") => db.insert(users).values({ name: `${n} ${tag}`, email: `${n}-t${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    admin = await mk("adm", "admin"); ana = await mk("ana", "sales"); bia = await mk("bia", "sales");
  });
  afterAll(async () => {
    await db.delete(timeEntries).where(inArray(timeEntries.userId, [ana.id, bia.id]));
    await db.execute(sql`delete from audit_log where user_id = ${admin.id}`);
    await db.delete(users).where(inArray(users.id, [admin.id, ana.id, bia.id]));
    await pool.end();
  });

  it("o primeiro sinal do dia é a entrada; os estados somam por tipo", async () => {
    expect(await heartbeat(db, toPublic(ana))).toBe("working");
    // Simula 10 minutos a trabalhar e 6 de intervalo.
    await db.update(timeEntries).set({ startedAt: sql`now() - interval '16 minutes'` }).where(eq(timeEntries.userId, ana.id));
    await setState(db, toPublic(ana), ana.id, "break");
    await db.execute(sql`update time_entries set ended_at = now() - interval '6 minutes', last_seen_at = now() - interval '6 minutes' where user_id = ${ana.id} and state = 'working'`);
    await db.execute(sql`update time_entries set started_at = now() - interval '6 minutes' where user_id = ${ana.id} and state = 'break'`);
    const s = await daySummary(db, ana.id);
    expect(s.state).toBe("break");
    expect(Math.round(s.seconds.working / 60)).toBe(10);
    expect(Math.round(s.seconds.break / 60)).toBe(6);
    expect(s.over.break).toBe(false);
    expect(s.entrada).not.toBeNull();
  });

  it("16 dez: o ponto começa no 1.º toque do dia na app Android e conta sem buraco até ao login no computador", async () => {
    const [cris] = await db.insert(users).values({ name: `cris ${tag}`, email: `cris-t${tag}@basecom.pt`, role: "sales", passwordHash: "x", mustChangePassword: false }).returning();
    try {
      expect(await heartbeat(db, toPublic(cris!), { source: "device" })).toBe("working");
      // Toque há 40 min; a app ficou parada (o período fecha no último sinal).
      await db.execute(sql`update time_entries set started_at = now() - interval '40 minutes', last_seen_at = now() - interval '40 minutes' where user_id = ${cris!.id}`);
      await closeStale(db);
      expect((await daySummary(db, cris!.id)).state).toBe(null);
      // Login no computador: continua o mesmo período (a entrada é a do toque).
      expect(await heartbeat(db, toPublic(cris!))).toBe("working");
      const rows = await db.select().from(timeEntries).where(eq(timeEntries.userId, cris!.id));
      expect(rows.length).toBe(1);
      expect(Math.round((await daySummary(db, cris!.id)).seconds.working / 60)).toBe(40);
      // Depois do computador, um toque já não reabre nada: o período está aberto e só renova o sinal.
      await heartbeat(db, toPublic(cris!), { source: "device" });
      expect((await db.select().from(timeEntries).where(eq(timeEntries.userId, cris!.id))).length).toBe(1);
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.userId, cris!.id));
      await db.delete(users).where(eq(users.id, cris!.id));
    }
  });

  it("em intervalo não se marcam chamadas de campanha", async () => {
    const [co] = await db.insert(companies).values({ nif: `5${tag}99`, name: `T ${tag}`, nameKey: `t ${tag}`, accountType: "prospect" }).returning();
    await expect(startCall(db, toPublic(ana), { companyId: co!.id, entryId: "00000000-0000-0000-0000-000000000000", source: "new" })).rejects.toThrow(/intervalo/);
    await db.delete(companies).where(eq(companies.id, co!.id));
  });

  it("só o Administrador (ou Chefe de Equipa) põe outra pessoa em formação, e essa não conta para os 5 min próprios", async () => {
    await expect(setState(db, toPublic(bia), ana.id, "training")).rejects.toThrow();
    await setState(db, toPublic(admin), ana.id, "training");
    await db.execute(sql`update time_entries set started_at = now() - interval '20 minutes' where user_id = ${ana.id} and state = 'training'`);
    const s = await daySummary(db, ana.id);
    expect(s.state).toBe("training");
    expect(s.used.ownTraining).toBe(0);
    expect(s.over.training).toBe(false);
    // O comercial não sai sozinho da formação; o responsável termina-a e volta a «A trabalhar».
    await expect(setState(db, toPublic(ana), ana.id, "working")).rejects.toThrow(/termina a formação/);
    await setState(db, toPublic(admin), ana.id, "working");
    expect((await daySummary(db, ana.id)).state).toBe("working");
    await expect(setState(db, toPublic(admin), ana.id, "working")).rejects.toThrow(/não está em formação/);
  });

  it("sem sinal de vida há mais de 3 min, o período fecha no último sinal; sair fecha o dia", async () => {
    await heartbeat(db, toPublic(bia));
    await db.execute(sql`update time_entries set last_seen_at = now() - interval '10 minutes' where user_id = ${bia.id}`);
    await closeStale(db);
    expect((await db.select().from(timeEntries).where(eq(timeEntries.userId, bia.id)))[0]!.endedAt).not.toBeNull();
    await heartbeat(db, toPublic(bia)); // volta: novo período
    await setState(db, toPublic(bia), bia.id, "off");
    const s = await daySummary(db, bia.id);
    expect(s.state).toBeNull();
    expect(s.saida).not.toBeNull();
  });

  it("intervalo acima do limite: o Administrador é avisado uma única vez no dia", async () => {
    await setState(db, toPublic(bia), bia.id, "break");
    await db.update(timeEntries).set({ startedAt: new Date(Date.now() - 30 * 60_000), lastSeenAt: new Date() }).where(and(eq(timeEntries.userId, bia.id), sql`${timeEntries.endedAt} is null`));
    await heartbeat(db, toPublic(bia));
    await heartbeat(db, toPublic(bia));
    const got = await db.select().from(notifications).where(and(eq(notifications.userId, admin.id), eq(notifications.kind, "break_over")));
    expect(got.length).toBe(1);
  });

  it("ponto do dia (entrada, presença, saldo) e exportação só para quem gere", async () => {
    const d = await daySummary(db, bia.id);
    expect(d.ponto.entrada).not.toBeNull();
    expect(d.ponto.expectedSeconds).toBeGreaterThanOrEqual(0);
    await expect(pontoRows(db, toPublic(ana), "2026-11-01", "2026-11-02")).rejects.toThrow(/Administrador/);
    const today = lisbonDay(new Date());
    const rows = await pontoRows(db, toPublic(admin), today, today);
    expect(rows.some((r) => r.name === `bia ${tag}`)).toBe(true);
  });
});
