/** Carteiras escondidas (07/12/2026). Dados inventados. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, companyContacts, incomingCalls, sessions, teamMembers, teams, users } from "../db/schema.js";
import { buildApp } from "../app.js";
import { newToken } from "../auth/crypto.js";

const url = process.env.DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");

describe.skipIf(!url)("Carteiras escondidas", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const app = buildApp({ db, encryptionKey: KEY });
  const tag = String(Date.now()).slice(-6);
  type U = typeof users.$inferSelect;
  const u: Record<"ana" | "bia" | "chefe" | "adm", U> = {} as never;
  const tok: Record<string, string> = {};
  const co: Record<"a" | "b" | "c", { id: string; nif: string }> = {} as never;
  const ids: string[] = [];
  let teamId = "";
  const get = (who: keyof typeof u, path: string) => app.inject({ method: "GET", url: path, headers: { authorization: `Bearer ${tok[who]}` } });

  beforeAll(async () => {
    for (const [k, role] of [["ana", "sales"], ["bia", "sales"], ["chefe", "team_lead"], ["adm", "admin"]] as const) {
      const [x] = await db.insert(users).values({ name: `${k} ${tag}`, email: `${k}-cart${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false, totpEnabled: true }).returning();
      u[k] = x!;
      const t = newToken(); tok[k] = t.token;
      await db.insert(sessions).values({ tokenHash: t.hash, userId: x!.id, expiresAt: new Date(Date.now() + 3_600_000) });
    }
    const [t] = await db.insert(teams).values({ name: `Equipa ${tag}`, leadId: u.chefe.id }).returning();
    teamId = t!.id;
    await db.insert(teamMembers).values({ teamId, userId: u.ana.id });
    for (const [k, owner, n] of [["a", u.ana.id, 1], ["b", u.bia.id, 2], ["c", null, 3]] as const) {
      const nif = `4${tag}${n}0`.slice(0, 9);
      const [c] = await db.insert(companies).values({ nif, name: `Carteira ${tag} ${k}`, nameKey: `carteira ${tag} ${k}`, accountType: "client", ownerId: owner }).returning();
      co[k] = { id: c!.id, nif }; ids.push(c!.id);
    }
    await db.insert(companyContacts).values({ companyId: co.b.id, kind: "phone", value: `91${tag}1`.slice(0, 9) });
  });
  afterAll(async () => {
    await db.delete(companies).where(inArray(companies.id, ids));
    await db.execute(sql`delete from incoming_calls where user_id = ${u.ana.id}::uuid`);
    await db.execute(sql`delete from teams where id = ${teamId}::uuid`);
    const all = Object.values(u).map((x) => x.id);
    await db.execute(sql`delete from sessions where user_id in ${all}`);
    await db.execute(sql`delete from audit_log where user_id in ${all}`);
    await db.delete(users).where(inArray(users.id, all));
    await pool.end();
  });

  const names = async (who: keyof typeof u) => ((await get(who, `/companies?q=Carteira ${tag}`)).json().rows as { name: string }[]).map((r) => r.name.slice(-1)).sort();

  it("lista: Administrador vê tudo; comercial a sua + sem carteira; Chefe a equipa + sem carteira", async () => {
    expect(await names("adm")).toEqual(["a", "b", "c"]);
    expect(await names("ana")).toEqual(["a", "c"]);
    expect(await names("bia")).toEqual(["b", "c"]);
    expect(await names("chefe")).toEqual(["a", "c"]);
  });

  it("ficha de um colega: recusada; pesquisa pelo NIF exato só dá o aviso", async () => {
    const r = await get("ana", `/companies/${co.b.id}`);
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toMatch(/carteira de outro comercial/);
    expect((await get("ana", `/companies/${co.b.id}/opportunities`)).statusCode).toBe(403);
    const s = (await get("ana", `/search?q=${co.b.nif}`)).json().results;
    expect(s).toEqual([expect.objectContaining({ foreign: true, owner: null, municipality: null })]);
    expect(s[0].name).not.toContain(tag);
    expect((await get("adm", `/companies/${co.b.id}`)).statusCode).toBe(200);
    expect((await get("chefe", `/companies/${co.a.id}`)).statusCode).toBe(200);
  });

  it("se a empresa do colega lhe ligou, pode ver tudo", async () => {
    await db.insert(incomingCalls).values({ userId: u.ana.id, number: `91${tag}1`.slice(0, 9) });
    expect((await get("ana", `/companies/${co.b.id}`)).statusCode).toBe(200);
    expect((await get("bia", `/companies/${co.a.id}`)).statusCode).toBe(403);
  });

  it("viu uma vez, vê sempre; e pode submeter o pedido ao Chefe de Equipa", async () => {
    await db.delete(incomingCalls).where(sql`${incomingCalls.userId} = ${u.ana.id}::uuid`);
    expect((await get("ana", `/companies/${co.b.id}`)).statusCode).toBe(200);
    const post = (path: string, body: unknown) => app.inject({ method: "POST", url: path, headers: { authorization: `Bearer ${tok.ana}` }, payload: body as object });
    expect((await post(`/companies/${co.b.id}/submit-to-lead`, { text: "ok" })).statusCode).toBe(400);
    const r = await post(`/companies/${co.b.id}/submit-to-lead`, { text: "Cliente quer mudar o tarifário das 3 linhas" });
    expect(r.statusCode).toBe(200);
    const n = await db.execute(sql`select text from notifications where kind = 'wallet_request' and company_id = ${co.b.id}::uuid`);
    expect(n.rows.length).toBeGreaterThan(0);
    expect((await get("bia", `/companies/${co.a.id}`)).statusCode).toBe(403);
  });
});
