import { assertCanOpenCompany } from "../companies/access.js";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { auditLog, companies, companyContacts, companyNotes, meetings, tasks } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { cleanNif, isValidNif, normalizePhone } from "@basecom/shared";
import { createCompany } from "../companies/create.js";
import { checkFieldMeeting, fieldSalesFor, fullAddress, MEETING_MODE, meetingDescription, scheduleFieldMeeting, type FieldMeeting } from "../dialer/meeting.js";

/**
 * Painel de marcações (10/12/2026, parecido com o calendário de marcações da NOS).
 * Visibilidade («cada um as suas»): o comercial vê as que marcou e as que são dele; o Chefe de Equipa também as da
 * equipa; o Administrador todas.
 */
function visible(by: PublicUser) {
  if (by.role === "admin") return sql`true`;
  const mine = sql`(m.booked_by = ${by.id}::uuid or m.assigned_to = ${by.id}::uuid)`;
  if (by.role !== "team_lead") return mine;
  const team = sql`(select tm.user_id from team_members tm join teams t on t.id = tm.team_id where t.lead_id = ${by.id}::uuid)`;
  return sql`(${mine} or m.booked_by in ${team} or m.assigned_to in ${team})`;
}

const SELECT = sql`select m.id, m.company_id as "companyId", m.mode, m.at, m.status, m.kind, m.company_name as "companyName", c.nif,
    m.decisor, m.phone, m.address, m.postal_code as "postalCode", m.municipality, m.notes,
    m.assigned_to as "assignedTo", ua.name as "assignedName", m.booked_by as "bookedBy", ub.name as "bookedName", m.created_at as "createdAt", m.updated_at as "updatedAt"
  from meetings m join companies c on c.id = m.company_id join users ua on ua.id = m.assigned_to join users ub on ub.id = m.booked_by`;

export async function listMeetings(db: Db, by: PublicUser, from: string, to: string) {
  return (await db.execute(sql`${SELECT} where ${visible(by)} and m.at >= ${from}::timestamptz and m.at < ${to}::timestamptz order by m.at`)).rows;
}

async function getVisible(db: Db, by: PublicUser, id: string) {
  const r = (await db.execute(sql`${SELECT} where m.id = ${id}::uuid and ${visible(by)}`)).rows[0];
  if (!r) throw new AuthError(404, "Marcação não encontrada.");
  return r as { id: string; companyId: string; status: string };
}

/** Escrever o NIF: dados da empresa para preencher o formulário (tudo pode ser mudado depois). */
export async function lookupNif(db: Db, nif: string) {
  const digits = nif.replace(/\D/g, "");
  if (digits.length !== 9) throw new AuthError(400, "O NIF tem 9 algarismos.");
  const co = await db.query.companies.findFirst({ where: eq(companies.nif, digits) });
  // 14/12/2026: NIF que ainda não está no CRM — a marcação cria a empresa com os dados do formulário.
  if (!co) return { found: false as const, nifValid: isValidNif(digits), field: await fieldSalesFor(db, null) };
  const contacts = await db.select().from(companyContacts).where(eq(companyContacts.companyId, co.id)).orderBy(sql`${companyContacts.isPrimary} desc`, companyContacts.createdAt);
  const person = (x: typeof contacts[number]) => (x.personName ? `${x.salutation ? x.salutation + " " : ""}${x.personName}` : null);
  const decisors = [...new Set(contacts.filter((x) => x.status !== "incorrect").sort((a, b) => Number(b.kind === "person" && b.isPrimary) - Number(a.kind === "person" && a.isPrimary)).map(person).filter(Boolean))] as string[];
  const phones = contacts.filter((x) => x.kind === "phone" && x.status !== "incorrect").map((x) => ({ value: x.value, person: person(x) }));
  return {
    found: true as const,
    company: { id: co.id, nif: co.nif, name: co.name, address: co.address, postalCode: co.postalCode, municipality: co.municipality ?? co.locality, locality: co.locality,
      kind: co.accountType === "client" ? (co.walletKind === "FC" ? "FC" : "NC") : "NN" },
    decisors, phones,
    field: await fieldSalesFor(db, co.id),
  };
}

/**
 * 14/12/2026 (o Leonardo: «quando marcamos um cliente que não está na BD a agenda não deixa marcar»): marcar pelo NIF de uma
 * empresa que ainda não existe cria-a primeiro (nome, tipologia, morada, decisor e telefone do formulário), sem carteira,
 * e depois marca. Se o NIF já existir, marca nessa empresa.
 */
export async function createMeetingByNif(db: Db, by: PublicUser, nif: string, m: FieldMeeting, callId?: string) {
  const digits = cleanNif(nif);
  if (!isValidNif(digits)) throw new AuthError(400, "NIF inválido (9 algarismos, com dígito de controlo certo).");
  const existing = await db.query.companies.findFirst({ where: eq(companies.nif, digits) });
  if (existing) await assertCanOpenCompany(db, by, existing.id);
  if (existing) return { ...(await createMeeting(db, by, existing.id, m, callId)), companyId: existing.id, created: false };
  if (!m.companyName?.trim()) throw new AuthError(400, "Escreva o nome da empresa.");
  // Valida tudo antes de criar a empresa (para não ficar uma empresa sem marcação).
  const statuses = (await getSetting(db, "meetings")).statuses;
  if (m.status && !statuses.includes(m.status)) throw new AuthError(400, "Estado fora da lista.");
  await checkFieldMeeting(db, m, null);
  const phone = normalizePhone(m.phone) ? m.phone : null;
  const postal = m.postalCode && /^\d{4}-\d{3}$/.test(m.postalCode.trim()) ? m.postalCode.trim() : null;
  const co = await createCompany(db, by, { nif: digits, name: m.companyName.trim(), kind: m.kind, phones: phone ? [phone] : [], decisor: m.decisor, address: m.address, postalCode: postal,
    municipality: m.municipality || null, note: "criada ao marcar uma reunião" });
  return { ...(await createMeeting(db, by, co.id, m, callId)), companyId: co.id, created: !co.existed };
}

export async function createMeeting(db: Db, by: PublicUser, companyId: string, m: FieldMeeting, callId?: string) {
  const statuses = (await getSetting(db, "meetings")).statuses;
  if (m.status && !statuses.includes(m.status)) throw new AuthError(400, "Estado fora da lista.");
  return scheduleFieldMeeting(db, by, companyId, m, callId);
}

/** Editar tudo: a tarefa na Agenda acompanha a data, o Gestor Comercial e o cancelamento. */
export async function updateMeeting(db: Db, by: PublicUser, id: string, m: FieldMeeting) {
  const cur = await getVisible(db, by, id);
  const statuses = (await getSetting(db, "meetings")).statuses;
  if (!m.status || !statuses.includes(m.status)) throw new AuthError(400, "Escolha um estado da lista.");
  if (!m.at || Number.isNaN(new Date(m.at).getTime())) throw new AuthError(400, "Indique a data e a hora.");
  // A data pode ficar no passado (ex.: marcar «Não realizada» depois do dia); o resto valida como na marcação.
  const field = await checkFieldMeeting(db, { ...m, at: new Date(Date.now() + 60_000).toISOString() }, cur.companyId);
  const row = (await db.select().from(meetings).where(eq(meetings.id, id)))[0]!;
  const booked = (await db.execute(sql`select name from users where id = ${row.bookedBy}::uuid`)).rows[0] as { name: string };
  const cancelled = /^cancelad/i.test(m.status);
  await db.transaction(async (tx) => {
    await tx.update(meetings).set({ mode: m.mode, at: new Date(m.at), status: m.status!, kind: m.kind, companyName: m.companyName?.trim() || row.companyName, decisor: m.decisor.trim(), phone: m.phone.trim(),
      address: m.address.trim(), postalCode: m.postalCode?.trim() || null, municipality: m.municipality?.trim() || null, notes: m.note?.trim() || null, assignedTo: field.id, updatedAt: new Date() }).where(eq(meetings.id, id));
    if (row.taskId) await tx.update(tasks).set({ type: m.mode === "meeting" ? "Reunião" : "Ligar", dueAt: new Date(m.at), assignedTo: field.id, description: meetingDescription(m, booked.name),
      ...(cancelled ? { status: "cancelled", doneAt: new Date() } : row.status !== m.status && /^cancelad/i.test(row.status) ? { status: "open", doneAt: null } : {}) }).where(eq(tasks.id, row.taskId));
    const changes = [row.status !== m.status && `estado ${row.status} → ${m.status}`, row.at.getTime() !== new Date(m.at).getTime() && `data ${new Date(m.at).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "short", timeStyle: "short" })}`,
      row.assignedTo !== field.id && `para ${field.name}`].filter(Boolean);
    if (changes.length) await tx.insert(companyNotes).values({ companyId: cur.companyId, kind: "note", userId: by.id, text: `${MEETING_MODE[m.mode]} alterada: ${changes.join(" · ")} · ${fullAddress(m)}` });
    await tx.insert(auditLog).values({ userId: by.id, action: "marcacao_alterada", entity: "meeting", entityId: id, details: changes.join("; ") || "dados" });
  });
  return { ok: true };
}
