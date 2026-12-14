import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { assertCanOpenCompany } from "../companies/access.js";
import { createMeeting, createMeetingByNif, listMeetings, lookupNif, meetingLose, meetingOpportunity, meetingProposal, meetingReschedule, meetingWin, updateMeeting } from "../meetings/service.js";
import { getSetting } from "../settings.js";
import { AuthError } from "../auth/service.js";
import { l2bSchema } from "./opportunities.js";

/** Painel de marcações (10/12/2026): calendário, marcar pelo NIF e editar (estado, data, comercial, dados). */
export async function meetingRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;
  const any = { preHandler: requireAuth(db, ["admin", "team_lead", "sales"]) };
  const instant = z.string().datetime({ offset: true });
  const body = z.object({
    mode: z.enum(["meeting", "call"]), at: instant, status: z.string().trim().min(1).max(40), kind: z.enum(["NC", "NN", "FC"]),
    companyName: z.string().trim().max(200).optional(), decisor: z.string().trim().max(120), phone: z.string().trim().max(40),
    address: z.string().trim().max(300), postalCode: z.string().trim().max(20).optional(), municipality: z.string().trim().max(80).optional(),
    note: z.string().max(2000).optional(), userId: z.string().uuid().optional(),
  });
  app.get("/meetings", any, async (req) => {
    const q = z.object({ from: instant, to: instant }).parse(req.query);
    return { meetings: await listMeetings(db, req.user!, q.from, q.to), statuses: (await getSetting(db, "meetings")).statuses };
  });
  // 14/12/2026: empresa da carteira de um colega — a pesquisa pelo NIF não mostra os dados (como a ficha).
  app.get("/meetings/nif/:nif", any, async (req) => {
    const r = await lookupNif(db, z.object({ nif: z.string().max(20) }).parse(req.params).nif);
    if (r.found) await assertCanOpenCompany(db, req.user!, r.company.id);
    return r;
  });
  app.post("/meetings", any, async (req) => {
    const b = body.extend({ companyId: z.string().uuid().optional(), nif: z.string().max(20).optional(), callId: z.string().uuid().optional() }).parse(req.body);
    if (!b.companyId) {
      if (!b.nif) throw new AuthError(400, "Escreva o NIF.");
      return createMeetingByNif(db, req.user!, b.nif, b, b.callId);
    }
    await assertCanOpenCompany(db, req.user!, b.companyId);
    return createMeeting(db, req.user!, b.companyId, b, b.callId);
  });
  // 14/12/2026: seguimento da reunião — Proposta, Ganha, Perdida, Reagendar.
  const mid = z.object({ id: z.string().uuid() });
  const money = z.number().min(0).max(100_000).optional();
  const types = z.object({ NN: money, FID: money, XSell: money, Upsell: money });
  const l2b = l2bSchema;
  app.get("/meetings/:id/opportunity", any, async (req) => meetingOpportunity(db, req.user!, mid.parse(req.params).id));
  app.post("/meetings/:id/proposal", any, async (req) => meetingProposal(db, req.user!, mid.parse(req.params).id,
    z.object({ nosOp: z.string().trim().max(20), saleTypes: types, note: z.string().max(2000).optional() }).parse(req.body)));
  app.post("/meetings/:id/win", any, async (req) => meetingWin(db, req.user!, mid.parse(req.params).id,
    z.object({ soldTypes: types, nosOp: z.string().trim().max(20).optional(), l2b, services: z.record(z.string().max(10), z.number().int().min(0).max(999)).nullable().optional() }).parse(req.body)));
  app.post("/meetings/:id/lose", any, async (req) => meetingLose(db, req.user!, mid.parse(req.params).id,
    z.object({ reasonId: z.string().min(1).max(60), comment: z.string().max(2000).optional(), operator: z.string().max(40).optional(), date: z.union([z.string().date(), z.literal("NS/NR")]).optional(), l2b }).parse(req.body)));
  app.post("/meetings/:id/reschedule", any, async (req) => meetingReschedule(db, req.user!, mid.parse(req.params).id,
    z.object({ at: instant, note: z.string().max(2000) }).parse(req.body)));
  app.patch("/meetings/:id", any, async (req) => updateMeeting(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, body.parse(req.body)));
}
