import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { auditLog } from "../db/schema.js";
import { requireAuth } from "./auth.js";
import { verifyStepUp } from "../auth/service.js";
import { callsReport, opportunitiesReport, productionReport, reportXlsx } from "../reports/service.js";

/** Relatórios (16/12/2026): Administrador e Chefe de Equipa; exportar só o Administrador, com 2FA e auditoria. */
export async function reportRoutes(app: FastifyInstance, opts: { db: Db; encryptionKey: string }) {
  const { db, encryptionKey } = opts;
  const leads = { preHandler: requireAuth(db, ["admin", "team_lead"]) };
  const admin = { preHandler: requireAuth(db, ["admin"]) };
  const filter = z.object({
    from: z.string().date(), to: z.string().date(), userId: z.string().uuid().optional(), campaignId: z.string().uuid().optional(),
  }).refine((f) => f.to >= f.from && (new Date(f.to).getTime() - new Date(f.from).getTime()) / 86_400_000 <= 400, "Escolha um período até 13 meses.");
  app.get("/reports/calls", leads, async (req) => callsReport(db, req.user!, filter.parse(req.query)));
  app.get("/reports/opportunities", leads, async (req) => opportunitiesReport(db, req.user!, filter.parse(req.query)));
  app.get("/reports/production", leads, async (req) => {
    const q = z.object({ cycle: z.string().regex(/^C\d{1,2}\/\d{4}$/), userId: z.string().uuid().optional() }).parse(req.query);
    return productionReport(db, req.user!, q.cycle, q.userId);
  });
  app.get("/reports/:kind/export", admin, async (req, reply) => {
    const { kind } = z.object({ kind: z.enum(["calls", "opportunities", "production"]) }).parse(req.params);
    const q = req.query as Record<string, string>;
    await verifyStepUp(db, encryptionKey, req.user!.id, String(req.headers["x-code"] ?? ""), "relatorio_exportado");
    const f = kind === "production"
      ? { from: "2026-01-01", to: "2026-01-01", cycle: z.string().regex(/^C\d{1,2}\/\d{4}$/).parse(q.cycle), userId: q.userId || undefined }
      : filter.parse(q);
    const buf = await reportXlsx(db, req.user!, kind, f);
    const label = { calls: "Resultados de chamadas", opportunities: "Oportunidades", production: "Produção por ciclo" }[kind];
    await db.insert(auditLog).values({ userId: req.user!.id, action: "relatorio_exportado", entity: "report", entityId: kind, details: `${label} · ${"cycle" in f ? f.cycle : `${f.from} a ${f.to}`}` });
    reply.header("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    reply.header("content-disposition", `attachment; filename="relatorio_${kind}.xlsx"`);
    return reply.send(buf);
  });
}
