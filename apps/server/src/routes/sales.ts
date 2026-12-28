import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { LINE_STATES } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { getSetting } from "../settings.js";
import { eq } from "drizzle-orm";
import { opportunities } from "../db/schema.js";
import { AuthError } from "../auth/service.js";
import { canSee } from "../teams/service.js";
import { listProcessRecords, nosProcessesXlsx, processRecord } from "../sales/nos-process-records.js";
import { changeLineState, deleteSaleLine, lineHistory, listBackofficeFeedback, listPendencies, listSaleLines, openPendency, registerFromWin, registerSale, resolvePendency, saleForOpportunity, setCommissionCycle, setSaleServices } from "../sales/service.js";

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
  const services = z.record(z.string().max(10), z.number().int().min(0).max(999));
  /** 14/12: ganhas antigas sem venda — regista com os valores do Ganha e os serviços indicados. */
  app.post("/opportunities/:id/sale/auto", any, async (req) => {
    const oppId = id.parse(req.params).id;
    const sale = await saleForOpportunity(db, req.user!, oppId);
    if (sale) throw new AuthError(409, "Esta venda já está registada.");
    const o = await db.query.opportunities.findFirst({ where: eq(opportunities.id, oppId) });
    if (!o || !(o.ownerId === req.user!.id || o.closedBy === req.user!.id || (req.user!.role !== "sales" && (await canSee(db, req.user!, o.ownerId))))) throw new AuthError(404, "Oportunidade não encontrada.");
    const saleId = await db.transaction((tx) => registerFromWin(tx as unknown as Db, req.user!.id, oppId, z.object({ services }).parse(req.body).services));
    if (!saleId) throw new AuthError(409, "A oportunidade não tem valores do Ganha.");
    return { id: saleId };
  });
  app.put("/sales/:id/services", any, async (req) => setSaleServices(db, req.user!, id.parse(req.params).id, z.object({ services }).parse(req.body).services));
  app.get("/sales", any, async (req) => {
    const q = z.object({ state: z.enum(LINE_STATES).optional(), ownerId: z.string().uuid().optional(), q: z.string().max(80).optional(), companyId: z.string().uuid().optional() }).parse(req.query);
    return listSaleLines(db, req.user!, q);
  });
  const procFilter = z.object({ q: z.string().max(80).optional(), state: z.enum(["concluded", "in_progress", "pending", "cancelled"]).optional(), crm: z.enum(["with", "without"]).optional(),
    saleCycle: z.string().max(10).optional(), activationCycle: z.string().max(10).optional(), kind: z.enum(["NN", "XSell", "Upsell", "FID"]).optional(), ownerId: z.string().uuid().optional(),
    minValue: z.coerce.number().min(0).optional(), maxValue: z.coerce.number().min(0).optional() });
  app.get("/nos-processes", any, async (req) => listProcessRecords(db, req.user!, procFilter.parse(req.query)));
  // 23/12/2026: exportar a lista (com os filtros) para Excel, um negócio por linha.
  app.get("/nos-processes.xlsx", any, async (req, reply) => reply.header("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    .header("content-disposition", 'attachment; filename="Processos NOS.xlsx"').send(await nosProcessesXlsx(db, req.user!, procFilter.parse(req.query))));
  app.get("/nos-processes/:process", any, async (req) => processRecord(db, req.user!, z.object({ process: z.string().trim().min(1).max(40) }).parse(req.params).process));
  app.get("/sale-lines/:id", any, async (req) => lineHistory(db, req.user!, id.parse(req.params).id));
  app.post("/sale-lines/:id/state", any, async (req) => {
    const b = z.object({ to: z.enum(LINE_STATES), reason: z.string().max(80).nullable().optional(), note: z.string().max(500).nullable().optional(), activatedOn: z.string().date().nullable().optional() }).parse(req.body);
    return changeLineState(db, req.user!, id.parse(req.params).id, b.to, b);
  });
  app.post("/sale-lines/:id/cycle", any, async (req) => {
    const b = z.object({ cycle: z.string().max(10).nullable(), note: z.string().max(500) }).parse(req.body);
    return setCommissionCycle(db, req.user!, id.parse(req.params).id, b.cycle, b.note);
  });
  app.delete("/sale-lines/:id", any, async (req) => deleteSaleLine(db, req.user!, id.parse(req.params).id, z.object({ reason: z.string().trim().min(1).max(500) }).parse(req.body).reason));
  app.post("/sale-lines/:id/pendencies", any, async (req) => {
    const b = z.object({ typeId: z.string().min(1).max(40), detail: z.string().max(500).nullable().optional(), extState: z.string().max(4).nullable().optional(), extNetwork: z.string().max(40).nullable().optional() }).parse(req.body);
    return openPendency(db, req.user!, id.parse(req.params).id, b);
  });
  app.get("/backoffice-feedback", any, async (req) => ({ feedback: await listBackofficeFeedback(db, req.user!, z.object({ scope: z.enum(["sales", "pendencies"]).optional(), lineId: z.string().uuid().optional(), companyId: z.string().uuid().optional() }).parse(req.query)) }));
  app.get("/pendencies", any, async (req) => ({ pendencies: await listPendencies(db, req.user!, z.object({ status: z.enum(["open", "resolved"]).optional(), companyId: z.string().uuid().optional() }).parse(req.query)) }));
  app.post("/pendencies/:id/resolve", any, async (req) => resolvePendency(db, req.user!, id.parse(req.params).id, z.object({ resolution: z.string().max(500) }).parse(req.body).resolution));
}
