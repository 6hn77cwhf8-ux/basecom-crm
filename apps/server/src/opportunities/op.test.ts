/** 18/12/2026: uma OP = uma oportunidade; outra OP com uma aberta pergunta «alterar ou nova». Dados inventados. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, opportunities, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createOpportunity } from "./service.js";
import { opportunityForOp } from "./op.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("OP no mesmo cliente", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  let ana: typeof users.$inferSelect, coId = "";
  beforeAll(async () => {
    ana = (await db.insert(users).values({ name: `ana ${tag}`, email: `ana-op${tag}@basecom.pt`, role: "sales", passwordHash: "x", mustChangePassword: false }).returning())[0]!;
    coId = (await db.insert(companies).values({ nif: `5${tag}77`, name: `Op ${tag}`, nameKey: `op ${tag}`, accountType: "prospect" }).returning())[0]!.id;
  });
  afterAll(async () => {
    await db.delete(companies).where(eq(companies.id, coId));
    await db.delete(users).where(inArray(users.id, [ana.id]));
    await pool.end();
  });

  it("a mesma OP devolve sempre a mesma oportunidade, mesmo já Ganha", async () => {
    const [o] = await db.insert(opportunities).values({ companyId: coId, ownerId: ana.id, stage: "won", nosOp: "7000101", closedAt: new Date() }).returning();
    expect((await opportunityForOp(db, coId, "7000101", ana.id))?.id).toBe(o!.id);
    await expect(createOpportunity(db, toPublic(ana), { companyId: coId, stage: "proposal", nosOp: "7000101", saleTypes: { NN: 10 } })).rejects.toThrow(/Já existe uma oportunidade com a OP 7000101/);
  });

  it("outra OP com uma aberta: pergunta; «alterar» muda a OP; «nova» cria outra", async () => {
    const [open] = await db.insert(opportunities).values({ companyId: coId, ownerId: ana.id, stage: "proposal", nosOp: "7000202" }).returning();
    const err = await opportunityForOp(db, coId, "7000303", ana.id).catch((e) => e);
    expect(err.status).toBe(409);
    expect(err.extra).toEqual({ code: "op_conflict", openOp: "7000202", newOp: "7000303" });
    const changed = await createOpportunity(db, toPublic(ana), { companyId: coId, stage: "proposal", nosOp: "7000303", saleTypes: { NN: 20 }, opChoice: "change" });
    expect(changed.id).toBe(open!.id);
    expect(changed.nosOp).toBe("7000303");
    const fresh = await createOpportunity(db, toPublic(ana), { companyId: coId, stage: "proposal", nosOp: "7000404", saleTypes: { NN: 30 }, opChoice: "new" });
    expect(fresh.id).not.toBe(open!.id);
    const all = await db.select().from(opportunities).where(and(eq(opportunities.companyId, coId), inArray(opportunities.nosOp, ["7000202", "7000303", "7000404"])));
    expect(all.map((x) => x.nosOp).sort()).toEqual(["7000303", "7000404"]);
  });

  it("aberta sem OP fica com a OP indicada (não cria outra)", async () => {
    await db.update(opportunities).set({ stage: "lost" }).where(eq(opportunities.companyId, coId));
    const [o] = await db.insert(opportunities).values({ companyId: coId, ownerId: ana.id, stage: "interest" }).returning();
    const r = await createOpportunity(db, toPublic(ana), { companyId: coId, stage: "proposal", nosOp: "7000505", saleTypes: { NN: 5 } });
    expect(r.id).toBe(o!.id);
    expect(r.nosOp).toBe("7000505");
  });
});
