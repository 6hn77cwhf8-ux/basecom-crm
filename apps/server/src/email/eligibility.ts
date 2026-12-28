import { and, eq, or, sql } from "drizzle-orm";
import { lisbonDay } from "@basecom/shared";
import { soldCond } from "../campaigns/service.js";
import type { Db } from "../db/client.js";
import { companies, companyContacts, emailOptOuts, emailProspects } from "../db/schema.js";

export type EmailSequence = "prospect" | "nos_client";
export type EmailBlock =
  | "not_found" | "do_not_contact" | "company_closed" | "opted_out" | "waiting_period" | "sold"
  | "not_in_campaign" | "shared_email" | "email_invalid" | "email_not_verified" | "replied" | "sequence_ended";
export type EmailDecision = { allowed: true; email: string; sequence: EmailSequence } | { allowed: false; reason: EmailBlock };

const no = (reason: EmailBlock): EmailDecision => ({ allowed: false, reason });

/**
 * A única função que decide se uma empresa pode receber um email da campanha.
 * Quem enviar tem de a chamar imediatamente antes de cada envio (e nunca guardar a resposta para mais tarde).
 * As empresas em carteira entram (decisão do Leonardo, 28/12/2026).
 */
export async function emailDecision(db: Db, companyId: string, now = new Date()): Promise<EmailDecision> {
  const [co] = await db.select({
    nif: companies.nif, doNotContact: companies.doNotContact, doNotEmail: companies.doNotEmail, inactive: companies.inactive,
    eligibleFrom: companies.campaignEligibleFrom, dissatisfiedUntil: companies.dissatisfiedUntil,
  }).from(companies).where(eq(companies.id, companyId));
  if (!co) return no("not_found");
  const [p] = await db.select().from(emailProspects).where(eq(emailProspects.companyId, companyId));

  if (co.doNotContact) return no("do_not_contact");
  if (co.inactive) return no("company_closed");
  const [out] = await db.select({ id: emailOptOuts.id }).from(emailOptOuts)
    .where(or(eq(emailOptOuts.nif, co.nif), p ? eq(emailOptOuts.email, p.email) : undefined)).limit(1);
  if (co.doNotEmail || out || p?.state === "opted_out") return no("opted_out");

  // As mesmas regras das campanhas de chamadas: prazo depois de uma recusa e venda feita.
  const today = lisbonDay(now);
  if ((co.eligibleFrom && co.eligibleFrom > today) || (co.dissatisfiedUntil && co.dissatisfiedUntil > today)) return no("waiting_period");
  const sold = await db.execute(sql`select 1 from companies c where c.id = ${companyId}::uuid and ${soldCond}`);
  if (sold.rows.length) return no("sold");

  if (!p) return no("not_in_campaign");
  if (!p.send) return no("shared_email");
  const [wrong] = await db.select({ id: companyContacts.id }).from(companyContacts)
    .where(and(eq(companyContacts.companyId, companyId), eq(companyContacts.kind, "email"), eq(companyContacts.value, p.email), eq(companyContacts.status, "incorrect"))).limit(1);
  if (p.emailValid === false || wrong) return no("email_invalid");
  if (p.emailValid === null) return no("email_not_verified");
  if (p.state === "replied") return no("replied");
  if (p.state !== "not_started" && p.state !== "active") return no("sequence_ended");
  return { allowed: true, email: p.email, sequence: p.sequence as EmailSequence };
}
