/** Perfil «Gestor Comercial» (07/12/2026). 14/12/2026: também usa o Ligar, como as comerciais. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { sessions, users } from "../db/schema.js";
import { buildApp } from "../app.js";
import { newToken } from "./crypto.js";

const url = process.env.DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");

describe.skipIf(!url)("Gestor Comercial", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const app = buildApp({ db, encryptionKey: KEY });
  const email = `rua-${String(Date.now()).slice(-6)}@basecom.pt`;
  const { token, hash } = newToken();
  beforeAll(async () => {
    const [u] = await db.insert(users).values({ name: "Rua Teste", email, role: "sales", fieldSales: true, passwordHash: "x", mustChangePassword: false, totpEnabled: true }).returning();
    await db.insert(sessions).values({ tokenHash: hash, userId: u!.id, expiresAt: new Date(Date.now() + 3_600_000) });
  });
  afterAll(async () => {
    await db.execute(sql`delete from sessions where user_id in (select id from users where email = ${email})`);
    await db.execute(sql`delete from audit_log where user_id in (select id from users where email = ${email})`);
    await db.execute(sql`delete from users where email = ${email}`);
    await pool.end();
  });

  it("é Comercial com fieldSales; usa o Ligar e o resto funciona", async () => {
    const auth = { authorization: `Bearer ${token}` };
    expect((await app.inject({ method: "GET", url: "/auth/me", headers: auth })).json().user).toMatchObject({ role: "sales", fieldSales: true });
    expect((await app.inject({ method: "GET", url: "/dialer/my-campaign", headers: auth })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/dialer/next", headers: auth, payload: { campaignId: "00000000-0000-0000-0000-000000000000" } })).statusCode).not.toBe(403);
    expect((await app.inject({ method: "GET", url: "/opportunities", headers: auth })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/agenda/tasks", headers: auth })).statusCode).not.toBe(403);
  });
});
