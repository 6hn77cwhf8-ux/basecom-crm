/** 16/12/2026: faturação do ciclo no painel do Administrador (vendida e ativa). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { cycleFromIndex } from "@basecom/shared";
import { createDb } from "../db/client.js";
import { companies, opportunities, saleLines, sales, users } from "../db/schema.js";
import { cycleBilling } from "./service.js";

const url = process.env.DATABASE_URL;
const C = cycleFromIndex(5 * 13 + 6); // C07/2031: longe do presente, só para este teste
const inside = new Date(C.start.getTime() + 3 * 86_400_000 + 12 * 3_600_000);
const before = new Date(C.start.getTime() - 2 * 86_400_000);

describe.skipIf(!url)("Faturação do ciclo", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const ids: string[] = [];
  let uid = "";
  let n = 0;
  async function sale(createdAt: Date, lines: { kind: string; monthly: number; value: number; state: string; cycle?: string }[]) {
    const [c] = await db.insert(companies).values({ nif: `3${tag}${String(++n).padStart(2, "0")}`, name: `Fat ${tag} ${n}`, nameKey: `fat ${tag} ${n}`, accountType: "prospect" }).returning();
    ids.push(c!.id);
    const [o] = await db.insert(opportunities).values({ companyId: c!.id, ownerId: uid, stage: "won" }).returning();
    const [s] = await db.insert(sales).values({ opportunityId: o!.id, companyId: c!.id, ownerId: uid, walletKind: "NC", createdBy: uid, createdAt }).returning();
    await db.insert(saleLines).values(lines.map((l) => ({ saleId: s!.id, kind: l.kind, productId: "x", productName: "X", monthly: String(l.monthly), contractMonths: 24, value: String(l.value), state: l.state, cycle: l.cycle ?? null })));
  }
  beforeAll(async () => {
    const [u] = await db.insert(users).values({ name: `Fat ${tag}`, email: `fat-${tag}@basecom.pt`, role: "sales", passwordHash: "x", mustChangePassword: false }).returning();
    uid = u!.id;
    // Venda do ciclo com duas linhas (FID + XSell): uma já ativa neste ciclo, outra em ativação.
    await sale(inside, [{ kind: "FID", monthly: 100, value: 40, state: "active", cycle: C.label }, { kind: "XSell", monthly: 50.5, value: 20.5, state: "activating" }]);
    // Venda do ciclo cancelada: não conta.
    await sale(inside, [{ kind: "NN", monthly: 300, value: 300, state: "cancelled" }]);
    // Venda do ciclo anterior, ativada neste ciclo: conta só na ativa.
    await sale(before, [{ kind: "NN", monthly: 80, value: 80, state: "active", cycle: C.label }]);
  });
  afterAll(async () => {
    await db.delete(companies).where(inArray(companies.id, ids));
    await db.delete(users).where(inArray(users.id, [uid]));
    await pool.end();
  });

  it("vendida = registada no ciclo (sem canceladas); ativa = ativada no ciclo", async () => {
    const b = await cycleBilling(db, inside);
    expect(b.cycle).toBe(C.label);
    expect(b.sold).toEqual({ sales: 1, lines: 2, monthly: 150.5, value: 60.5 });
    expect(b.active).toEqual({ sales: 2, lines: 2, monthly: 180, value: 120 });
  });
});
