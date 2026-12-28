import { eq, inArray, or } from "drizzle-orm";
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

/**
 * Regista o pedido e marca «Não contactar por email» a empresa da ligação e todas as que usam o mesmo endereço.
 * Repetir o pedido não faz nada de novo.
 */
export async function optOutOfEmail(db: Db, t: Target) {
  await db.transaction(async (tx) => {
    await tx.insert(emailOptOuts).values(t).onConflictDoNothing();
    await markOptedOut(tx, [t], "Pediu para não receber mais emails (ligação de cancelamento). Marcada «Não contactar por email».", "Ligação de cancelamento");
  });
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Marca as empresas destes pedidos (pelo NIF ou pelo endereço): «Não contactar por email», sequência parada,
 * nota no histórico (uma vez por empresa) e registo na auditoria. Usada pelo cancelamento e pela importação.
 */
export async function markOptedOut(tx: Tx, targets: Target[], note: string, why: string) {
  if (!targets.length) return;
  const nifs = [...new Set(targets.map((x) => x.nif))], emails = [...new Set(targets.map((x) => x.email))];
  const byEmail = tx.select({ id: emailProspects.companyId }).from(emailProspects).where(inArray(emailProspects.email, emails));
  const found = await tx.select({ id: companies.id, doNotEmail: companies.doNotEmail }).from(companies)
    .where(or(inArray(companies.nif, nifs), inArray(companies.id, byEmail))).for("update");
  if (!found.length) return;
  await tx.update(emailProspects).set({ state: "opted_out", updatedAt: new Date() }).where(inArray(emailProspects.companyId, found.map((c) => c.id)));
  const fresh = found.filter((c) => !c.doNotEmail).map((c) => c.id);
  if (!fresh.length) return;
  await tx.update(companies).set({ doNotEmail: true, updatedAt: new Date() }).where(inArray(companies.id, fresh));
  await tx.insert(companyNotes).values(fresh.map((companyId) => ({ companyId, kind: "note", text: note })));
  await tx.insert(auditLog).values(fresh.map((entityId) => ({ action: "nao_contactar_email_marcado", entity: "company", entityId, details: why })));
}
