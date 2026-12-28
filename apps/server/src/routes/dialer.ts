import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { assertCanOpenCompany } from "../companies/access.js";
import { AuthError } from "../auth/service.js";
import { auditLog } from "../db/schema.js";
import { closeCallWithoutResult, followUpEntry, companyScriptView, discardCall, skipEntry, completeTask, dialerAssignments, myDialerCampaign, setDialerCampaign, endCall, entryView, myTasks, nextEntry, releaseEntry, saveResult, startCall } from "../dialer/service.js";
import { fieldSalesFor, scheduleFieldMeeting } from "../dialer/meeting.js";

/** Power Dialer, chamadas e Agenda: todos os perfis (cada um sobre o seu trabalho). */
export async function dialerRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;
  const any = { preHandler: requireAuth(db) };
  const id = z.object({ id: z.string().uuid() });
  const day = z.string().date();
  const instant = z.string().datetime({ offset: true });
  const meetingSchema = z.object({ mode: z.enum(["meeting", "call"]), at: instant, address: z.string().trim().max(300), decisor: z.string().trim().max(120), phone: z.string().trim().max(40), kind: z.enum(["NC", "NN", "FC"]), note: z.string().max(2000).optional(), userId: z.string().uuid().optional(),
    status: z.string().trim().max(40).optional(), postalCode: z.string().trim().max(20).optional(), municipality: z.string().trim().max(80).optional(), companyName: z.string().trim().max(200).optional() });

  const admin = { preHandler: requireAuth(db, ["admin"]) };
  // 14/12/2026: o Gestor Comercial também usa o Ligar (igual às comerciais), com «Data futura» em vez de «Recusa».
  const dialer = { preHandler: requireAuth(db) };
  app.get("/dialer/my-campaign", dialer, async (req) => ({ campaignId: await myDialerCampaign(db, req.user!) }));
  app.get("/dialer/assignments", admin, async () => ({ users: await dialerAssignments(db) }));
  app.put("/users/:id/dialer-campaign", admin, async (req) => {
    await setDialerCampaign(db, req.user!, id.parse(req.params).id, z.object({ campaignId: z.string().uuid().nullable() }).parse(req.body).campaignId);
    return { ok: true };
  });
  app.post("/dialer/next", dialer, async (req) => ({ next: await nextEntry(db, req.user!, z.object({ campaignId: z.string().uuid() }).parse(req.body).campaignId) }));
  app.get("/dialer/entries/:id", dialer, async (req) => entryView(db, req.user!, id.parse(req.params).id));
  app.post("/dialer/entries/:id/skip", dialer, async (req) => { await skipEntry(db, req.user!, id.parse(req.params).id, z.object({ reason: z.string().max(500) }).parse(req.body).reason); return { ok: true }; });
  app.post("/dialer/entries/:id/followup", dialer, async (req) => followUpEntry(db, req.user!, id.parse(req.params).id, new Date(z.object({ at: z.string().datetime() }).parse(req.body).at)));
  app.post("/calls/:id/no-result", any, async (req) => {
    const b = z.object({ note: z.string().max(500).optional(), opportunityId: z.string().uuid().optional() }).parse(req.body ?? {});
    await closeCallWithoutResult(db, req.user!, id.parse(req.params).id, b.note, b.opportunityId); return { ok: true };
  });
  app.post("/dialer/entries/:id/release", dialer, async (req) => { await releaseEntry(db, req.user!, id.parse(req.params).id); return { ok: true }; });
  app.post("/calls", any, async (req) => {
    const b = z.object({ companyId: z.string().uuid(), contactId: z.string().uuid().nullable().optional(), entryId: z.string().uuid().nullable().optional(), source: z.enum(["new", "current", "wallet", "ficha", "agenda", "recebida", "retribuir", "cliente", "oportunidade"]), consultedNos: z.boolean().optional(), phone: z.string().max(20).optional() }).parse(req.body);
    return startCall(db, req.user!, b);
  });
  app.post("/calls/:id/end", any, async (req) => endCall(db, req.user!, id.parse(req.params).id));
  // 20 nov: o Ligar ficou parado no 0 sem marcar — regista o estado do ecrã para se perceber a causa.
  app.get("/companies/:id/script-view", any, async (req) => { await assertCanOpenCompany(db, req.user!, id.parse(req.params).id); return companyScriptView(db, req.user!, id.parse(req.params).id); });
  app.post("/dialer/stall", dialer, async (req) => {
    const b = z.object({ reason: z.string().max(80), state: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional() }).parse(req.body);
    await db.insert(auditLog).values({ userId: req.user!.id, action: "dialer_parado", entity: "user", entityId: req.user!.id, details: `${b.reason} · ${JSON.stringify(b.state ?? {})}`.slice(0, 1000) });
    return { ok: true };
  });
  app.post("/calls/:id/discard", any, async (req) => {
    const b = z.object({ keepPhone: z.boolean().optional() }).parse(req.body ?? {});
    await discardCall(db, req.user!, id.parse(req.params).id, { keepPhone: b.keepPhone });
    return { ok: true };
  });
  app.post("/calls/:id/result", any, async (req) => {
    const b = z.object({
      outcomeId: z.string().min(1), reasonId: z.string().optional(), comment: z.string().max(2000).optional(),
      date: z.union([day, z.literal("NS/NR")]).optional(), at: instant.optional(), forMe: z.boolean().optional(), nextAction: z.string().max(300).optional(),
      services: z.string().max(500).optional(), decisorName: z.string().max(120).optional(),
      competitor: z.object({ operator: z.string().max(40).optional(), renewalDate: day.optional(), text: z.string().max(1000).optional() }).optional(),
      walletKind: z.enum(["NC", "FC", "NN"]).optional(),
      opChoice: z.enum(["change", "new"]).optional(),
      newDecisor: z.object({ salutation: z.string().max(20).nullable().optional(), name: z.string().trim().min(2).max(120) }).optional(),
      opCode: z.string().trim().max(20).optional(),
      saleTypes: z.object({ NN: z.number().min(0).max(100000).optional(), FID: z.number().min(0).max(100000).optional(), XSell: z.number().min(0).max(100000).optional(), Upsell: z.number().min(0).max(100000).optional() }).optional(),
      followUp: z.enum(["call", "sms", "email", "whatsapp"]).optional(),
      l2b: z.object({ monthly: z.number().min(0).max(100000).optional(), contractMonths: z.number().int().min(1).max(60).optional(), monthsLeft: z.number().int().min(0).max(60).optional() }).optional(),
      meeting: meetingSchema.optional(),
      futureDate: z.boolean().optional(),
    }).parse(req.body);
    return saveResult(db, req.user!, id.parse(req.params).id, b);
  });
  // 07/12/2026: «Agendar reunião (Gestor Comercial)» em qualquer fase (ficha, chamada, oportunidade, Em cliente).
  app.get("/companies/:id/field-sales", any, async (req) => {
    const companyId = id.parse(req.params).id;
    await assertCanOpenCompany(db, req.user!, companyId);
    return fieldSalesFor(db, companyId);
  });
  app.post("/companies/:id/field-meeting", any, async (req) => {
    const companyId = id.parse(req.params).id;
    await assertCanOpenCompany(db, req.user!, companyId);
    const b = z.object({ meeting: meetingSchema, callId: z.string().uuid().optional() }).parse(req.body);
    return scheduleFieldMeeting(db, req.user!, companyId, b.meeting, b.callId);
  });
  app.get("/tasks", any, async (req) => ({ tasks: await myTasks(db, req.user!) }));
  app.post("/tasks/:id/done", any, async (req) => { await completeTask(db, req.user!, id.parse(req.params).id, "done"); return { ok: true }; });
}
