import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { assertCanOpenCompany } from "../companies/access.js";
import { createMeeting, createMeetingByNif, listMeetings, lookupNif, updateMeeting } from "../meetings/service.js";
import { getSetting } from "../settings.js";
import { AuthError } from "../auth/service.js";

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
  app.patch("/meetings/:id", any, async (req) => updateMeeting(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, body.parse(req.body)));
}
