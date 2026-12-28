import Fastify from "fastify";
import { salesRoutes } from "./routes/sales.js";
import { commissionRoutes } from "./routes/commissions.js";
import cors from "@fastify/cors";
import { z } from "zod";
import { AuthError } from "./auth/service.js";
import type { Db } from "./db/client.js";
import { healthRoutes } from "./routes/health.js";
import { authRoutes } from "./routes/auth.js";
import { adminRoutes } from "./routes/admin.js";
import { setupRoutes } from "./routes/setup.js";
import { importRoutes } from "./routes/imports.js";
import { companyRoutes } from "./routes/companies.js";
import { campaignRoutes } from "./routes/campaigns.js";
import { meetingRoutes } from "./routes/meetings.js";
import { dialerRoutes } from "./routes/dialer.js";
import { agendaRoutes } from "./routes/agenda.js";
import { opportunityRoutes } from "./routes/opportunities.js";
import { walletRoutes } from "./routes/wallet.js";
import { notificationRoutes } from "./routes/notifications.js";
import { teamRoutes } from "./routes/teams.js";
import { phoneRoutes } from "./routes/phone.js";
import { reportRoutes } from "./routes/reports.js";
import { ticketRoutes } from "./routes/tickets.js";
import { timeRoutes } from "./routes/time.js";
import { messageRoutes } from "./routes/messages.js";
import { emailRoutes } from "./routes/email.js";
import { staticRoutes } from "./routes/static.js";

export function buildApp(deps: { db: Db; encryptionKey: string; logger?: boolean }) {
  const app = Fastify({ logger: deps.logger ?? false });
  // Erros com mensagens em português; detalhes técnicos só no registo do servidor.
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AuthError) return reply.code(err.status).send({ ...(err.extra ?? {}), error: err.message });
    if (err instanceof z.ZodError) return reply.code(400).send({ error: "Dados em falta ou inválidos." });
    app.log.error(err);
    return reply.code(500).send({ error: "Ocorreu um erro. Tente novamente." });
  });
  // Pedidos sem conteúdo com «application/json» (ex.: «Sair») são aceites como objeto vazio, em vez de erro.
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    const text = String(body ?? "").trim();
    if (!text) return done(null, {});
    try { done(null, JSON.parse(text)); } catch { const e = new Error("JSON inválido") as Error & { statusCode: number }; e.statusCode = 400; done(e, undefined); }
  });
  // A aplicação usa token (não cookies); o servidor aceita pedidos da aplicação de computador.
  app.register(cors, { origin: true, methods: ["GET", "POST", "PUT", "PATCH", "DELETE"] });
  app.register(healthRoutes, { db: deps.db });
  app.register(authRoutes, { db: deps.db, encryptionKey: deps.encryptionKey });
  app.register(adminRoutes, { db: deps.db });
  app.register(setupRoutes, { db: deps.db, encryptionKey: deps.encryptionKey });
  app.register(importRoutes, { db: deps.db, encryptionKey: deps.encryptionKey });
  app.register(companyRoutes, { db: deps.db });
  app.register(campaignRoutes, { db: deps.db });
  app.register(meetingRoutes, { db: deps.db });
  app.register(dialerRoutes, { db: deps.db });
  app.register(agendaRoutes, { db: deps.db });
  app.register(opportunityRoutes, { db: deps.db });
  app.register(walletRoutes, { db: deps.db });
  app.register(notificationRoutes, { db: deps.db });
  app.register(teamRoutes, { db: deps.db });
  app.register(phoneRoutes, { db: deps.db, encryptionKey: deps.encryptionKey });
  app.register(reportRoutes, { db: deps.db, encryptionKey: deps.encryptionKey });
  app.register(ticketRoutes, { db: deps.db });
  app.register(timeRoutes, { db: deps.db });
  app.register(messageRoutes, { db: deps.db });
  app.register(salesRoutes, { db: deps.db });
  app.register(commissionRoutes, { db: deps.db });
  app.register(emailRoutes, { db: deps.db, encryptionKey: deps.encryptionKey });
  app.register(staticRoutes, { appDir: process.env.APP_DIR ?? new URL("../public", import.meta.url).pathname, filesDir: process.env.FILES_DIR ?? "/files" });
  return app;
}
