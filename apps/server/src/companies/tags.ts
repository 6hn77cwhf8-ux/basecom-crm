import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { auditLog, companies, companyNotes } from "../db/schema.js";
import { AuthError } from "../auth/service.js";
import { getSetting, tagNames } from "../settings.js";
import type { PublicUser } from "../auth/service.js";

/** Compara tags sem ligar a maiúsculas nem a espaços a mais («Empresa Nova » = «empresa nova»). */
export const tagKey = (t: string) => t.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-PT");
/** As tags de «list» que estão em «wanted» (sem ligar a maiúsculas). */
export function matchTags(list: string[], wanted: string[]) {
  const w = new Set(wanted.map(tagKey));
  return list.filter((t) => w.has(tagKey(t)));
}

/**
 * Tira tags da ficha (03 dez) e lembra-se delas em «tagsRemoved»: uma importação nova não as volta a pôr.
 * Fica a nota no histórico («{prefixo} (MJ, Empresa nova) · {motivo}»). Devolve as tags que saíram.
 */
export async function removeTags(db: Db, userId: string | null, companyId: string, which: string[], text: (had: string) => string) {
  if (!which.length) return [];
  const co = await db.query.companies.findFirst({ where: eq(companies.id, companyId), columns: { tags: true, tagsRemoved: true } });
  if (!co) return [];
  const had = matchTags(co.tags, which);
  if (!had.length) return [];
  await db.update(companies).set({
    tags: co.tags.filter((t) => !had.includes(t)),
    tagsRemoved: [...new Set([...co.tagsRemoved, ...had])].sort(),
    updatedAt: new Date(),
  }).where(eq(companies.id, companyId));
  await db.insert(companyNotes).values({ companyId, kind: "note", userId, text: text(had.join(", ")) });
  return had;
}

/** Venda (03 dez): a empresa sai do circuito das campanhas — as tags de campanha e as prioritárias saem da ficha. */
export async function dropCampaignTagsOnSale(db: Db, userId: string, companyId: string) {
  const cfg = await getSetting(db, "tags");
  const all = [...new Set([...tagNames(cfg), ...(cfg.priorityTags ?? [])])];
  return removeTags(db, userId, companyId, all, (had) => `Tags de campanha retiradas (${had}) · Venda`);
}

/**
 * O Administrador muda as tags na ficha (03 dez). Uma tag que ele volta a pôr deixa de estar protegida contra a
 * importação; uma que ele tira passa a estar. Fica nota no histórico e na auditoria.
 */
export async function setCompanyTags(db: Db, user: PublicUser, companyId: string, wanted: string[]) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador muda as tags.");
  const co = await db.query.companies.findFirst({ where: eq(companies.id, companyId), columns: { tags: true, tagsRemoved: true } });
  if (!co) throw new AuthError(404, "Empresa não encontrada.");
  const next = [...new Set(wanted.map((t) => t.trim()).filter(Boolean))].sort();
  const added = next.filter((t) => !co.tags.includes(t));
  const removed = co.tags.filter((t) => !next.includes(t));
  if (!added.length && !removed.length) return { ok: true };
  await db.update(companies).set({
    tags: next,
    tagsRemoved: [...new Set([...co.tagsRemoved.filter((t) => !added.includes(t)), ...removed])].sort(),
    updatedAt: new Date(),
  }).where(eq(companies.id, companyId));
  const parts = [added.length ? `acrescentadas: ${added.join(", ")}` : "", removed.length ? `retiradas: ${removed.join(", ")}` : ""].filter(Boolean).join(" · ");
  await db.insert(companyNotes).values({ companyId, kind: "note", userId: user.id, text: `Tags alteradas pelo Administrador (${parts})` });
  await db.insert(auditLog).values({ userId: user.id, action: "tags_alteradas", entity: "company", entityId: companyId, details: parts });
  return { ok: true };
}
