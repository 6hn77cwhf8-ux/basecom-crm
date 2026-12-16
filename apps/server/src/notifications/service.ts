import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { notifications, users } from "../db/schema.js";
import type { PublicUser } from "../auth/service.js";
import { leadsOf } from "../teams/service.js";

type Kind = "result_late" | "break_over" | "training_over" | "switch_over" | "client_long" | "help" | "help_ack" | "pendency_due" | "pendency_late" | "wallet_request" | "ticket_new" | "ticket_stale";

/**
 * Envia um aviso às pessoas com estes perfis. Enquanto não houver equipas, os avisos do Chefe de Equipa
 * também chegam ao Administrador. Com dedupeKey, o mesmo aviso não se repete.
 */
export async function notify(db: Db, roles: ("admin" | "team_lead")[], n: { kind: Kind; text: string; aboutUserId?: string; companyId?: string; dedupeKey?: string }, attempt = 0): Promise<void> {
  try {
    await sendTo(db, roles, n);
  } catch (e) {
    // Um destinatário apagado entre a leitura e a gravação: volta a ler a lista e tenta de novo.
    const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
    if (code === "23503" && attempt < 2) return notify(db, roles, n, attempt + 1);
    throw e;
  }
}

async function sendTo(db: Db, roles: ("admin" | "team_lead")[], n: { kind: Kind; text: string; aboutUserId?: string; companyId?: string; dedupeKey?: string }) {
  const to = await db.select({ id: users.id }).from(users).where(and(eq(users.active, true), inArray(users.role, roles)));
  const rows = to.filter((u) => u.id !== n.aboutUserId).map((u) => ({ userId: u.id, kind: n.kind, text: n.text, aboutUserId: n.aboutUserId ?? null, companyId: n.companyId ?? null, dedupeKey: n.dedupeKey ?? null }));
  if (rows.length) await db.insert(notifications).values(rows).onConflictDoNothing();
}

/** Aviso ao Chefe de Equipa da pessoa; se não estiver numa equipa com chefe, ao Administrador. */
export async function notifyLeadOrAdmin(db: Db, aboutUserId: string, n: { kind: Kind; text: string; companyId?: string; dedupeKey?: string }) {
  const leads = await leadsOf(db, aboutUserId);
  if (!leads.length) return notify(db, ["admin"], { ...n, aboutUserId });
  await db.insert(notifications).values(leads.map((userId) => ({ userId, kind: n.kind, text: n.text, aboutUserId, companyId: n.companyId ?? null, dedupeKey: n.dedupeKey ?? null }))).onConflictDoNothing();
}

export async function myNotifications(db: Db, user: PublicUser) {
  const list = await db.select().from(notifications).where(eq(notifications.userId, user.id)).orderBy(desc(notifications.createdAt)).limit(50);
  const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)))) as [{ n: number }];
  return { unread: n, items: list.map((x) => ({ id: x.id, kind: x.kind, text: x.text, companyId: x.companyId, createdAt: x.createdAt, read: !!x.readAt })) };
}

export async function markRead(db: Db, user: PublicUser) {
  await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
}
