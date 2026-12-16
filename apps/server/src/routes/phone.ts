import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { heartbeat } from "../time/service.js";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { deviceAgenda, deviceCallTask, deviceCancelTask, deviceCloseTask, deviceRescheduleTask, deviceCreateMeeting, deviceMeetingForm, deviceNif } from "../phone/device-agenda.js";
import { callLog, commandStatus, queueAnswer, callStatus, createPairingCode, deviceEvent, deviceFromToken, latestIncoming, missedCount, myDevice, nextCommand, pairDevice, pairWithLogin, queueMute, receivedList, unpairDevice } from "../phone/service.js";

/** Telefonia: rotas do CRM (sessão do utilizador) e da app Android (token do telemóvel, cabeçalho «Authorization: Device …»). */
export async function phoneRoutes(app: FastifyInstance, opts: { db: Db; encryptionKey: string }) {
  const { db, encryptionKey } = opts;
  const any = { preHandler: requireAuth(db) };
  const deviceToken = (req: FastifyRequest) => String(req.headers.authorization ?? "").replace(/^Device\s+/i, "") || undefined;

  // CRM
  app.post("/devices/pair-code", any, async (req) => createPairingCode(db, req.user!));
  app.get("/devices/me", any, async (req) => ({ device: await myDevice(db, req.user!.id) }));
  app.delete("/devices/me", any, async (req) => { await unpairDevice(db, req.user!); return { ok: true }; });
  app.get("/calls/:id/status", any, async (req) => callStatus(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id));
  app.get("/phone/incoming", any, async (req) => ({ incoming: await latestIncoming(db, req.user!) }));
  app.get("/phone/received", any, async (req) => ({ calls: await receivedList(db, req.user!) }));
  app.get("/call-log", any, async (req) => {
    const q = z.object({ days: z.coerce.number().int().min(1).max(60).optional(), ownerId: z.string().uuid().optional() }).parse(req.query);
    return { calls: await callLog(db, req.user!, q) };
  });
  app.get("/phone/missed-count", any, async (req) => ({ n: await missedCount(db, req.user!.id) }));
  app.post("/phone/answer", any, async (req) => queueAnswer(db, req.user!.id));
  app.get("/phone/command/:id", any, async (req) => commandStatus(db, req.user!.id, z.object({ id: z.string().uuid() }).parse(req.params).id));
  app.post("/phone/mute", any, async (req) => queueMute(db, req.user!.id, z.object({ on: z.boolean() }).parse(req.body).on));

  // App Android
  app.post("/device/pair", async (req) => {
    const b = z.object({ code: z.string().regex(/^\d{6}$/), model: z.string().max(80).optional() }).parse(req.body);
    return pairDevice(db, b.code, b.model);
  });
  // 11/12/2026: alternativa ao código — email, palavra-passe e código 2FA.
  app.post("/device/login", async (req) => {
    const b = z.object({ email: z.string().email(), password: z.string().min(1), code: z.string().regex(/^\d{6}$/), model: z.string().max(80).optional() }).parse(req.body);
    return pairWithLogin(db, encryptionKey, b.email, b.password, b.code, b.model);
  });
  app.get("/device/next", async (req) => {
    const d = await deviceFromToken(db, deviceToken(req));
    return { command: await nextCommand(db, d.id) };
  });
  app.post("/device/events", async (req) => {
    const d = await deviceFromToken(db, deviceToken(req));
    const ev = z.discriminatedUnion("type", [
      z.object({ type: z.literal("outgoing_ended"), callId: z.string().uuid(), endedAt: z.string().datetime({ offset: true }), durationSeconds: z.number().int().min(0).max(86400) }),
      z.object({ type: z.literal("incoming_ringing"), number: z.string().max(40), at: z.string().datetime({ offset: true }) }),
      z.object({ type: z.literal("command_result"), commandId: z.string().uuid(), result: z.enum(["done", "failed"]), error: z.string().max(300).optional() }),
      z.object({ type: z.literal("sms_result"), commandId: z.string().uuid(), result: z.enum(["sent", "failed", "opened"]), error: z.string().max(300).optional() }),
      z.object({ type: z.literal("incoming_answered"), incomingId: z.string().uuid(), at: z.string().datetime({ offset: true }) }),
      z.object({ type: z.literal("incoming_missed"), number: z.string().max(40), at: z.string().datetime({ offset: true }) }),
      z.object({ type: z.literal("incoming_ended"), incomingId: z.string().uuid(), endedAt: z.string().datetime({ offset: true }), durationSeconds: z.number().int().min(0).max(86400) }),
    ]).parse(req.body);
    return deviceEvent(db, d, ev);
  });
  // 09/12/2026: Agenda na app Android.
  app.get("/device/agenda", async (req) => deviceAgenda(db, (await deviceFromToken(db, deviceToken(req))).userId));
  app.post("/device/agenda/:id/call", async (req) => {
    const d = await deviceFromToken(db, deviceToken(req));
    return deviceCallTask(db, d.userId, z.object({ id: z.string().uuid() }).parse(req.params).id);
  });
  app.post("/device/agenda/:id/reschedule", async (req) => {
    const d = await deviceFromToken(db, deviceToken(req));
    const b = z.object({ dueAt: z.string().datetime(), reason: z.string().max(1000) }).parse(req.body);
    return deviceRescheduleTask(db, d.userId, z.object({ id: z.string().uuid() }).parse(req.params).id, b.dueAt, b.reason);
  });
  app.post("/device/agenda/:id/cancel", async (req) => {
    const d = await deviceFromToken(db, deviceToken(req));
    return deviceCancelTask(db, d.userId, z.object({ id: z.string().uuid() }).parse(req.params).id, z.object({ note: z.string().max(2000) }).parse(req.body).note);
  });
  app.post("/device/agenda/:id/close", async (req) => {
    const d = await deviceFromToken(db, deviceToken(req));
    return deviceCloseTask(db, d.userId, z.object({ id: z.string().uuid() }).parse(req.params).id, z.object({ note: z.string().max(2000) }).parse(req.body).note);
  });
  // 11/12/2026: marcar reunião na app (comercial de rua, para si).
  const devUser = async (req: FastifyRequest) => (await deviceFromToken(db, deviceToken(req))).userId;
  app.get("/device/meetings/form", async (req) => deviceMeetingForm(db, await devUser(req)));
  app.get("/device/meetings/nif/:nif", async (req) => deviceNif(db, await devUser(req), z.object({ nif: z.string().max(20) }).parse(req.params).nif));
  app.post("/device/meetings", async (req) => {
    const b = z.object({
      companyId: z.string().uuid().optional(), nif: z.string().max(20).optional(), mode: z.enum(["meeting", "call"]), at: z.string().datetime({ offset: true }), status: z.string().trim().min(1).max(40), kind: z.enum(["NC", "NN", "FC"]),
      companyName: z.string().trim().max(200).optional(), decisor: z.string().trim().max(120), phone: z.string().trim().max(40),
      address: z.string().trim().max(300), postalCode: z.string().trim().max(20).optional(), municipality: z.string().trim().max(80).optional(), note: z.string().max(2000).optional(),
    }).parse(req.body);
    return deviceCreateMeeting(db, await devUser(req), b.companyId, b, b.nif);
  });
  // 16/12/2026: o ponto começa no 1.º toque do dia na app (abrir ou tocar); cada toque é um sinal de vida.
  app.post("/device/touch", async (req) => {
    const d = await deviceFromToken(db, deviceToken(req));
    const u = await db.query.users.findFirst({ where: eq(users.id, d.userId) });
    if (!u || !u.active) return { ok: false };
    return { ok: true, state: await heartbeat(db, toPublic(u), { source: "device" }) };
  });
  app.get("/device/me", async (req) => {
    const d = await deviceFromToken(db, deviceToken(req));
    return { ok: true, userId: d.userId };
  });
}
