/**
 * Catálogos operacionais (documento «Catálogos operacionais», tópico 2, decisões de 9 e 10 nov).
 * Valores por omissão; o Administrador altera-os nas Configurações. Os «efeitos» são estruturais
 * (o CRM sabe o que fazer com cada um); os textos, prazos, limites e a ordem são configuráveis.
 */

/** Botões do Power Dialer (secção 14) e resultados que cada um abre. */
export type OutcomeGroup = "refuse" | "callback" | "noanswer" | "proposal" | "sale" | "other";
export const OUTCOME_GROUPS: { id: OutcomeGroup; label: string; key: string }[] = [
  { id: "refuse", label: "Recusa", key: "1" },
  { id: "callback", label: "Callback", key: "2" },
  { id: "noanswer", label: "Não atende", key: "3" },
  { id: "proposal", label: "Proposta", key: "4" },
  { id: "sale", label: "Venda", key: "5" },
  { id: "other", label: "Outro", key: "6" },
];

/** O que o CRM faz automaticamente com cada resultado (secções 2.1 a 2.13). */
export type OutcomeEffect =
  | "no_answer" | "busy" | "voicemail" | "wrong_number"
  | "decisor_absent" | "call_later"
  | "not_interested"
  | "interested" | "proposal_sent" | "negotiating"
  | "sale"
  | "company_closed" | "do_not_contact" | "other_wallet"
  /** 07/12/2026: reunião (ou pedido para ligar) para o Gestor Comercial; só cria a tarefa na Agenda dele. */
  | "field_meeting";

export type Outcome = { id: string; label: string; group: OutcomeGroup; effect: OutcomeEffect; active: boolean };

export const DEFAULT_OUTCOMES: Outcome[] = [
  { id: "not_interested", label: "Sem interesse", group: "refuse", effect: "not_interested", active: true },
  { id: "call_later", label: "Ligar mais tarde", group: "callback", effect: "call_later", active: true },
  { id: "decisor_absent", label: "Decisor ausente", group: "callback", effect: "decisor_absent", active: true },
  { id: "no_answer", label: "Não atendeu", group: "noanswer", effect: "no_answer", active: true },
  { id: "busy", label: "Ocupado", group: "noanswer", effect: "busy", active: true },
  { id: "voicemail", label: "Caixa de correio / Voicemail", group: "noanswer", effect: "voicemail", active: true },
  { id: "wrong_number", label: "Número errado ou inexistente", group: "noanswer", effect: "wrong_number", active: true },
  { id: "interested", label: "Interessado", group: "proposal", effect: "interested", active: true },
  { id: "proposal_sent", label: "Proposta enviada", group: "proposal", effect: "proposal_sent", active: true },
  { id: "negotiating", label: "Em negociação", group: "proposal", effect: "negotiating", active: true },
  { id: "field_meeting", label: "Agendar reunião (Gestor Comercial)", group: "other", effect: "field_meeting", active: true },
  { id: "sale", label: "Venda fechada", group: "sale", effect: "sale", active: true },
  { id: "company_closed", label: "Empresa encerrada", group: "other", effect: "company_closed", active: true },
  { id: "do_not_contact", label: "Não contactar / Oposição", group: "other", effect: "do_not_contact", active: true },
  { id: "other_wallet", label: "Empresa de outra carteira", group: "other", effect: "other_wallet", active: true },
];

/** Tentativas (2.1 a 2.3). */
export type AttemptRules = {
  noAnswerRetryMinutes: number; busyRetryMinutes: number; maxAttemptsPerDay: number; maxAttemptsTotal: number; maxVoicemailsPerNumber: number;
  /** 02 dez: liga primeiro para os telemóveis; os fixos só quando não houver telemóvel válido (incorreto ou «Não atende permanentemente»). */
  mobileFirst?: boolean;
};
export const DEFAULT_ATTEMPT_RULES: AttemptRules = { noAnswerRetryMinutes: 120, busyRetryMinutes: 30, maxAttemptsPerDay: 3, maxAttemptsTotal: 6, maxVoicemailsPerNumber: 4, mobileFirst: true };

/** Telemóvel português: tipo «mobile» ou número de 9 algarismos começado por 9. */
export const isMobileNumber = (p: { value: string; phoneType?: string | null }) => p.phoneType === "mobile" || /^9\d{8}$/.test(p.value.replace(/\D/g, "").slice(-9));

/**
 * Ordem dos números a marcar (02 dez): com «telemóveis primeiro», todos os telemóveis vêm antes dos fixos, mesmo que um
 * fixo seja o principal; dentro de cada grupo mantém-se a ordem recebida (principal primeiro, depois o mais antigo).
 * A lista recebida já só tem números válidos — um telemóvel incorreto ou em «Não atende permanentemente» não entra.
 */
export function orderPhones<T extends { value: string; phoneType?: string | null }>(phones: T[], mobileFirst = true): T[] {
  if (!mobileFirst) return [...phones];
  return [...phones.filter((p) => isMobileNumber(p)), ...phones.filter((p) => !isMobileNumber(p))];
}

/**
 * Motivos de recusa e de perda (3.4): o mesmo catálogo serve os dois contextos.
 * - cooldown: elegível para nova campanha após N dias;
 * - loyalty_end: registar o fim da fidelização; tarefa N meses antes do fim;
 * - new_contract: registar a data; contrato de M meses; tarefa N meses antes do fim;
 * - followup_task: tarefa de seguimento após N dias;
 * - company_closed: empresa inativa, sai de todas as campanhas;
 * - other: descrição obrigatória; o comercial define a tarefa e o prazo.
 */
export type ReasonEffect = "cooldown" | "loyalty_end" | "new_contract" | "followup_task" | "company_closed" | "dissatisfied" | "recent_nos" | "other";
export type Reason = { id: string; label: string; effect: ReasonEffect; days?: number; monthsBefore?: number; contractMonths?: number;
  /** «Insatisfeito NOS»: meses fora de todas as campanhas (12 por omissão). */
  months?: number;
  /** Outra operadora sem data (cliente não refere, «NS/NR»): novo contacto daqui a X meses (6 por omissão, decisão de 16 nov). */
  unknownMonths?: number;
  /** «Fidelizado recentemente» (25 nov): contacto X meses DEPOIS do início do contrato (8 por omissão: a 28 de 36, a 16 de 24). */
  contactAfterMonths?: number; active: boolean };
/** Não sabe / não responde: o cliente não refere a operadora ou o fim da fidelização. */
export const NSNR = "NS/NR";

export const DEFAULT_REASONS: Reason[] = [
  // Outra operadora (decisão de 13 nov): só a operadora e a data de fim; contacto 4 meses antes dessa data.
  { id: "loyal_other", label: "Fidelizado a outra operadora", effect: "loyalty_end", monthsBefore: 4, unknownMonths: 6, active: true },
  { id: "chose_other", label: "Escolheu outra proposta ou renovou com outro operador", effect: "new_contract", monthsBefore: 4, unknownMonths: 6, active: true },
  { id: "satisfied", label: "Satisfeito com a solução atual", effect: "cooldown", days: 90, active: true },
  { id: "price", label: "Preço", effect: "cooldown", days: 90, active: true },
  { id: "no_need", label: "Sem necessidade", effect: "cooldown", days: 180, active: true },
  { id: "decisor_undecided", label: "Decisor indisponível ou indeciso", effect: "followup_task", days: 30, active: true },
  { id: "no_coverage", label: "Sem cobertura ou viabilidade técnica", effect: "cooldown", days: 180, active: true },
  { id: "closed", label: "Empresa encerrada ou sem atividade", effect: "company_closed", active: true },
  // 18 nov: como o RGPD, mas por tempo — sai de todas as campanhas e não se liga durante 12 meses (configurável).
  { id: "dissatisfied", label: "Insatisfeito NOS", effect: "dissatisfied", months: 12, active: true },
  // 25 nov: tem gestor de conta (NOS ou outro); volta às campanhas ao fim de 120 dias (configurável).
  { id: "manager", label: "Tem gestor", effect: "cooldown", days: 120, active: true },
  // 25 nov: fidelizou há pouco tempo com a NOS; contrato 24/36 e meses que faltam; contacto 8 meses depois do início.
  { id: "recent_nos", label: "Fidelizado recentemente (NOS)", effect: "recent_nos", contactAfterMonths: 8, active: true },
  // 23 nov: recusa logo na abordagem; volta às campanhas ao fim de 120 dias (configurável).
  { id: "approach", label: "Recusa à abordagem", effect: "cooldown", days: 120, active: true },
  { id: "other", label: "Outro", effect: "other", active: true },
];

/** Oportunidades (3.2 e 3.3). */
export type OpportunityRules = { warnDays: number; lateDays: number; lostReopenDays: number; docsTaskDays?: number; channels?: string[]; refusalMinDays?: number };
/** docsTaskDays (17 nov): ao fim de X dias em «Aguarda docs», tarefa automática «Pedir documentos». */
/** Canais de envio da proposta (17 nov 2026). */
export const DEFAULT_PROPOSAL_CHANNELS = ["Email", "WhatsApp", "SMS", "Em chamada", "Presencial"];
export const DEFAULT_OPPORTUNITY_RULES: OpportunityRules = { warnDays: 5, lateDays: 7, lostReopenDays: 180, docsTaskDays: 2, channels: DEFAULT_PROPOSAL_CHANNELS, refusalMinDays: 45 };

/**
 * 14/12/2026: depois de uma recusa (ou Perdida), a empresa só volta a cair no Ligar/Recontactos passado um mínimo de dias
 * (45 por omissão, configurável), mesmo que a data calculada (fim de fidelização, refidelização) já tenha passado ou esteja perto.
 */
export function refusalFloor(date: Date | null, now: Date, minDays = DEFAULT_OPPORTUNITY_RULES.refusalMinDays!): Date {
  const min = new Date(now.getTime() + minDays * 86_400_000);
  return date && date > min ? date : min;
}

/** Tipos de tarefa (7). */
export const DEFAULT_TASK_TYPES = ["Ligar", "Enviar proposta", "Pedir documentos", "Seguir pendência", "Responder a solicitação", "Reunião", "Outro"];

/** Operadoras para o «feedback de outra operadora» (ecrã de resultado). */
export const COMPETITOR_OPERATORS = ["NOS", "MEO", "Vodafone", "DIGI", "NOWO", "Outra"];

/**
 * Data do próximo contacto para um motivo de recusa (ex.: «Abr 2028 · 6 meses antes do fim dos 24 meses»).
 * `date` é a data indicada pelo comercial (fim da fidelização ou data da renovação).
 */
/** Meses de calendário sem «saltar» o mês: 31/01 − 4 meses = 30/09 (e não 01/10). */
export function addMonthsUTC(d: Date, n: number) {
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes()));
}

/**
 * «Fidelizado recentemente» (25 nov): com o contrato (24/36) e os meses que faltam, o fim da fidelização é hoje + meses
 * que faltam; o contacto é 8 meses depois do início do contrato, ou seja, quando faltarem contrato − 8 (28 de 36; 16 de 24).
 * Se já faltarem menos do que isso, o contacto é hoje.
 */
export function recentLoyalty(today: Date, contractMonths: number, monthsLeft: number, contactAfterMonths = 8) {
  const loyaltyEnd = addMonthsUTC(today, monthsLeft);
  const contact = addMonthsUTC(loyaltyEnd, -(contractMonths - contactAfterMonths));
  return { loyaltyEnd, contactAt: contact > today ? contact : today };
}

export function nextContactFor(reason: Reason, today: Date, date?: Date | null): { at: Date | null; eligibleAt: Date | null } {
  const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
  // Meses de calendário sem «saltar» o mês: 31/01 − 4 meses = 30/09 (e não 01/10).
  const addMonths = (d: Date, n: number) => {
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes()));
  };
  switch (reason.effect) {
    case "cooldown": return { at: null, eligibleAt: addDays(today, reason.days ?? 0) };
    case "followup_task": return { at: addDays(today, reason.days ?? 0), eligibleAt: null };
    // Insatisfeito NOS (18 nov): fora de todas as campanhas durante X meses (12 por omissão); depois pode voltar.
    case "dissatisfied": return { at: null, eligibleAt: addMonths(today, reason.months ?? 12) };
    // Outra operadora (fidelizado ou renovou): a data é o fim da fidelização; contacto X meses antes (4 por omissão).
    case "loyalty_end":
    case "new_contract": {
      // Sem data (NS/NR): contacto daqui a X meses.
      if (!date) { const at = addMonths(today, reason.unknownMonths ?? 6); return { at, eligibleAt: at }; }
      const at = addMonths(date, -(reason.monthsBefore ?? 4));
      return { at: at > today ? at : today, eligibleAt: at };
    }
    default: return { at: null, eligibleAt: null };
  }
}

/** Etapas das oportunidades (catálogo, 3.1). As abertas seguem a regra dos sete dias. */
export const OPPORTUNITY_STAGES = [
  { id: "interest", label: "Interesse", open: true },
  { id: "survey", label: "Levantamento", open: true },
  { id: "proposal", label: "Proposta enviada", open: true },
  { id: "negotiation", label: "Em negociação", open: true },
  { id: "documents", label: "Aguarda docs", open: true },
  { id: "won", label: "Ganha", open: false },
  { id: "lost", label: "Perdida", open: false },
] as const;
export type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number]["id"];

/**
 * Regra dos sete dias (catálogo, 3.2): conta desde a última atividade; alerta preventivo ao 5.º dia,
 * atrasada ao 7.º. Nunca fecha a oportunidade sozinha.
 */
export function opportunityAlert(lastActivityAt: Date, now: Date, rules: OpportunityRules = DEFAULT_OPPORTUNITY_RULES): { days: number; level: "ok" | "warn" | "late" } {
  const days = Math.floor((now.getTime() - lastActivityAt.getTime()) / 86_400_000);
  return { days, level: days >= rules.lateDays ? "late" : days >= rules.warnDays ? "warn" : "ok" };
}

/** Nota automática da recusa por outra operadora: «Cliente da MEO até 30/09/2027, agendado contacto para 4 meses antes.» */
export function operatorRefusalNote(operator: string, endDate: string | null, monthsBefore: number, unknownMonths = 6): string {
  // 10 dez: compacto, para caber na mesma linha do resultado no histórico.
  const who = operator === NSNR ? "Operadora NS/NR" : operator;
  const months = (n: number) => `${n} ${n === 1 ? "mês" : "meses"}`;
  if (!endDate || endDate === NSNR) return `${who} · fim NS/NR · novo contacto daqui a ${months(unknownMonths)}`;
  const [y, m, d] = endDate.slice(0, 10).split("-");
  return `${who} até ${d}/${m}/${y} · novo contacto ${months(monthsBefore)} antes`;
}

/** Próxima ação (18 nov): só estes quatro, com data. A chamada volta à fila do comercial; os outros vão para a Agenda. */
export const FOLLOW_UPS = [
  { id: "call", label: "Follow-up chamada" }, { id: "sms", label: "Follow-up SMS" },
  { id: "email", label: "Follow-up email" }, { id: "whatsapp", label: "Follow-up WhatsApp" },
] as const;
export type FollowUp = (typeof FOLLOW_UPS)[number]["id"];
export const followUpLabel = (f: string) => FOLLOW_UPS.find((x) => x.id === f)?.label ?? f;

/** Estados de uma marcação de reunião (10/12/2026, lista do Leonardo; configurável nas Configurações). O primeiro é o de omissão. */
export const DEFAULT_MEETING_STATUSES = ["Pré-Agendado", "Agendado", "Não realizada", "Reagendada", "Cancelada"];
