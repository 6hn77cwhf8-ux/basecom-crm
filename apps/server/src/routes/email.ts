import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { optOutOfEmail, readUnsubscribeToken } from "../email/unsubscribe.js";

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

  app.post("/cancelar-emails", async (req, reply) => {
    const t = target(req.query);
    if (!t) return invalid(reply);
    await optOutOfEmail(db, t);
    return page(reply, 200, "Pedido registado", `<p>A sua empresa não volta a receber emails comerciais da BASECOM.</p>`);
  });
}
