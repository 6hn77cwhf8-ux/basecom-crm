import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { optOutOfEmail, readUnsubscribeToken } from "../email/unsubscribe.js";
import { batchOptions, batchView, batchPreview, setBatchCompanyName, decideBatch, listBatches, prepareBatch } from "../email/batches.js";
import { requireAuth } from "./auth.js";

/** Página pública simples, sem scripts nem pedidos a outros sites. */
function page(reply: FastifyReply, status: number, title: string, body: string) {
  return reply.code(status).type("text/html; charset=utf-8")
    .header("cache-control", "no-store").header("referrer-policy", "no-referrer").header("x-robots-tag", "noindex")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
    .send(`<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · BASECOM</title>` +
      `<body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;padding:0 20px;color:#1f2937">` +
      `<main style="text-align:center;max-width:440px"><p style="margin:0 0 20px;font-weight:700">BASECOM</p><h1 style="margin:0 0 12px;font-size:24px">${title}</h1>${body}</main></body></html>`);
}

/**
 * Cancelamento dos emails de prospeção (público, sem login). Abrir a ligação só pergunta: os antivírus abrem as ligações
 * dos emails sozinhos e cancelariam sem ninguém pedir. O pedido (POST) serve o botão da página e o botão de um clique
 * dos programas de email (RFC 8058), que envia um formulário para o mesmo endereço.
 */
export async function emailRoutes(app: FastifyInstance, opts: { db: Db; encryptionKey: string }) {
  const { db, encryptionKey } = opts;
  const target = (query: unknown) => {
    const q = z.object({ t: z.string().max(2000) }).safeParse(query);
    return q.success ? readUnsubscribeToken(encryptionKey, q.data.t) : null;
  };
  const invalid = (reply: FastifyReply) => page(reply, 400, "Ligação inválida",
    `<p>Esta ligação está incompleta. Abra-a de novo a partir do email ou responda a esse email a pedir para sair.</p>`);

  // O conteúdo do formulário não interessa: quem pede vem na ligação assinada.
  app.addContentTypeParser(["application/x-www-form-urlencoded", "multipart/form-data"], { parseAs: "string", bodyLimit: 10_000 }, (_req, _body, done) => done(null, {}));

  app.get("/cancelar-emails", async (req, reply) => target(req.query)
    ? page(reply, 200, "Deixar de receber emails?",
      `<p>Confirme para a sua empresa deixar de receber emails comerciais da BASECOM.</p><form method="post"><button style="font:inherit;font-weight:700;padding:12px 24px;border:0;border-radius:8px;background:#1f2937;color:#fff;cursor:pointer">Deixar de receber</button></form>`)
    : invalid(reply));

  // 2.ª parte (28/12/2026): lotes de emails para aprovar. Só o Administrador. Nada é enviado.
  const admin = { preHandler: requireAuth(db, ["admin"]) };
  const id = z.object({ id: z.string().uuid() });
  const seq = z.enum(["prospect", "nos_client"]);
  app.get("/email-batches", admin, async () => ({ batches: await listBatches(db) }));
  app.get("/email-batches/options", admin, async (req) => batchOptions(db, z.object({ sequence: seq }).parse(req.query).sequence));
  app.post("/email-batches", admin, async (req) => {
    const b = z.object({ sequence: seq, district: z.string().max(80).nullish(), sector: z.string().max(120).nullish(), quantity: z.number().int().min(1).max(5000) }).parse(req.body);
    return prepareBatch(db, req.user!, b, encryptionKey);
  });
  app.get("/email-batches/:id", admin, async (req) => batchView(db, encryptionKey, id.parse(req.params).id));
  app.post("/email-batches/:id/approve", admin, async (req) => {
    const { configHash } = z.object({ configHash: z.string().max(64) }).parse(req.body ?? {});
    await decideBatch(db, req.user!, id.parse(req.params).id, true, encryptionKey, configHash);
    return batchView(db, encryptionKey, id.parse(req.params).id);
  });
  const item = z.object({ id: z.string().uuid(), companyId: z.string().uuid() });
  app.get("/email-batches/:id/items/:companyId", admin, async (req) => { const p = item.parse(req.params); return batchPreview(db, encryptionKey, p.id, p.companyId); });
  app.put("/email-batches/:id/items/:companyId/name", admin, async (req) => {
    const p = item.parse(req.params);
    const { name } = z.object({ name: z.string().max(160) }).parse(req.body);
    await setBatchCompanyName(db, req.user!, p.id, p.companyId, name);
    return batchView(db, encryptionKey, p.id);
  });
  app.post("/email-batches/:id/reject", admin, async (req) => { await decideBatch(db, req.user!, id.parse(req.params).id, false); return batchView(db, encryptionKey, id.parse(req.params).id); });

  app.post("/cancelar-emails", async (req, reply) => {
    const t = target(req.query);
    if (!t) return invalid(reply);
    await optOutOfEmail(db, t);
    return page(reply, 200, "Pedido registado", `<p>A sua empresa não volta a receber emails comerciais da BASECOM.</p>`);
  });
}
