import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { commissionSnapshots, companies, opportunities, saleLines, sales, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { commissionsReport, cycleStatus } from "./service.js";

const url = process.env.DATABASE_URL;
const CYCLE = "C05/2031"; // ciclo longe do presente, só para este teste

describe.skipIf(!url)("Comissões por ciclo", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  type U = typeof users.$inferSelect;
  let ana: U, bia: U, adm: U, gil: U;
  const ids: string[] = [];
  let n = 0;
  async function line(owner: U, kind: string, value: number, wallet = "NC", state = "active") {
    const [c] = await db.insert(companies).values({ nif: `4${tag}${String(++n).padStart(2, "0")}`, name: `Com ${tag} ${n}`, nameKey: `com ${tag} ${n}`, accountType: "prospect" }).returning();
    ids.push(c!.id);
    const [o] = await db.insert(opportunities).values({ companyId: c!.id, ownerId: owner.id, stage: "won" }).returning();
    const [s] = await db.insert(sales).values({ opportunityId: o!.id, companyId: c!.id, ownerId: owner.id, walletKind: wallet, createdBy: owner.id }).returning();
    await db.insert(saleLines).values({ saleId: s!.id, kind, productId: "x", productName: "X", monthly: String(value), contractMonths: 24, value: String(value), state, cycle: state === "active" ? CYCLE : null });
  }
  beforeAll(async () => {
    const mk = (nm: string, role: "sales" | "admin") => db.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-c${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    ana = await mk("ana", "sales"); bia = await mk("bia", "sales"); adm = await mk("adm", "admin");
    gil = await db.insert(users).values({ name: `gil ${tag}`, email: `gil-c${tag}@basecom.pt`, role: "sales", passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    await line(gil, "NN", 450); await line(gil, "XSell", 100);
    // Perfil «Top» do plano para a Ana; a Bia fica abaixo da RAA.
    await line(ana, "NN", 600); await line(ana, "XSell", 400); await line(ana, "FID", 1300); await line(ana, "Upsell", 50);
    await line(bia, "NN", 80); await line(bia, "XSell", 160); await line(bia, "FID", 2400);
  });
  afterAll(async () => {
    await db.delete(commissionSnapshots).where(eq(commissionSnapshots.cycle, CYCLE));
    await db.delete(companies).where(inArray(companies.id, ids));
    await db.delete(users).where(inArray(users.id, [ana.id, bia.id, adm.id, gil.id]));
    await pool.end();
  });

  it("calcula pelo plano; cada um vê o seu; receita NOS só para o Administrador", async () => {
    const all = await commissionsReport(db, toPublic(adm), CYCLE);
    const a = all.people.find((p) => p.userId === ana.id)!;
    const b = all.people.find((p) => p.userId === bia.id)!;
    // Receita NOS (plano oficial 2027, por escalões): NN da empresa no ciclo = 450 + 600 + 80 = 1.130 € → 3.º escalão
    // (NN ×9 · XSell ×6 · FID ×1,5 · Upsell ×2,5) em todo o ciclo: 600×9 + 400×6 + 1300×1,5 + 50×2,5 = 9.875 €.
    expect(a).toMatchObject({ points: 6125, total: 1887.5, nosRevenue: 9875 });
    expect(all.nos).toMatchObject({ tier: 3, plan: "C1/2027", companyNN: 1130 });
    expect(b).toMatchObject({ points: 3360, base: 400, penalized: true, total: 200 });
    const mine = await commissionsReport(db, toPublic(ana), CYCLE);
    expect(mine.people.map((p) => p.userId)).toEqual([ana.id]);
    expect("nosRevenue" in mine.people[0]!).toBe(false);
    expect(mine.showRevenue).toBe(false);
  });

  it("16 dez: as vendas do Administrador não entram nas comissões (não recebe comissão)", async () => {
    await line(adm, "NN", 5000); // daria o escalão máximo e o campeão de NIFs
    await line(adm, "NN", 300, "NC", "sold");
    const all = await commissionsReport(db, toPublic(adm), CYCLE);
    expect(all.people.some((p) => p.userId === adm.id)).toBe(false);
    expect(all.champion).not.toBe(adm.id);
    expect(all.people.find((p) => p.userId === ana.id)).toMatchObject({ points: 6125, total: 1887.5 });
  });

  it("12 dez: Previsão = Ativas + Vendida/Em ativação, só no ciclo em curso; a Confirmada não muda", async () => {
    const inCycle = new Date(`${cycleStatus(CYCLE).start}T12:00:00Z`);
    expect((await commissionsReport(db, toPublic(bia), CYCLE)).forecast).toBeNull(); // ciclo que não é o atual
    await line(bia, "NN", 200, "NC", "sold");
    await line(bia, "XSell", 100, "NC", "not_activated"); // não ativada: não entra
    const rep = await commissionsReport(db, toPublic(bia), CYCLE, inCycle);
    const b = rep.people.find((p) => p.userId === bia.id)!;
    expect(b).toMatchObject({ points: 3360, penalized: true, total: 200 });
    // 3360 + 200 × 6 = 4560 pontos → escalão de 4.500 (1.150 €); RAA 440 € já não penaliza.
    expect(b.forecast).toMatchObject({ pendingLines: 1, pendingValue: 200, points: 4560, penalized: false, total: 1150 });
  });

  it("15 dez: o Gestor Comercial usa o plano do vendedor de rua", async () => {
    // Só Gestor Comercial durante este teste: outro Gestor Comercial ativo muda a sugestão de reunião nos testes do Power Dialer.
    await db.update(users).set({ fieldSales: true }).where(eq(users.id, gil.id));
    try {
    const all = await commissionsReport(db, toPublic(adm), CYCLE);
    // NN 450 × 6 + XSell 100 × 4 = 3.100 pontos → escalão de 3.000 (350 €); 450 € de NN ≥ 400 € → inteira.
    expect(all.people.find((p) => p.userId === gil.id)).toMatchObject({ field: true, points: 3100, penalized: false, total: 350 });
    expect(all.fieldPlan.tiers.at(-1)).toEqual([6000, 2200]);
    expect((await commissionsReport(db, toPublic(gil), CYCLE)).myPlan).toBe("field");
    expect((await commissionsReport(db, toPublic(ana), CYCLE)).myPlan).toBe("phone");
    expect(all.myPlan).toBeNull(); // o Administrador não vê plano
    } finally { await db.update(users).set({ fieldSales: false }).where(eq(users.id, gil.id)); }
  });

  it("estado: estimado, provisório até N+60, apurado", () => {
    expect(cycleStatus("C13/2026", new Date("2026-12-07T12:00:00Z"))).toMatchObject({ status: "estimated", start: "2026-12-07", end: "2027-01-03", payOn: "2027-03-04" });
    expect(cycleStatus("C12/2026", new Date("2026-12-07T12:00:00Z")).status).toBe("provisional");
    expect(cycleStatus("C01/2026", new Date("2026-12-07T12:00:00Z")).status).toBe("final");
  });
  it("16 dez: o ciclo apurado (depois de N+60) congela — linhas novas ou alteradas depois já não mudam a comissão", async () => {
    const later = new Date(new Date(cycleStatus(CYCLE).payOn).getTime() + 5 * 86400_000);
    const first = await commissionsReport(db, toPublic(adm), CYCLE, later);
    expect(first.status).toBe("final");
    expect(first.frozenAt).toBeTruthy();
    const before = first.people.find((p) => p.userId === bia.id)!;
    await line(bia, "NN", 900); // ativação tardia, já depois de apurado
    const again = await commissionsReport(db, toPublic(adm), CYCLE, later);
    expect(again.people.find((p) => p.userId === bia.id)).toMatchObject({ points: before.points, total: before.total });
    // Antes de apurado (provisório) a mesma consulta ainda contaria a linha nova.
    await db.delete(commissionSnapshots).where(eq(commissionSnapshots.cycle, CYCLE));
    const prov = await commissionsReport(db, toPublic(adm), CYCLE, new Date(new Date(cycleStatus(CYCLE).payOn).getTime() - 5 * 86400_000));
    expect(prov.status).toBe("provisional");
    expect(prov.frozenAt).toBeNull();
    expect(prov.people.find((p) => p.userId === bia.id)!.points).toBeGreaterThan(before.points);
  });
});
