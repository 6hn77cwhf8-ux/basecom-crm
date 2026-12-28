import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { verifyStepUp } from "../auth/service.js";
import { deleteCompanies } from "../companies/wallet.js";
import { importNosProcesses } from "../sales/nos-import.js";
import { importEmailProspects } from "../email/import.js";
import { importLeads } from "../imports/leads.js";
import { importNosRun, listNosClaims, listNosRunCb, listNosRuns, nosClaimsXlsx, revertNosRun, updateNosClaim } from "../sales/run-import.js";
import { commitBase, discardBatch, listBatchRows, listBatches, previewBase, revertBatch, uploadBase } from "../imports/base.js";

const MAX_FILE = 40 * 1024 * 1024;

/** Importação de ficheiros: só o Administrador; gravar e anular pedem o código 2FA. */
export async function importRoutes(app: FastifyInstance, opts: { db: Db; encryptionKey: string }) {
  const { db, encryptionKey } = opts;
  const admin = { preHandler: requireAuth(db, ["admin"]) };
  const id = z.object({ id: z.string().uuid() });
  const code = z.object({ code: z.string().min(6).max(8) });

  // O ficheiro chega tal como está (sem conversões); o nome vem num cabeçalho.
  app.addContentTypeParser("application/octet-stream", { parseAs: "buffer", bodyLimit: MAX_FILE }, (_req, body, done) => done(null, body));

  // 08/12/2026: «Carregar Excel» do Carregador de leads — o mesmo ficheiro, só empresas novas, sem carteira, logo no Ligar.
  app.post("/imports/leads", { preHandler: requireAuth(db, ["lead_loader"]), bodyLimit: MAX_FILE }, async (req) => {
    const name = decodeURIComponent(String(req.headers["x-file-name"] ?? "ficheiro.xlsx")).slice(0, 200);
    return importLeads(db, req.user!.id, name, req.body as Buffer);
  });

  app.get("/imports", admin, async () => ({ batches: await listBatches(db) }));

  app.post("/imports/base", { ...admin, bodyLimit: MAX_FILE }, async (req) => {
    const name = decodeURIComponent(String(req.headers["x-file-name"] ?? "ficheiro.xlsx")).slice(0, 200);
    return uploadBase(db, req.user!.id, name, req.body as Buffer);
  });

  // Ficheiro de processos da NOS (07/12/2026): atualiza pendentes e negócios concluídos das vendas que já estão no CRM.
  // Sem «apply» só mostra o que mudaria; para gravar pede o código 2FA.
  app.post("/imports/nos-processes", { ...admin, bodyLimit: MAX_FILE }, async (req) => {
    const q = z.object({ apply: z.enum(["1"]).optional() }).parse(req.query);
    if (q.apply) await verifyStepUp(db, encryptionKey, req.user!.id, code.parse({ code: String(req.headers["x-code"] ?? "") }).code, "importacao_processos_nos");
    return importNosProcesses(db, req.user!, req.body as Buffer, !!q.apply);
  });

  // Prospeção por email (28/12/2026): sem «apply» só mostra; gravar pede o código 2FA. Só o Administrador.
  app.post("/imports/email-prospects", { ...admin, bodyLimit: MAX_FILE }, async (req) => {
    const q = z.object({ apply: z.enum(["1"]).optional() }).parse(req.query);
    const name = decodeURIComponent(String(req.headers["x-file-name"] ?? "prospecao.csv")).slice(0, 200);
    if (q.apply) await verifyStepUp(db, encryptionKey, req.user!.id, code.parse({ code: String(req.headers["x-code"] ?? "") }).code, "importacao_prospecao_email");
    return importEmailProspects(db, req.user!, name, req.body as Buffer, !!q.apply);
  });

  // RUN / CB da NOS (09/12/2026): sem «apply» só mostra; gravar e anular pedem o código 2FA. Só o Administrador.
  app.post("/imports/nos-run", { ...admin, bodyLimit: MAX_FILE }, async (req) => {
    const q = z.object({ apply: z.enum(["1"]).optional(), cycle: z.string().max(20).optional() }).parse(req.query);
    const name = decodeURIComponent(String(req.headers["x-file-name"] ?? "RUN.xlsx")).slice(0, 200);
    if (q.apply) await verifyStepUp(db, encryptionKey, req.user!.id, code.parse({ code: String(req.headers["x-code"] ?? "") }).code, "importacao_run");
    return importNosRun(db, req.user!, name, req.body as Buffer, !!q.apply, q.cycle);
  });
  app.get("/nos-claims", admin, async () => ({ claims: await listNosClaims(db) }));
  app.get("/nos-claims.xlsx", admin, async (_req, reply) => reply.header("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").header("content-disposition", 'attachment; filename="CB a reclamar.xlsx"').send(await nosClaimsXlsx(db)));
  app.post("/nos-claims/:id", admin, async (req) => {
    const b = z.object({ status: z.enum(["open", "resolved"]), note: z.string().max(500).nullable().optional() }).parse(req.body);
    return updateNosClaim(db, req.user!, id.parse(req.params).id, b.status, b.note?.trim() || null);
  });
  app.get("/nos-runs", admin, async () => ({ runs: await listNosRuns(db) }));
  app.get("/nos-runs/:id/cb", admin, async (req) => ({ cb: await listNosRunCb(db, id.parse(req.params).id) }));
  app.post("/nos-runs/:id/revert", admin, async (req) => {
    await verifyStepUp(db, encryptionKey, req.user!.id, code.parse(req.body).code, "anular_run");
    return revertNosRun(db, req.user!, id.parse(req.params).id);
  });

  app.post("/imports/:id/preview", admin, async (req) => {
    const b = z.object({
      sheets: z.record(z.string(), z.enum(["import", "review", "skip"])),
      mapping: z.record(z.string(), z.string()),
      limit: z.number().int().min(1).max(100000).nullable(),
    }).parse(req.body);
    return previewBase(db, req.user!.id, id.parse(req.params).id, b);
  });

  app.get("/imports/:id/rows", admin, async (req) => {
    const q = z.object({ result: z.string().optional(), search: z.string().max(100).optional(), offset: z.coerce.number().int().min(0).optional(), limit: z.coerce.number().int().min(1).max(500).optional() }).parse(req.query);
    return listBatchRows(db, id.parse(req.params).id, q);
  });

  app.post("/imports/:id/commit", admin, async (req) => {
    await verifyStepUp(db, encryptionKey, req.user!.id, code.parse(req.body).code, "importacao");
    return commitBase(db, req.user!.id, id.parse(req.params).id);
  });

  app.post("/imports/:id/revert", admin, async (req) => {
    await verifyStepUp(db, encryptionKey, req.user!.id, code.parse(req.body).code, "anular_lote");
    return revertBatch(db, req.user!.id, id.parse(req.params).id);
  });

  app.post("/imports/:id/discard", admin, async (req) => { await discardBatch(db, req.user!.id, id.parse(req.params).id); return { ok: true }; });
  // Apagar empresas (uma ou em massa): Administrador, justificação e código 2FA.
  app.post("/companies/delete", admin, async (req) => {
    const b = z.object({ ids: z.array(z.string().uuid()).min(1).max(30000), reason: z.string().max(500), code: z.string().min(6).max(8) }).parse(req.body);
    await verifyStepUp(db, encryptionKey, req.user!.id, b.code, "apagar_empresas");
    return deleteCompanies(db, req.user!, b.ids, b.reason);
  });
}
