import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, companyContacts } from "../db/schema.js";
import { phonesToDial } from "./phones.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("02 dez: telemóveis primeiro", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  afterAll(async () => { await pool.end(); });

  it("liga primeiro para o telemóvel, mesmo com um fixo principal; o fixo só quando o telemóvel deixa de ser válido", async () => {
    const [co] = await db.insert(companies).values({ nif: `8${tag}01`, name: `Telemóveis ${tag}`, nameKey: `telemoveis ${tag}`, accountType: "prospect" }).returning();
    await db.insert(companyContacts).values({ companyId: co!.id, kind: "phone", value: "220000099", phoneType: "landline", isPrimary: true });
    const [mob] = await db.insert(companyContacts).values({ companyId: co!.id, kind: "phone", value: "912000099", phoneType: "mobile", isPrimary: false }).returning();
    expect((await phonesToDial(db, co!.id))[0]!.value).toBe("912000099");
    // Telemóvel em «Não atende permanentemente» (ou incorreto): passa ao fixo.
    await db.update(companyContacts).set({ status: "exhausted" }).where(eq(companyContacts.id, mob!.id));
    expect((await phonesToDial(db, co!.id))[0]!.value).toBe("220000099");
    await db.update(companyContacts).set({ status: "incorrect" }).where(eq(companyContacts.id, mob!.id));
    expect((await phonesToDial(db, co!.id))[0]!.value).toBe("220000099");
  });
});
