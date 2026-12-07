import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { commissionsReport, recentCycles } from "../commissions/service.js";

/** Comissões por ciclo (todos os perfis, cada um no seu âmbito; receita NOS só para o Administrador). */
export async function commissionRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;
  app.get("/commissions", { preHandler: requireAuth(db) }, async (req) => {
    const q = z.object({ cycle: z.string().max(10).optional() }).parse(req.query);
    return { ...(await commissionsReport(db, req.user!, q.cycle)), cycles: recentCycles() };
  });
}
