import { sql } from "drizzle-orm";
import { lisbonDay } from "@basecom/shared";
import { soldCond } from "../campaigns/service.js";
import type { Db } from "../db/client.js";
import { getSetting } from "../settings.js";

export type EmailSequence = "prospect" | "nos_client";
export type EmailBlock =
  | "not_found" | "do_not_contact" | "company_closed" | "opted_out" | "waiting_period" | "sold" | "proposal_open"
  | "not_in_campaign" | "shared_email" | "email_invalid" | "email_not_verified" | "replied" | "sequence_ended";
export type EmailDecision = { allowed: true; email: string; sequence: EmailSequence } | { allowed: false; reason: EmailBlock };

/** Texto de cada motivo, para os ecrãs. */
export const EMAIL_BLOCK_LABEL: Record<EmailBlock, string> = {
  not_found: "Empresa não existe", do_not_contact: "«Não contactar»", company_closed: "Empresa encerrada", opted_out: "Pediu para sair dos emails",
  waiting_period: "Prazo de recusa ou «Insatisfeito NOS»", sold: "Venda feita no CRM", proposal_open: "Proposta em curso",
  not_in_campaign: "Fora da lista de emails", shared_email: "Email partilhado (recebe outra empresa)", email_invalid: "Email inválido",
  email_not_verified: "Email por verificar", replied: "Já respondeu", sequence_ended: "Sequência terminada",
};

type Row = {
  id: string; exists: boolean; do_not_contact: boolean | null; inactive: boolean | null; do_not_email: boolean | null; waiting: boolean | null;
  email: string | null; send: boolean | null; email_valid: boolean | null; state: string | null; sequence: string | null;
  opted: boolean; sold: boolean; proposal: boolean; wrong: boolean;
};

const no = (reason: EmailBlock): EmailDecision => ({ allowed: false, reason });

/** A ordem dos motivos é a mesma para todas as empresas: o primeiro que se aplica é o que se mostra. */
function decide(r: Row): EmailDecision {
  if (!r.exists) return no("not_found");
  if (r.do_not_contact) return no("do_not_contact");
  if (r.inactive) return no("company_closed");
  if (r.do_not_email || r.opted || r.state === "opted_out") return no("opted_out");
  // As mesmas regras das campanhas de chamadas: prazo depois de uma recusa, «Insatisfeito NOS» e venda feita.
  if (r.waiting) return no("waiting_period");
  if (r.sold) return no("sold");
  // 2.ª parte (28/12/2026): proposta em curso (etapas escolhidas em Configurações) pára os emails.
  if (r.proposal) return no("proposal_open");
  if (r.email === null) return no("not_in_campaign");
  if (!r.send) return no("shared_email");
  if (r.email_valid === false || r.wrong) return no("email_invalid");
  if (r.email_valid === null) return no("email_not_verified");
  if (r.state === "replied") return no("replied");
  if (r.state !== "not_started" && r.state !== "active") return no("sequence_ended");
  return { allowed: true, email: r.email, sequence: r.sequence as EmailSequence };
}

/**
 * Decide para várias empresas de uma só vez (uma consulta). É a mesma regra de emailDecision: esta é a única que existe.
 * As empresas em carteira entram (decisão do Leonardo, 28/12/2026).
 */
export async function emailDecisions(db: Db, companyIds: string[], now = new Date()): Promise<Map<string, EmailDecision>> {
  const out = new Map<string, EmailDecision>();
  if (!companyIds.length) return out;
  const { stopStages } = await getSetting(db, "emailCampaign");
  const today = lisbonDay(now);
  const res = await db.execute(sql`
    with ids as (select distinct (jsonb_array_elements_text(${JSON.stringify(companyIds)}::jsonb))::uuid as id)
    select i.id::text as id, c.id is not null as exists, c.do_not_contact, c.inactive, c.do_not_email,
      (coalesce(c.campaign_eligible_from > ${today}::date, false) or coalesce(c.dissatisfied_until > ${today}::date, false)) as waiting,
      p.email, p.send, p.email_valid, p.state, p.sequence,
      exists (select 1 from email_opt_outs o where o.nif = c.nif or o.email = p.email) as opted,
      (c.id is not null and ${soldCond}) as sold,
      exists (select 1 from opportunities op where op.company_id = c.id
        and op.stage in (select jsonb_array_elements_text(${JSON.stringify(stopStages)}::jsonb))) as proposal,
      exists (select 1 from company_contacts cc where cc.company_id = c.id and cc.kind = 'email' and cc.value = p.email and cc.status = 'incorrect') as wrong
    from ids i left join companies c on c.id = i.id left join email_prospects p on p.company_id = c.id`);
  for (const r of res.rows as Row[]) out.set(r.id, decide(r));
  return out;
}

/**
 * A única função que decide se uma empresa pode receber um email da campanha.
 * Quem enviar tem de a chamar imediatamente antes de cada envio (e nunca guardar a resposta para mais tarde):
 * a aprovação de um lote não a substitui.
 */
export async function emailDecision(db: Db, companyId: string, now = new Date()): Promise<EmailDecision> {
  return (await emailDecisions(db, [companyId], now)).get(companyId) ?? no("not_found");
}
