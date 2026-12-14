import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { companies, companyNotes, meetings, tasks, users } from "../db/schema.js";
import { getSetting } from "../settings.js";
import { AuthError, type PublicUser } from "../auth/service.js";

/**
 * «Agendar reunião (Gestor Comercial)» (07/12/2026): reunião ou pedido para ligar, na Agenda do Gestor Comercial.
 * Dá em qualquer chamada e em qualquer fase (Ligar, ficha, oportunidade, Em cliente) e como resultado da chamada.
 * Só cria a tarefa e a nota: a oportunidade e a carteira ficam como estão.
 */
export type FieldMeeting = { mode: "meeting" | "call"; at: string; address: string; decisor: string; phone: string; kind: "NC" | "NN" | "FC"; note?: string;
  /** Gestor Comercial escolhido; sem escolha, vai para o da zona da empresa (ou o único que houver). */
  userId?: string;
  /** 10/12/2026 (painel de marcações): estado, código postal, concelho e nome da empresa (editáveis). */
  status?: string; postalCode?: string; municipality?: string; companyName?: string };
/** Morada completa (rua, código postal e concelho) para a Agenda e a nota. */
export const fullAddress = (m: Pick<FieldMeeting, "address" | "postalCode" | "municipality">) =>
  [m.address.trim(), [m.postalCode?.trim(), m.municipality?.trim()].filter(Boolean).join(" ")].filter(Boolean).join(", ");
export const meetingDescription = (m: FieldMeeting, bookedBy: string) => [`${MEETING_MODE[m.mode]} marcada por ${bookedBy}`, `Tipologia: ${m.kind}`, `Morada: ${fullAddress(m)}`, `Decisor: ${m.decisor.trim()}`, `Contacto direto: ${m.phone.trim()}`, m.note?.trim() && `Nota: ${m.note.trim()}`].filter(Boolean).join(" · ");
export const MEETING_MODE = { meeting: "Reunião", call: "Pedido para ligar" } as const;

const norm = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/**
 * Gestores Comerciais ativos e o sugerido para a empresa (07/12/2026: «por zona»). A zona de cada um define-se na Equipa
 * (distritos, concelhos ou localidades) e compara com o distrito, o concelho e a localidade da empresa.
 */
export async function fieldSalesFor(db: Db, companyId: string | null, place?: { municipality?: string | null }) {
  const list = await db.select({ id: users.id, name: users.name, zones: users.zones }).from(users)
    .where(and(eq(users.role, "sales"), eq(users.fieldSales, true), eq(users.active, true))).orderBy(users.name);
  const co = companyId ? await db.query.companies.findFirst({ where: eq(companies.id, companyId) }) : undefined;
  const places = [co?.district, co?.municipality ?? place?.municipality, co?.locality].map(norm).filter(Boolean);
  const inZone = list.filter((u) => u.zones.some((z) => places.includes(norm(z))));
  const suggestedId = inZone.length === 1 ? inZone[0]!.id : list.length === 1 ? list[0]!.id : null;
  return { users: list, suggestedId };
}

/** Valida os campos e devolve o Gestor Comercial: o escolhido, o da zona da empresa ou o único que houver. */
export async function checkFieldMeeting(db: Db, m: FieldMeeting | undefined, companyId: string | null) {
  if (!m) throw new AuthError(400, "Preencha os dados da reunião.");
  if (!m.at || Number.isNaN(new Date(m.at).getTime())) throw new AuthError(400, "Indique a data e a hora.");
  if (new Date(m.at) <= new Date()) throw new AuthError(400, "A data e a hora têm de ser no futuro.");
  if (!m.address?.trim()) throw new AuthError(400, "A morada é obrigatória.");
  if (!m.decisor?.trim()) throw new AuthError(400, "O decisor é obrigatório.");
  if (!m.phone?.trim()) throw new AuthError(400, "O contacto direto é obrigatório.");
  if (!["NC", "NN", "FC"].includes(m.kind)) throw new AuthError(400, "Escolha a tipologia (NC, NN ou FC).");
  const { users: list, suggestedId } = await fieldSalesFor(db, companyId, { municipality: m.municipality });
  if (!list.length) throw new AuthError(400, "Não há nenhum Gestor Comercial ativo. Peça ao Administrador para criar o acesso.");
  const id = m.userId ?? suggestedId;
  const u = list.find((x) => x.id === id);
  if (!u) throw new AuthError(400, m.userId ? "Esse Gestor Comercial não está ativo." : "Nenhum Gestor Comercial tem esta zona: escolha a quem vai a reunião.");
  return { id: u.id, name: u.name };
}

/** Cria a tarefa na Agenda do Gestor Comercial e a nota na ficha. Devolve o texto para o resumo. */
export async function writeFieldMeeting(db: Db, user: PublicUser, companyId: string, m: FieldMeeting, field: { id: string; name: string }, callId?: string) {
  const label = MEETING_MODE[m.mode];
  const desc = meetingDescription(m, user.name);
  const [t] = await db.insert(tasks).values({ companyId, type: m.mode === "meeting" ? "Reunião" : "Ligar", assignedTo: field.id, dueAt: new Date(m.at), description: desc, origin: callId ? "call" : "manual", callId: callId ?? null, createdBy: user.id }).returning({ id: tasks.id });
  // 10/12/2026: fica também no painel de marcações, com estado (o primeiro da lista, se não vier escolhido).
  const statuses = (await getSetting(db, "meetings")).statuses;
  const co = await db.query.companies.findFirst({ where: eq(companies.id, companyId) });
  await db.insert(meetings).values({ companyId, taskId: t!.id, mode: m.mode, at: new Date(m.at), status: m.status && statuses.includes(m.status) ? m.status : statuses[0]!, kind: m.kind,
    companyName: m.companyName?.trim() || co?.name || "", decisor: m.decisor.trim(), phone: m.phone.trim(), address: m.address.trim(), postalCode: m.postalCode?.trim() || null, municipality: m.municipality?.trim() || null,
    notes: m.note?.trim() || null, assignedTo: field.id, bookedBy: user.id, callId: callId ?? null });
  const when = new Date(m.at).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  await db.insert(companyNotes).values({ companyId, kind: "note", userId: user.id, text: `${label} para ${field.name} a ${when} · ${desc}` });
  return `${label} na Agenda de ${field.name}`;
}

/** Fora do resultado (ficha, durante a chamada, oportunidade, Em cliente). */
export async function scheduleFieldMeeting(db: Db, user: PublicUser, companyId: string, m: FieldMeeting, callId?: string) {
  const co = await db.query.companies.findFirst({ where: eq(companies.id, companyId) });
  if (!co) throw new AuthError(404, "Empresa não encontrada.");
  const field = await checkFieldMeeting(db, m, companyId);
  return { summary: await db.transaction((tx) => writeFieldMeeting(tx as unknown as Db, user, companyId, m, field, callId)) };
}
