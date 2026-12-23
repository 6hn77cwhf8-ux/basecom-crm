import { and, desc, eq, inArray } from "drizzle-orm";
import { LINE_STATE_LABEL, nosProcessRecords as recordsOf, type LineState, type NosDealRecord } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { nosProcessHistory, nosProcessRecords, saleLines, sales, users } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { canSee } from "../teams/service.js";

type Fields = [string, string][];
const dealName = (d: NosDealRecord, i: number) => `Negócio ${i + 1}${d.tariff ? ` (${d.tariff})` : ""}`;
const DEAL_LABEL: [keyof NosDealRecord, string][] = [["state", "estado"], ["concludedAt", "concluído em"], ["installedOn", "instalação"], ["substate", "subestado"], ["notes", "observações"]];

/** O que mudou na ficha entre duas importações, em frases curtas. */
export function recordChanges(old: { fields: Fields; deals: NosDealRecord[] } | null, fields: Fields, deals: NosDealRecord[]): string[] {
  if (!old) return ["Processo importado pela primeira vez."];
  const out: string[] = [];
  const before = new Map(old.fields);
  for (const [k, v] of fields) if ((before.get(k) ?? "") !== v) out.push(`${k}: ${before.get(k) || "—"} → ${v || "—"}`);
  for (const [k, v] of old.fields) if (v && !fields.some(([h]) => h === k)) out.push(`${k}: ${v} → —`);
  deals.forEach((d, i) => {
    const o = old.deals[i]?.tariff === d.tariff ? old.deals[i] : old.deals.find((x) => x.tariff === d.tariff) ?? old.deals[i];
    if (!o) { out.push(`${dealName(d, i)}: novo${d.state ? ` · ${d.state}` : ""}`); return; }
    for (const [k, l] of DEAL_LABEL) if ((o[k] ?? "") !== d[k]) out.push(`${dealName(d, i)} · ${l}: ${o[k] || "—"} → ${d[k] || "—"}`);
  });
  if (old.deals.length > deals.length) out.push(`Negócios: ${old.deals.length} → ${deals.length}`);
  return out;
}

/** Grava a ficha de cada processo do ficheiro; o histórico só leva entrada quando algo mudou. */
export async function saveProcessRecords(db: Db, userId: string, headers: string[], rows: unknown[][], nifOf: (process: string) => string | null) {
  const recs = recordsOf(headers, rows);
  if (!recs.length) return 0;
  const old = new Map((await db.select().from(nosProcessRecords).where(inArray(nosProcessRecords.process, recs.map((r) => r.process)))).map((r) => [r.process, r]));
  let changed = 0;
  const now = new Date();
  for (const r of recs) {
    const o = old.get(r.process);
    const changes = recordChanges(o ? { fields: o.fields as Fields, deals: o.deals as NosDealRecord[] } : null, r.fields, r.deals);
    if (!changes.length) continue;
    changed++;
    await db.insert(nosProcessRecords).values({ process: r.process, nif: nifOf(r.process), fields: r.fields, deals: r.deals, updatedAt: now, updatedBy: userId })
      .onConflictDoUpdate({ target: nosProcessRecords.process, set: { nif: nifOf(r.process), fields: r.fields, deals: r.deals, updatedAt: now, updatedBy: userId } });
    await db.insert(nosProcessHistory).values({ process: r.process, at: now, userId, changes });
  }
  return changed;
}

/**
 * Ficha do processo (só leitura). O Administrador vê todos; os outros só os processos ligados a vendas que já veem
 * (comercial as suas, Chefe de Equipa as da equipa).
 */
export async function processRecord(db: Db, user: PublicUser, process: string) {
  const lines = await db.select({ id: saleLines.id, state: saleLines.state, kind: saleLines.kind, monthly: saleLines.monthly, cycle: saleLines.cycle, activatedOn: saleLines.activatedOn,
    nosSite: saleLines.nosSite, nosSites: saleLines.nosSites, productName: saleLines.productName, ownerId: sales.ownerId, owner: users.name, companyId: sales.companyId, nosOp: sales.nosOp })
    .from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).innerJoin(users, eq(users.id, sales.ownerId)).where(eq(saleLines.nosProcess, process));
  if (user.role !== "admin") {
    let ok = false;
    for (const l of lines) if (l.ownerId === user.id || (user.role !== "sales" && (await canSee(db, user, l.ownerId)))) { ok = true; break; }
    if (!ok) throw new AuthError(404, "Processo não encontrado.");
  }
  const [rec] = await db.select().from(nosProcessRecords).where(eq(nosProcessRecords.process, process));
  const history = await db.select({ at: nosProcessHistory.at, user: users.name, changes: nosProcessHistory.changes }).from(nosProcessHistory)
    .leftJoin(users, eq(users.id, nosProcessHistory.userId)).where(and(eq(nosProcessHistory.process, process))).orderBy(desc(nosProcessHistory.at)).limit(100);
  return {
    process,
    fields: (rec?.fields ?? []) as Fields,
    deals: (rec?.deals ?? []) as NosDealRecord[],
    updatedAt: rec?.updatedAt ?? null,
    lines: lines.map((l) => ({ ...l, stateLabel: LINE_STATE_LABEL[l.state as LineState] })),
    history: history.map((h) => ({ at: h.at, user: h.user, changes: h.changes as string[] })),
  };
}
