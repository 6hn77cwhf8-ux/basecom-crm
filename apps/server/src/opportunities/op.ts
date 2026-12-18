import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { companyNotes, opportunities } from "../db/schema.js";
import { AuthError } from "../auth/errors.js";

/** 18/12/2026 (Leonardo): outra OP num cliente com OP aberta → pergunta «alterar a OP ou nova oportunidade?». */
export type OpChoice = "change" | "new";

/**
 * A oportunidade a usar para esta OP num cliente:
 * - a que já tem esta OP (qualquer etapa) — nunca há duas oportunidades com a mesma OP no mesmo cliente;
 * - senão, a aberta sem OP (fica com esta);
 * - aberta com outra OP: sem resposta → erro 409 «op_conflict» (o ecrã pergunta); «change» → a aberta passa a esta OP;
 *   «new» → nenhuma (quem chama cria uma nova).
 * null = criar uma nova.
 */
export async function opportunityForOp(db: Db, companyId: string, op: string, userId: string, choice?: OpChoice) {
  const same = (await db.select().from(opportunities).where(and(eq(opportunities.companyId, companyId), eq(opportunities.nosOp, op))).orderBy(desc(opportunities.createdAt)))[0];
  if (same) return same;
  const open = (await db.select().from(opportunities).where(and(eq(opportunities.companyId, companyId), sql`${opportunities.stage} not in ('won','lost')`)).orderBy(desc(opportunities.createdAt)))[0];
  if (!open) return null;
  if (!open.nosOp) return open;
  if (choice === "new") return null;
  if (choice === "change") {
    await db.update(opportunities).set({ nosOp: op, lastActivityAt: new Date() }).where(eq(opportunities.id, open.id));
    await db.insert(companyNotes).values({ companyId, kind: "note", userId, text: `OP da oportunidade alterada: ${open.nosOp} → ${op}` });
    return { ...open, nosOp: op };
  }
  throw new AuthError(409, `Este cliente tem a OP ${open.nosOp} aberta. Quer alterar a OP para ${op} ou criar uma oportunidade nova?`, { code: "op_conflict", openOp: open.nosOp, newOp: op });
}
