import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { LINE_STATES } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { getSetting } from "../settings.js";
import { changeLineState, deleteSaleLine, lineHistory, listPendencies, listSaleLines, openPendency, registerSale, resolvePendency, saleForOpportunity } from "../sales/service.js";

const money = z.number().min(0).max(100_000);
const lineSchema = z.object({
  kind: z.enum(["NN", "FID", "XSell", "Upsell"]),
  productId: z.string().min(1).max(40),
  option: z.string().max(30).nullable().optional(),
  quantity: z.number().int().min(1).max(999),
  monthly: money,
  previousMonthly: money.nullable().optional(),
  contractMonths: z.union([z.literal(24), z.literal(36)]),
  monthsLeft: z.number().int().min(0).max(60).nullable().optional(),
});

/** Vendas (Arranque B): registar a venda, Vendas e ativações, estados das linhas e pendências. */
export async function salesRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;
  const any = { preHandler: requireAuth(db) };
  const id = z.object({ id: z.string().uuid() });
  /** Listas das vendas para os ecrãs (todos os perfis): produtos, motivos, tipos de pendência, Rede de Exteriores. */
  app.get("/sales/catalog", any, async () => ({ catalog: await getSetting(db, "sales") }));
  app.get("/opportunities/:id/sale", any, async (req) => ({ sale: await saleForOpportunity(db, req.user!, id.parse(req.params).id) }));
  app.post("/opportunities/:id/sale", any, async (req) => registerSale(db, req.user!, id.parse(req.params).id, z.object({ lines: z.array(lineSchema).min(1).max(30) }).parse(req.body).lines));
  app.get("/sales", any, async (req) => {
    const q = z.object({ state: z.enum(LINE_STATES).optional(), ownerId: z.string().uuid().optional(), q: z.string().max(80).optional(), companyId: z.string().uuid().optional() }).parse(req.query);
    return listSaleLines(db, req.user!, q);
  });
  app.get("/sale-lines/:id", any, async (req) => lineHistory(db, req.user!, id.parse(req.params).id));
  app.post("/sale-lines/:id/state", any, async (req) => {
    const b = z.object({ to: z.enum(LINE_STATES), reason: z.string().max(80).nullable().optional(), note: z.string().max(500).nullable().optional(), activatedOn: z.string().date().nullable().optional() }).parse(req.body);
    return changeLineState(db, req.user!, id.parse(req.params).id, b.to, b);
  });
  app.delete("/sale-lines/:id", any, async (req) => deleteSaleLine(db, req.user!, id.parse(req.params).id, z.object({ reason: z.string().trim().min(1).max(500) }).parse(req.body).reason));
  app.post("/sale-lines/:id/pendencies", any, async (req) => {
    const b = z.object({ typeId: z.string().min(1).max(40), detail: z.string().max(500).nullable().optional(), extState: z.string().max(4).nullable().optional(), extNetwork: z.string().max(40).nullable().optional() }).parse(req.body);
    return openPendency(db, req.user!, id.parse(req.params).id, b);
  });
  app.get("/pendencies", any, async (req) => ({ pendencies: await listPendencies(db, req.user!, z.object({ status: z.enum(["open", "resolved"]).optional(), companyId: z.string().uuid().optional() }).parse(req.query)) }));
  app.post("/pendencies/:id/resolve", any, async (req) => resolvePendency(db, req.user!, id.parse(req.params).id, z.object({ resolution: z.string().max(500) }).parse(req.body).resolution));
}
