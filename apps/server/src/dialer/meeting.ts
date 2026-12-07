import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { companies, companyNotes, tasks, users } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";

/**
 * «Agendar reunião (comercial de rua)» (07/12/2026): reunião ou pedido para ligar, na Agenda do comercial de rua.
 * Dá em qualquer chamada e em qualquer fase (Ligar, ficha, oportunidade, Em cliente) e como resultado da chamada.
 * Só cria a tarefa e a nota: a oportunidade e a carteira ficam como estão.
 */
export type FieldMeeting = { mode: "meeting" | "call"; at: string; address: string; decisor: string; phone: string; kind: "NC" | "NN" | "FC"; note?: string };
export const MEETING_MODE = { meeting: "Reunião", call: "Pedido para ligar" } as const;

/** Valida os campos e devolve o comercial de rua (hoje só há um; com vários, o primeiro por nome até haver escolha). */
export async function checkFieldMeeting(db: Db, m: FieldMeeting | undefined) {
  if (!m) throw new AuthError(400, "Preencha os dados da reunião.");
  if (!m.at || Number.isNaN(new Date(m.at).getTime())) throw new AuthError(400, "Indique a data e a hora.");
  if (new Date(m.at) <= new Date()) throw new AuthError(400, "A data e a hora têm de ser no futuro.");
  if (!m.address?.trim()) throw new AuthError(400, "A morada é obrigatória.");
  if (!m.decisor?.trim()) throw new AuthError(400, "O decisor é obrigatório.");
  if (!m.phone?.trim()) throw new AuthError(400, "O contacto direto é obrigatório.");
  if (!["NC", "NN", "FC"].includes(m.kind)) throw new AuthError(400, "Escolha a tipologia (NC, NN ou FC).");
  const r = await db.select({ id: users.id, name: users.name }).from(users)
    .where(and(eq(users.role, "sales"), eq(users.fieldSales, true), eq(users.active, true))).orderBy(users.name);
  if (!r[0]) throw new AuthError(400, "Não há nenhum Comercial de rua ativo. Peça ao Administrador para criar o acesso.");
  return r[0];
}

/** Cria a tarefa na Agenda do comercial de rua e a nota na ficha. Devolve o texto para o resumo. */
export async function writeFieldMeeting(db: Db, user: PublicUser, companyId: string, m: FieldMeeting, field: { id: string; name: string }, callId?: string) {
  const label = MEETING_MODE[m.mode];
  const desc = [`${label} marcada por ${user.name}`, `Tipologia: ${m.kind}`, `Morada: ${m.address.trim()}`, `Decisor: ${m.decisor.trim()}`, `Contacto direto: ${m.phone.trim()}`, m.note?.trim() && `Nota: ${m.note.trim()}`].filter(Boolean).join(" · ");
  await db.insert(tasks).values({ companyId, type: m.mode === "meeting" ? "Reunião" : "Ligar", assignedTo: field.id, dueAt: new Date(m.at), description: desc, origin: callId ? "call" : "manual", callId: callId ?? null, createdBy: user.id });
  const when = new Date(m.at).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  await db.insert(companyNotes).values({ companyId, kind: "note", userId: user.id, text: `${label} para ${field.name} a ${when} · ${desc}` });
  return `${label} na Agenda de ${field.name}`;
}

/** Fora do resultado (ficha, durante a chamada, oportunidade, Em cliente). */
export async function scheduleFieldMeeting(db: Db, user: PublicUser, companyId: string, m: FieldMeeting, callId?: string) {
  const co = await db.query.companies.findFirst({ where: eq(companies.id, companyId) });
  if (!co) throw new AuthError(404, "Empresa não encontrada.");
  const field = await checkFieldMeeting(db, m);
  return { summary: await db.transaction((tx) => writeFieldMeeting(tx as unknown as Db, user, companyId, m, field, callId)) };
}
