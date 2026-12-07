import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gte, isNull, like, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "../db/client.js";
import { apiKeys, auditLog, users } from "../db/schema.js";
import { AuthError, toPublic, type PublicUser } from "../auth/service.js";
import { createCompany, type newCompanySchema } from "../companies/create.js";

/**
 * Carregador de leads (07/12/2026): um computador com AI envia empresas novas pela API, com uma chave
 * criada pelo Administrador em Configurações. As empresas entram como na janela «Nova empresa»:
 * sem carteira e sem campanha, com as mesmas validações (NIF, duplicados, telefones, email).
 * Decisão do Leonardo: não há aprovação prévia.
 */
const hash = (key: string) => createHash("sha256").update(key).digest("hex");
export const LEAD_SOURCE = "Carregador de leads";

export async function createApiKey(db: Db, admin: PublicUser, input: { name: string; dailyLimit: number }) {
  const name = input.name.trim();
  if (name.length < 2) throw new AuthError(400, "Dê um nome à chave (ex.: PC das leads).");
  const key = `bcl_${randomBytes(32).toString("base64url")}`;
  const [row] = await db.insert(apiKeys).values({ name, keyHash: hash(key), prefix: key.slice(0, 10), dailyLimit: input.dailyLimit, createdBy: admin.id }).returning();
  await db.insert(auditLog).values({ userId: admin.id, action: "chave_api_criada", entity: "api_key", entityId: row!.id, details: `${name} · ${input.dailyLimit}/dia` });
  // A chave só é devolvida agora: o CRM guarda apenas o resumo.
  return { id: row!.id, key };
}

export async function revokeApiKey(db: Db, admin: PublicUser, id: string) {
  const [row] = await db.update(apiKeys).set({ revokedAt: new Date() }).where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt))).returning();
  if (!row) throw new AuthError(404, "Chave não encontrada ou já desativada.");
  await db.insert(auditLog).values({ userId: admin.id, action: "chave_api_desativada", entity: "api_key", entityId: id, details: row.name });
}

async function createdSince(db: Db, keyId: string, since: Date) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(auditLog)
    .where(and(eq(auditLog.action, "lead_criada"), like(auditLog.details, `${keyId}%`), gte(auditLog.at, since)));
  return r?.n ?? 0;
}

const startOfDay = (now: Date) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d; };

export async function listApiKeys(db: Db, now = new Date()) {
  const rows = await db.select({ k: apiKeys, by: users.name }).from(apiKeys).innerJoin(users, eq(users.id, apiKeys.createdBy)).orderBy(desc(apiKeys.createdAt));
  return Promise.all(rows.map(async ({ k, by }) => ({
    id: k.id, name: k.name, prefix: k.prefix, dailyLimit: k.dailyLimit, createdBy: by, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, revokedAt: k.revokedAt,
    today: await createdSince(db, k.id, startOfDay(now)), total: await createdSince(db, k.id, new Date(0)),
  })));
}

/** A chave do pedido (cabeçalho X-API-Key). */
export async function keyFromHeader(db: Db, header: string | string[] | undefined) {
  const key = Array.isArray(header) ? header[0] : header;
  if (!key || !key.startsWith("bcl_")) throw new AuthError(401, "Falta a chave do Carregador de leads (cabeçalho X-API-Key).");
  const row = await db.query.apiKeys.findFirst({ where: eq(apiKeys.keyHash, hash(key.trim())) });
  if (!row || row.revokedAt) throw new AuthError(401, "Chave inválida ou desativada.");
  return row;
}

export type LeadInput = Omit<z.infer<typeof newCompanySchema>, "kind"> & { kind?: "NN" | "NC" | "FC" };
export type LeadResult = { nif: string; name: string; status: "created" | "exists" | "error"; id?: string; message?: string };

export async function loadLeads(db: Db, key: typeof apiKeys.$inferSelect, leads: LeadInput[], now = new Date()) {
  const owner = await db.query.users.findFirst({ where: eq(users.id, key.createdBy) });
  if (!owner?.active) throw new AuthError(403, "Quem criou esta chave já não está ativo: peça uma chave nova ao Administrador.");
  const by: PublicUser = { ...toPublic(owner), name: `${key.name} (${LEAD_SOURCE.toLowerCase()})` };
  let left = key.dailyLimit - (await createdSince(db, key.id, startOfDay(now)));
  const results: LeadResult[] = [];
  for (const lead of leads) {
    const base = { nif: lead.nif, name: lead.name };
    if (left <= 0) { results.push({ ...base, status: "error", message: `Limite diário de ${key.dailyLimit} empresas novas atingido.` }); continue; }
    try {
      const r = await createCompany(db, by, { ...lead, kind: lead.kind ?? "NN", source: `${LEAD_SOURCE} · ${key.name}` });
      if (r.existed) results.push({ ...base, status: "exists", id: r.id, message: "Este NIF já está no CRM." });
      else {
        left--;
        await db.insert(auditLog).values({ userId: key.createdBy, action: "lead_criada", entity: "company", entityId: r.id, details: `${key.id} · ${lead.nif} · ${lead.name}` });
        results.push({ ...base, status: "created", id: r.id });
      }
    } catch (e) {
      results.push({ ...base, status: "error", message: e instanceof Error ? e.message : "Erro" });
    }
  }
  await db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, key.id));
  return {
    created: results.filter((r) => r.status === "created").length,
    exists: results.filter((r) => r.status === "exists").length,
    errors: results.filter((r) => r.status === "error").length,
    remainingToday: Math.max(0, left), results,
  };
}
