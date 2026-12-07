import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { apiKeys, companies, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createApiKey, keyFromHeader, listApiKeys, loadLeads, revokeApiKey } from "./service.js";

const url = process.env.DATABASE_URL;
/** NIF válido a partir de 8 algarismos (dígito de controlo). */
function validNif(base8: string) {
  const d = base8.split("").map(Number);
  const s = d.reduce((a, x, i) => a + x * (9 - i), 0);
  const c = 11 - (s % 11);
  return base8 + (c >= 10 ? 0 : c);
}

describe.skipIf(!url)("Carregador de leads", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  let adm: typeof users.$inferSelect;
  beforeAll(async () => {
    [adm] = await db.insert(users).values({ name: `adm ${tag}`, email: `adm-l${tag}@basecom.pt`, role: "admin", passwordHash: "x", mustChangePassword: false }).returning() as [typeof users.$inferSelect];
  });
  afterAll(async () => {
    await db.delete(companies).where(sql`sources like ${`Carregador de leads · PC ${tag}%`}`);
    await db.execute(sql`delete from audit_log where user_id = ${adm.id}::uuid`);
    await db.delete(apiKeys).where(eq(apiKeys.createdBy, adm.id));
    await db.delete(users).where(inArray(users.id, [adm.id]));
    await pool.end();
  });

  it("chave vista uma vez; cria empresas, recusa duplicados e erros um a um; limite diário; desativar", async () => {
    const { key, id } = await createApiKey(db, toPublic(adm), { name: `PC ${tag}`, dailyLimit: 2 });
    expect(key.startsWith("bcl_")).toBe(true);
    await expect(keyFromHeader(db, "bcl_errada")).rejects.toThrow(/inválida/);
    const k = await keyFromHeader(db, key);
    const n1 = validNif(`5${tag}7`), n2 = validNif(`5${tag}8`), n3 = validNif(`5${tag}9`);
    const r = await loadLeads(db, k, [
      { nif: n1, name: `Lead A ${tag}`, phones: ["912345671"], sector: "Restauração", tags: ["Empresa nova"] },
      { nif: "123456788", name: "NIF mau" },
      { nif: n1, name: "Repetida" },
      { nif: n2, name: `Lead B ${tag}` },
      { nif: n3, name: `Lead C ${tag}` },
    ]);
    expect(r.results.map((x) => x.status)).toEqual(["created", "error", "exists", "created", "error"]);
    expect(r.results[4]!.message).toMatch(/Limite diário/);
    const c = (await db.query.companies.findFirst({ where: eq(companies.nif, n1) }))!;
    expect(c).toMatchObject({ accountType: "prospect", ownerId: null, sector: "Restauração", sources: `Carregador de leads · PC ${tag}` });
    expect((await listApiKeys(db)).find((x) => x.id === id)).toMatchObject({ today: 2, total: 2 });
    await revokeApiKey(db, toPublic(adm), id);
    await expect(keyFromHeader(db, key)).rejects.toThrow(/desativada/);
  });
});
