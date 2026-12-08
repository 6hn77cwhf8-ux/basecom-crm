/** Perfil «Carregador de leads» (07/12/2026): entra sem 2FA e só pode criar empresas novas. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { users } from "../db/schema.js";
import { buildApp } from "../app.js";
import { hashPassword } from "./service.js";

const url = process.env.DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");
function validNif(base8: string) {
  const d = base8.split("").map(Number);
  const c = 11 - (d.reduce((a, x, i) => a + x * (9 - i), 0) % 11);
  return base8 + (c >= 10 ? 0 : c);
}

describe.skipIf(!url)("Carregador de leads", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const app = buildApp({ db, encryptionKey: KEY });
  const tag = String(Date.now()).slice(-6);
  const email = `leads-${tag}@basecom.pt`;
  const nif = validNif(`5${tag}6`);
  beforeAll(async () => {
    await db.insert(users).values({ name: "PC das leads", email, role: "lead_loader", passwordHash: await hashPassword("Correta-123"), mustChangePassword: false });
  });
  afterAll(async () => {
    await db.execute(sql`delete from companies where nif = ${nif}`);
    for (const t of ["sessions", "audit_log", "company_notes"]) await db.execute(sql.raw(`delete from ${t} where user_id in (select id from users where email = '${email}')`));
    await db.execute(sql`delete from users where email = ${email}`);
    await pool.end();
  });

  it("entra sem 2FA; cria empresas; tudo o resto é recusado; não recebe a ficha", async () => {
    const r = await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "Correta-123" } });
    expect(r.json().step).toBe("done");
    const auth = { authorization: `Bearer ${r.json().token}` };
    const created = await app.inject({ method: "POST", url: "/companies", headers: auth, payload: { nif, name: `Lead ${tag}`, kind: "NN", phones: ["912345678"] } });
    expect(created.json()).toEqual({ existed: false });
    expect((await app.inject({ method: "POST", url: "/companies", headers: auth, payload: { nif, name: "Outra", kind: "NN" } })).json()).toEqual({ existed: true });
    for (const u of ["/companies", "/companies/options", "/call-log", "/sales", "/commissions", "/me/badges", "/opportunities", "/catalogs"]) {
      const x = await app.inject({ method: "GET", url: u, headers: auth });
      expect([u, x.statusCode]).toEqual([u, 403]);
    }
    const tags = await app.inject({ method: "GET", url: "/companies/new-tags", headers: auth });
    expect(tags.statusCode).toBe(200);
    expect(Object.keys(tags.json())).toEqual(["tags"]);
    // Também as tags que já existem nas empresas (como no ecrã do Administrador).
    await db.execute(sql`update companies set tags = array[${`TagLead${tag}`}::text] where nif = ${nif}`);
    expect((await app.inject({ method: "GET", url: "/companies/new-tags", headers: auth })).json().tags).toContain(`TagLead${tag}`);
    expect((await app.inject({ method: "GET", url: "/auth/me", headers: auth })).json().user.role).toBe("lead_loader");
  });
});
