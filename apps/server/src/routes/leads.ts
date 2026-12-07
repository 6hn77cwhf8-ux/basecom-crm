import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { newCompanySchema } from "../companies/create.js";
import { createApiKey, keyFromHeader, listApiKeys, loadLeads, revokeApiKey } from "../leads/service.js";

/** Carregador de leads: chaves (Administrador) e entrada de empresas novas pela API (cabeçalho X-API-Key). */
export async function leadRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;
  const admin = { preHandler: requireAuth(db, ["admin"]) };
  app.get("/api-keys", admin, async () => ({ keys: await listApiKeys(db) }));
  app.post("/api-keys", admin, async (req) => createApiKey(db, req.user!, z.object({ name: z.string().max(60), dailyLimit: z.number().int().min(1).max(5000) }).parse(req.body)));
  app.delete("/api-keys/:id", admin, async (req) => { await revokeApiKey(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id); return { ok: true }; });

  const lead = newCompanySchema.extend({ kind: z.enum(["NN", "NC", "FC"]).optional() });
  app.post("/leads", async (req) => {
    const key = await keyFromHeader(db, req.headers["x-api-key"]);
    const b = z.object({ leads: z.array(lead).min(1).max(100) }).parse(req.body);
    return loadLeads(db, key, b.leads);
  });
}
