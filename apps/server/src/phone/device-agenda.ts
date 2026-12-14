import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";
import { AuthError, toPublic } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { callFromTask, closeTask, rescheduleTask } from "../agenda/service.js";
import { createMeeting, createMeetingByNif, lookupNif } from "../meetings/service.js";
import { assertCanOpenCompany } from "../companies/access.js";
import type { FieldMeeting } from "../dialer/meeting.js";

/**
 * Agenda na app Android (09/12/2026, maqueta «proposta 2» aprovada pelo Leonardo).
 * O telemóvel só vê a Agenda do comercial a quem está emparelhado: tarefas abertas e as feitas hoje.
 */
async function deviceUser(db: Db, userId: string) {
  const u = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!u || !u.active) throw new AuthError(401, "Este utilizador já não está ativo.");
  return toPublic(u);
}

/** 14/12/2026: datas em ISO («2026-12-14T10:00:00Z»): a app não lia o formato do PostgreSQL e a Agenda ficava vazia. */
export async function deviceAgenda(db: Db, userId: string) {
  const u = await deviceUser(db, userId);
  const r = await db.execute(sql`select t.id, t.type, to_char(t.due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "dueAt", t.status, t.description, t.origin,
      to_char(t.done_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "doneAt",
      c.id as "companyId", c.name as company, c.address, c.postal_code as "postalCode", c.locality, c.municipality,
      o.nos_op as "nosOp", o.stage,
      (select cc.value from company_contacts cc where cc.company_id = c.id and cc.kind = 'phone' and cc.status = 'valid' order by cc.is_primary desc, cc.created_at limit 1) as phone,
      (select cc.person_name from company_contacts cc where cc.company_id = c.id and cc.kind = 'phone' and cc.status = 'valid' order by cc.is_primary desc, cc.created_at limit 1) as person
    from tasks t join companies c on c.id = t.company_id left join opportunities o on o.id = t.opportunity_id
    where t.assigned_to = ${u.id}::uuid
      and (t.status = 'open' or (t.status = 'done' and t.done_at >= date_trunc('day', now() at time zone 'Europe/Lisbon') at time zone 'Europe/Lisbon'))
    order by t.due_at limit 800`);
  const limits = (await getSetting(db, "timeLimits")) as { meetingMinutes?: number };
  return { user: { name: u.name, role: u.role, fieldSales: u.fieldSales }, meetingMinutes: limits.meetingMinutes ?? 50, tasks: r.rows };
}

/** «Ligar» na app: a mesma chamada que a Agenda do CRM (o telemóvel marca o número e o registo fica no CRM). */
export async function deviceCallTask(db: Db, userId: string, taskId: string) {
  const r = await callFromTask(db, await deviceUser(db, userId), taskId, { dialByDevice: true });
  if (!r.phone) throw new AuthError(400, "Esta empresa não tem um telefone válido.");
  return { callId: r.callId, phone: r.phone.value };
}

/** «Terminar» na app (Em cliente ou na tarefa): fecha a tarefa com a nota escrita no telemóvel. */
export async function deviceCloseTask(db: Db, userId: string, taskId: string, note: string) {
  await closeTask(db, await deviceUser(db, userId), taskId, "done", note);
  return { ok: true };
}

/** 14/12/2026: na app, o comercial reagenda ou elimina (cancela) as suas tarefas e reuniões, sempre com justificação. */
export async function deviceRescheduleTask(db: Db, userId: string, taskId: string, dueAt: string, reason: string) {
  await rescheduleTask(db, await deviceUser(db, userId), taskId, dueAt, reason);
  return { ok: true };
}
export async function deviceCancelTask(db: Db, userId: string, taskId: string, note: string) {
  await closeTask(db, await deviceUser(db, userId), taskId, "cancelled", note);
  return { ok: true };
}

/**
 * 11/12/2026: o comercial de rua marca reuniões na app, para si (decisão do Leonardo), com o mesmo formulário do computador.
 */
async function fieldUser(db: Db, userId: string) {
  const u = await deviceUser(db, userId);
  if (!u.fieldSales) throw new AuthError(403, "Só o comercial de rua marca reuniões na app.");
  return u;
}

export async function deviceMeetingForm(db: Db, userId: string) {
  await fieldUser(db, userId);
  return { statuses: (await getSetting(db, "meetings")).statuses };
}

export async function deviceNif(db: Db, userId: string, nif: string) {
  const u = await fieldUser(db, userId);
  const r = await lookupNif(db, nif);
  if (r.found) await assertCanOpenCompany(db, u, r.company.id);
  return r;
}

export async function deviceCreateMeeting(db: Db, userId: string, companyId: string | undefined, m: FieldMeeting, nif?: string) {
  const u = await fieldUser(db, userId);
  if (!companyId) {
    if (!nif) throw new AuthError(400, "Escreva o NIF.");
    return createMeetingByNif(db, u, nif, { ...m, userId: u.id });
  }
  await assertCanOpenCompany(db, u, companyId);
  return createMeeting(db, u, companyId, { ...m, userId: u.id });
}
