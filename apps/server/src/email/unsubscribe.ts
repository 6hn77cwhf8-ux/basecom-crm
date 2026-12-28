import { eq } from "drizzle-orm";
import { decrypt, encrypt } from "../auth/crypto.js";
import type { Db } from "../db/client.js";
import { auditLog, companies, companyNotes, emailOptOuts, emailProspects } from "../db/schema.js";

/** Marca que distingue estas ligações de qualquer outro texto cifrado com a mesma chave. */
const PURPOSE = "cancelar-emails";
type Target = { nif: string; email: string };

/**
 * Ligação de cancelamento de um email: cifrada e autenticada com a chave do servidor (AES-256-GCM), por isso
 * não se consegue alterar nem inventar, e não mostra o NIF nem o endereço. Não expira.
 */
export function unsubscribePath(keyB64: string, t: Target): string {
  const token = encrypt(JSON.stringify([PURPOSE, t.nif, t.email.trim().toLowerCase()]), keyB64);
  return `/cancelar-emails?t=${token.split(".").map((p) => Buffer.from(p, "base64").toString("base64url")).join(".")}`;
}

/** Devolve a empresa e o endereço da ligação, ou null se não foi este servidor que a fez. */
export function readUnsubscribeToken(keyB64: string, token: string): Target | null {
  try {
    const plain = decrypt(token.split(".").map((p) => Buffer.from(p, "base64url").toString("base64")).join("."), keyB64);
    const v = JSON.parse(plain) as unknown;
    if (!Array.isArray(v) || v[0] !== PURPOSE || typeof v[1] !== "string" || typeof v[2] !== "string") return null;
    return { nif: v[1], email: v[2] };
  } catch { return null; }
}

/** Regista o pedido e marca a empresa «Não contactar por email». Repetir o pedido não faz nada de novo. */
export async function optOutOfEmail(db: Db, t: Target) {
  await db.transaction(async (tx) => {
    await tx.insert(emailOptOuts).values(t).onConflictDoNothing();
    const [co] = await tx.select({ id: companies.id, doNotEmail: companies.doNotEmail }).from(companies).where(eq(companies.nif, t.nif)).for("update");
    if (!co) return;
    await tx.update(emailProspects).set({ state: "opted_out", updatedAt: new Date() }).where(eq(emailProspects.companyId, co.id));
    if (co.doNotEmail) return;
    await tx.update(companies).set({ doNotEmail: true, updatedAt: new Date() }).where(eq(companies.id, co.id));
    await tx.insert(companyNotes).values({ companyId: co.id, kind: "note", text: "Pediu para não receber mais emails (ligação de cancelamento). Marcada «Não contactar por email»." });
    await tx.insert(auditLog).values({ action: "nao_contactar_email_marcado", entity: "company", entityId: co.id, details: "Ligação de cancelamento" });
  });
}
