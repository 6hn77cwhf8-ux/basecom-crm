import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { getSetting } from "../settings.js";
import { assertCanOpenCompany } from "../companies/access.js";
import { createTicket, getTicket, listTickets, ticketCounts, TICKET_STATES, updateTicket } from "../tickets/service.js";

/** Solicitações (16/12/2026). */
export async function ticketRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;
  const any = { preHandler: requireAuth(db) };
  const id = z.object({ id: z.string().uuid() });
  const day = z.string().date().nullable().optional();
  app.get("/tickets", any, async (req) => {
    const q = z.object({ state: z.enum(TICKET_STATES).optional(), type: z.string().max(40).optional(), q: z.string().max(80).optional(), open: z.enum(["1"]).optional(), companyId: z.string().uuid().optional() }).parse(req.query);
    let rows = await listTickets(db, req.user!, { ...q, open: !!q.open });
    if (q.companyId) rows = rows.filter((r) => r.companyId === q.companyId);
    return { tickets: rows, counts: await ticketCounts(db, req.user!), types: (await getSetting(db, "tickets")).types };
  });
  app.get("/tickets/types", any, async () => ({ types: (await getSetting(db, "tickets")).types }));
  app.get("/tickets/:id", any, async (req) => getTicket(db, req.user!, id.parse(req.params).id));
  app.post("/tickets", any, async (req, reply) => {
    const b = z.object({ companyId: z.string().uuid(), type: z.string().min(1).max(40), description: z.string().max(2000), nosRef: z.string().max(60).optional(), expectedOn: z.string().date().optional(), nextAction: z.string().max(300).optional() }).parse(req.body);
    await assertCanOpenCompany(db, req.user!, b.companyId);
    reply.code(201);
    return createTicket(db, req.user!, b);
  });
  app.patch("/tickets/:id", any, async (req) => {
    const b = z.object({ state: z.enum(TICKET_STATES).optional(), note: z.string().max(2000).optional(), nosRef: z.string().max(60).nullable().optional(), expectedOn: day, nextAction: z.string().max(300).nullable().optional(), resolution: z.string().max(2000).optional() }).parse(req.body);
    return updateTicket(db, req.user!, id.parse(req.params).id, { ...b, expectedOn: b.expectedOn });
  });
}
