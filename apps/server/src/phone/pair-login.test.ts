import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { users } from "../db/schema.js";
import { hashPassword } from "../auth/service.js";
import { encrypt } from "../auth/crypto.js";
import { currentTotp, newTotpSecret } from "../auth/totp.js";
import { deviceFromToken, pairWithLogin } from "./service.js";

const url = process.env.DATABASE_URL;
const key = process.env.ENCRYPTION_KEY ?? "";

describe.skipIf(!url || !key)("11 dez: emparelhar o telemóvel com email + palavra-passe + 2FA", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const email = `rita-pl${tag}@basecom.pt`;
  const secret = newTotpSecret();
  let id = "";
  beforeAll(async () => {
    const [u] = await db.insert(users).values({ name: `Rita ${tag}`, email, role: "sales", passwordHash: await hashPassword("Ensaio-123456"), mustChangePassword: false, totpEnabled: true, totpSecretEnc: encrypt(secret, key) }).returning();
    id = u!.id;
  });
  afterAll(async () => {
    for (const t of ["devices", "auth_challenges", "sessions", "audit_log"]) await db.execute(sql`delete from ${sql.identifier(t)} where user_id = ${id}::uuid`);
    await db.delete(users).where(eq(users.id, id));
    await pool.end();
  });

  it("palavra-passe errada ou código errado não emparelha; certo emparelha sem abrir sessão no CRM", async () => {
    await expect(pairWithLogin(db, key, email, "errada", currentTotp(secret, email), "OPPO")).rejects.toThrow();
    const wrongCode = currentTotp(secret, email) === "000000" ? "111111" : "000000";
    await expect(pairWithLogin(db, key, email, "Ensaio-123456", wrongCode, "OPPO")).rejects.toThrow(/Código incorreto/);
    const p = await pairWithLogin(db, key, email, "Ensaio-123456", currentTotp(secret, email), "OPPO CPH2695");
    expect(p.userName).toBe(`Rita ${tag}`);
    expect((await deviceFromToken(db, p.token)).userId).toBe(id);
    const s = await db.execute(sql`select count(*)::int n from sessions where user_id = ${id}::uuid`);
    expect((s.rows[0] as { n: number }).n).toBe(0);
  });
});
