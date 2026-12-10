import { afterAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies } from "../db/schema.js";
import { listCompanies } from "./service.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Empresas: vários concelhos e filtros por intervalo (10/12/2026)", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const d = `Distrito F${tag}`;
  const ids: string[] = [];
  afterAll(async () => { await db.delete(companies).where(inArray(companies.id, ids)); await pool.end(); });

  it("filtra por qualquer um dos concelhos/tags e por intervalos de L2B, fidelização, constituição e faturação", async () => {
    const mk = async (i: number, o: Partial<typeof companies.$inferInsert>) => {
      const [c] = await db.insert(companies).values({ nif: `8${tag}${i}0`, name: `Filtro ${tag} ${i}`, nameKey: `filtro ${tag} ${i}`, accountType: "prospect", district: d, ...o }).returning();
      ids.push(c!.id);
    };
    await mk(1, { municipality: "Aveiro", l2bMonthly: "40", loyaltyEnd: "2027-03-01", tags: ["A"], operator: "MEO", size: "PME" });
    await mk(2, { municipality: "Ílhavo", l2bMonthly: "150", loyaltyEnd: "2028-01-01", tags: ["B"], foundedOn: "2025-06-01", annualRevenue: "2000000" });
    await mk(3, { municipality: "Ovar", l2bMonthly: "300", tags: ["C"], operator: "Vodafone" });
    const names = async (f: Parameters<typeof listCompanies>[1]) => (await listCompanies(db, { district: [d], ...f })).rows.map((r) => (r as { name: string }).name).sort();
    expect(await names({ municipality: ["Aveiro", "Ílhavo"] })).toEqual([`Filtro ${tag} 1`, `Filtro ${tag} 2`]);
    expect(await names({ tag: ["A", "C"] })).toEqual([`Filtro ${tag} 1`, `Filtro ${tag} 3`]);
    expect(await names({ l2bMin: 100, l2bMax: 200 })).toEqual([`Filtro ${tag} 2`]);
    expect(await names({ loyaltyTo: "2027-12-31" })).toEqual([`Filtro ${tag} 1`]);
    expect(await names({ foundedFrom: "2025-01-01", revenueMin: 1_000_000 })).toEqual([`Filtro ${tag} 2`]);
    expect(await names({ operator: ["MEO", "Vodafone"], size: ["PME"] })).toEqual([`Filtro ${tag} 1`]);
  });
});
