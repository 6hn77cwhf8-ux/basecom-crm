import { eq } from "drizzle-orm";
import { z } from "zod";
import { DEFAULT_ATTEMPT_RULES, DEFAULT_OPERATORS, DEFAULT_OPPORTUNITY_RULES, DEFAULT_OUTCOMES, DEFAULT_REASONS, DEFAULT_TASK_TYPES, DEFAULT_MESSAGE_TEMPLATES, DEFAULT_PROPOSAL_CHANNELS, DEFAULT_SIGNATURE, DEFAULT_NOS_MULTIPLIERS, DEFAULT_NOS_REVENUE_PLANS, DEFAULT_CAMPAIGN_TAGS, DEFAULT_TAG_MIN_COMPANIES, DEFAULT_PRODUCTS, DEFAULT_HOLIDAYS, DEFAULT_SALE_REASONS, DEFAULT_PENDENCY_TYPES, DEFAULT_EXTERIORS, DEFAULT_SALE_VALUE_RULES, DEFAULT_COMMISSION_PLAN, DEFAULT_FIELD_COMMISSION_PLAN, DEFAULT_MEETING_STATUSES, DEFAULT_NOS_PROCESS_RULES, DEFAULT_EMAIL_CAMPAIGN, OPPORTUNITY_STAGES, unknownEmailFields } from "@basecom/shared";
import type { Db } from "./db/client.js";
import { auditLog, settings } from "./db/schema.js";
import { AuthError } from "./auth/errors.js";

/**
 * Configurações e valores iniciais. Os limites do Power Dialer foram aprovados (Fase 02);
 * as regras de entrada são propostas, editáveis pelo Administrador.
 */
/** Texto com campos do CRM: recusa campos que não existem (ex.: «{cargo}»). */
const fieldText = (max: number) => z.string().trim().min(1, "Há um texto vazio.").max(max).superRefine((t, ctx) => {
  const bad = unknownEmailFields(t);
  if (bad.length) ctx.addIssue({ code: "custom", message: `Campo desconhecido: ${bad.map((f) => `{${f}}`).join(", ")}. Os campos são {nome do contacto}, {empresa}, {nome} e {telemóvel}.` });
});
const emailTemplateSchema = z.object({ subject: fieldText(150), body: fieldText(3000) });
const OPEN_STAGES = OPPORTUNITY_STAGES.filter((s) => s.open).map((s) => s.id) as [string, ...string[]];
const emailCampaignSchema = z.object({
  intervalDays: z.number().int().min(1).max(60),
  sequences: z.object({ prospect: z.array(emailTemplateSchema).length(3), nos_client: z.array(emailTemplateSchema).length(3) }),
  buttons: z.object({ yes: z.string().trim().min(2).max(40), no: z.string().trim().min(2).max(40) }),
  replyText: fieldText(300),
  signatureRole: z.string().trim().min(2).max(120),
  signers: z.array(z.object({
    id: z.string().trim().min(1).max(40), name: z.string().trim().min(2).max(80),
    mailbox: z.union([z.literal(""), z.string().trim().toLowerCase().email("Caixa de email inválida.")]),
    phone: z.string().trim().max(30), active: z.boolean(),
  })).min(1).max(20).refine((l) => new Set(l.map((s) => s.id)).size === l.length, "Há pessoas repetidas na lista de quem assina."),
  stopStages: z.array(z.enum(OPEN_STAGES)).max(OPEN_STAGES.length),
  legalForms: z.array(z.string().trim().min(1).max(40)).max(60).optional(),
});

const commissionPlanSchema = z.object({
  pointsPerEuro: z.object({ NN: z.number().min(0).max(100), XSell: z.number().min(0).max(100), FID: z.number().min(0).max(100), Upsell: z.number().min(0).max(100) }),
  tiers: z.array(z.tuple([z.number().int().min(1).max(1_000_000), z.number().min(0).max(100_000)])).min(1).max(10)
    .refine((t) => t.every((x, i) => i === 0 || (x[0] > t[i - 1]![0] && x[1] >= t[i - 1]![1])), "Os escalões têm de subir em pontos e em valor."),
  perPointAbove: z.number().min(0).max(10),
  raaMin: z.number().min(0).max(100_000),
  penaltyPct: z.number().min(0).max(100),
  fcFactor: z.number().min(0).max(1),
  championPct: z.number().min(0).max(100),
  championMinNifs: z.number().int().min(1).max(1000),
  raaKinds: z.array(z.enum(["NN", "XSell", "FID", "Upsell"])).min(1).max(4).optional(),
  zeroBelow: z.number().min(0).max(100_000).optional(),
});

export const SETTINGS = {
  auth: {
    schema: z.object({
      maxFailedLogins: z.number().int().min(3).max(20),
      lockMinutes: z.number().int().min(1).max(1440),
      sessionHours: z.number().int().min(1).max(72),
    }),
    defaults: { maxFailedLogins: 5, lockMinutes: 15, sessionHours: 12 },
  },
  timeLimits: {
    schema: z.object({
      resultSeconds: z.number().int().min(5).max(120),
      nextCallSeconds: z.number().int().min(0).max(120),
      campaignSwitchMinutes: z.number().int().min(0).max(60),
      trainingMinutes: z.number().int().min(0).max(120),
      breakMinutes: z.number().int().min(0).max(120),
      /** Horas previstas por dia (ponto): saldo e hora de saída prevista. */
      dailyMinutes: z.number().int().min(0).max(720).default(480),
      saturdayMinutes: z.number().int().min(0).max(720).default(255),
      /** Office (WhatsApp, SMS, emails, contratos): limite por dia; ao chegar, passa sozinho a «A trabalhar». */
      officeMinutes: z.number().int().min(0).max(240).default(15),
      /** Em cliente: alerta ao Chefe de Equipa a cada X minutos (o tempo não tem limite). */
      clientAlertMinutes: z.number().int().min(1).max(240).default(10),
      /** Callback («Ligar mais tarde»): no máximo X meses à frente; mais do que isso é recusa (decisão de 17 nov). */
      callbackMaxMonths: z.number().int().min(1).max(12).default(1),
      /** Aviso ao Chefe de Equipa/Administrador só quando o resultado demora mais do que isto (18 nov: 100 s). */
      resultAlertSeconds: z.number().int().min(15).max(600).default(100),
      /** Chamadas mais curtas do que isto não contam para o rating (18 nov: 5 s). */
      shortCallSeconds: z.number().int().min(0).max(60).default(5),
      /** 23 nov: depois de guardar o resultado, «Iniciar chamada» fica inativo X segundos. */
      nextCallLockSeconds: z.number().int().min(0).max(30).default(3),
      /** 27 nov: «A trabalhar» parado fora do Ligar (sem mexer) volta sozinho ao Ligar ao fim de X minutos (0 = desligado). */
      idleReturnMinutes: z.number().int().min(0).max(60).default(3),
      /** 07/12/2026: duração de uma reunião do Gestor Comercial no calendário (50 min). */
      meetingMinutes: z.number().int().min(10).max(240).default(50),
      /** 18/12/2026 (Leonardo): oportunidade aberta de um colega tira a empresa do Ligar dos outros até X dias sem atividade. */
      colleagueOppDays: z.number().int().min(1).max(365).default(30),
    }),
    defaults: { resultSeconds: 15, nextCallSeconds: 10, campaignSwitchMinutes: 2, trainingMinutes: 5, breakMinutes: 24, dailyMinutes: 480, saturdayMinutes: 255, officeMinutes: 15, clientAlertMinutes: 10, callbackMaxMonths: 1, resultAlertSeconds: 100, shortCallSeconds: 5, nextCallLockSeconds: 3, idleReturnMinutes: 3, meetingMinutes: 50, colleagueOppDays: 30 },
  },
  /** Importação da base de empresas (documento «Importação e reconciliação», decisões de 10 nov). */
  importBase: {
    schema: z.object({
      /** Ex-comerciais: as empresas delas entram sem carteira (Basecom). */
      formerSales: z.array(z.string().min(1)).max(50),
      /** Nome que significa «sem carteira» na coluna Comercial Responsável. */
      noOwnerName: z.string().min(1),
      trialSize: z.number().int().min(10).max(5000),
      operators: z.object({ list: z.array(z.string().min(1)).min(1).max(50), aliases: z.record(z.string(), z.string()) }),
      /** Coluna do Excel → campo do CRM (guardado na última importação). */
      mapping: z.record(z.string(), z.string()),
    }),
    defaults: {
      formerSales: ["Rute Pereira", "Ana Margarida Almeida", "Ana"],
      noOwnerName: "Basecom",
      trialSize: 500,
      operators: DEFAULT_OPERATORS,
      mapping: {} as Record<string, string>,
    },
  },
  /** Catálogos operacionais (Fase 02, tópico 2): resultados, tentativas, motivos, oportunidades e tarefas. */
  catalogs: {
    schema: z.object({
      outcomes: z.array(z.object({
        id: z.string().min(1), label: z.string().min(1).max(80), active: z.boolean(),
        group: z.enum(["refuse", "callback", "noanswer", "proposal", "sale", "other"]),
        effect: z.enum(["no_answer", "busy", "voicemail", "wrong_number", "decisor_absent", "call_later", "not_interested", "interested", "proposal_sent", "negotiating", "sale", "company_closed", "do_not_contact", "other_wallet", "field_meeting"]),
      })).min(1),
      attempts: z.object({
        noAnswerRetryMinutes: z.number().int().min(1).max(1440), busyRetryMinutes: z.number().int().min(1).max(1440),
        maxAttemptsPerDay: z.number().int().min(1).max(20), maxAttemptsTotal: z.number().int().min(1).max(50), maxVoicemailsPerNumber: z.number().int().min(1).max(20),
        mobileFirst: z.boolean().default(true),
      }),
      reasons: z.array(z.object({
        id: z.string().min(1), label: z.string().min(1).max(120), active: z.boolean(),
        effect: z.enum(["cooldown", "loyalty_end", "new_contract", "followup_task", "company_closed", "dissatisfied", "recent_nos", "other"]),
        days: z.number().int().min(0).max(3650).optional(), months: z.number().int().min(1).max(60).optional(), monthsBefore: z.number().int().min(0).max(60).optional(), unknownMonths: z.number().int().min(0).max(60).optional(), contractMonths: z.number().int().min(1).max(120).optional(),
        contactAfterMonths: z.number().int().min(0).max(60).optional(),
      })).min(1),
      opportunities: z.object({ warnDays: z.number().int().min(1).max(60), lateDays: z.number().int().min(1).max(90), lostReopenDays: z.number().int().min(0).max(3650), docsTaskDays: z.number().int().min(1).max(60).default(2), channels: z.array(z.string().min(1).max(40)).min(1).max(12).default(DEFAULT_PROPOSAL_CHANNELS), refusalMinDays: z.number().int().min(0).max(3650).default(45) }),
      taskTypes: z.array(z.string().min(1).max(60)).min(1),
    }),
    defaults: { outcomes: DEFAULT_OUTCOMES, attempts: DEFAULT_ATTEMPT_RULES, reasons: DEFAULT_REASONS, opportunities: DEFAULT_OPPORTUNITY_RULES, taskTypes: DEFAULT_TASK_TYPES },
  },
  /** Mensagens rápidas (17 nov): modelos para WhatsApp, SMS e email. */
  /** Multiplicadores da Receita NOS (só gerência): valor em € do Pipeline do Administrador. */
  /** Tags de campanha (23 nov): lista por grupos e mínimo de empresas para usar numa campanha. */
  tags: {
    schema: z.object({
      groups: z.array(z.object({ name: z.string().trim().min(1).max(40), tags: z.array(z.string().trim().min(1).max(60)).max(100) })).min(1).max(20),
      minCompanies: z.number().int().min(0).max(100_000),
      /** 03 dez: tags prioritárias — empresas com estas tags passam à frente de tudo no Ligar, para todas as comerciais. */
      priorityTags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    }),
    defaults: { groups: DEFAULT_CAMPAIGN_TAGS, minCompanies: DEFAULT_TAG_MIN_COMPANIES },
  },
  /** Vendas (Arranque B, 07/12): produtos NOS, motivos das mudanças de estado, pendências e regra da FID incompleta. */
  sales: {
    schema: z.object({
      products: z.array(z.object({
        id: z.string().min(1).max(40), name: z.string().trim().min(1).max(60), active: z.boolean(), quantity: z.boolean(),
        group: z.enum(["pack", "addon", "central", "mobile", "im", "tv", "digital", "alarm"]),
        options: z.array(z.string().trim().min(1).max(30)).max(10).optional(), note: z.string().max(120).optional(),
      })).min(1).max(100),
      reasons: z.object({
        not_activated: z.array(z.string().trim().min(1).max(80)).min(1), cancelled: z.array(z.string().trim().min(1).max(80)).min(1),
        deactivated: z.array(z.string().trim().min(1).max(80)).min(1), badConduct: z.array(z.string().trim().min(1).max(80)).min(1),
      }),
      pendencyTypes: z.array(z.object({ id: z.string().min(1).max(40), label: z.string().trim().min(1).max(100), days: z.number().int().min(0).max(120).nullable(), exteriors: z.boolean().optional(), active: z.boolean() })).min(1).max(40),
      exteriors: z.object({ networks: z.array(z.string().trim().min(1).max(40)).min(1).max(10), states: z.array(z.object({ id: z.string().trim().min(1).max(4), description: z.string().max(200), days: z.array(z.number().int().min(0).max(365).nullable()) })).min(1).max(10) }),
      fidDivisor: z.number().int().min(1).max(36),
      /** Avisar o comercial N dias úteis antes do prazo (e no próprio dia). Decisão de 07/12/2026: véspera e no dia. */
      pendencyWarnDays: z.number().int().min(0).max(10).default(1),
    }),
    defaults: { products: DEFAULT_PRODUCTS, reasons: DEFAULT_SALE_REASONS, pendencyTypes: DEFAULT_PENDENCY_TYPES, exteriors: DEFAULT_EXTERIORS, fidDivisor: DEFAULT_SALE_VALUE_RULES.fidDivisor, pendencyWarnDays: 1 },
  },
  holidays: {
    schema: z.object({
      fixed: z.array(z.object({ date: z.string().regex(/^\d{2}-\d{2}$/), label: z.string().trim().min(1).max(60) })).max(40),
      goodFriday: z.boolean(), corpusChristi: z.boolean(),
      extra: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), label: z.string().trim().min(1).max(60) })).max(100),
    }),
    defaults: DEFAULT_HOLIDAYS,
  },
  /** Plano de comissões dos comerciais (documento de faturação, secção 2; aprovado a 9–10 nov 2026). */
  commissions: { schema: commissionPlanSchema, defaults: DEFAULT_COMMISSION_PLAN },
  /** 15/12/2026: plano do vendedor de rua, para todos os Gestores Comerciais (PDF «O seu plano comissional»). */
  commissionsField: { schema: commissionPlanSchema, defaults: DEFAULT_FIELD_COMMISSION_PLAN },
  nosRevenue: {
    schema: z.object({
      NN: z.number().min(0).max(50), XSell: z.number().min(0).max(50), FID: z.number().min(0).max(50), Upsell: z.number().min(0).max(50),
      /** 16/12/2026: planos por escalões de NN do ciclo da empresa (2027: plano oficial da NOS). */
      plans: z.array(z.object({
        fromCycle: z.string().regex(/^C\d{1,2}\/\d{4}$/, "Ciclo no formato C1/2027."),
        tiers: z.array(z.object({ minNN: z.number().min(0).max(1_000_000), m: z.object({ NN: z.number().min(0).max(50), XSell: z.number().min(0).max(50), FID: z.number().min(0).max(50), Upsell: z.number().min(0).max(50) }) })).min(1).max(10)
          .refine((t) => t[0]!.minNN === 0 && t.every((x, i) => i === 0 || x.minNN > t[i - 1]!.minNN), "O primeiro escalão começa em 0 € e os seguintes têm de subir."),
      })).max(10).default(DEFAULT_NOS_REVENUE_PLANS),
    }),
    defaults: { ...DEFAULT_NOS_MULTIPLIERS, plans: DEFAULT_NOS_REVENUE_PLANS },
  },
  /** 16/12/2026: correspondência do export de processos da NOS — texto do «Estado Processo» e do «Tipo Movimento». */
  nosProcessRules: {
    schema: z.object({
      states: z.record(z.string().trim().min(1).max(60), z.enum(["concluded", "in_progress", "pending", "cancelled"])).refine((r) => Object.keys(r).length > 0, "Indique pelo menos um estado."),
      kinds: z.record(z.string().trim().min(1).max(60), z.enum(["NN", "XSell", "FID", "Upsell"])).refine((r) => Object.keys(r).length > 0, "Indique pelo menos um tipo."),
    }),
    defaults: DEFAULT_NOS_PROCESS_RULES,
  },
  /** 16/12/2026: avisos de dados — L2B que muda de repente (× fator ou mais, para cima ou para baixo) na importação e na ficha. */
  alerts: {
    schema: z.object({ l2bJumpFactor: z.number().min(1.5).max(50) }),
    defaults: { l2bJumpFactor: 3 },
  },
  /** 16/12/2026: Solicitações — tipos (sem subtipos) e dias úteis sem movimento até avisar o responsável e o Administrador. */
  tickets: {
    schema: z.object({ types: z.array(z.string().trim().min(1).max(40)).min(1).max(30), staleBusinessDays: z.number().int().min(1).max(30) }),
    defaults: { types: ["Pendente", "Portabilidade", "Cancelamento", "Reclamação", "Refazer VPro", "Avaria"], staleBusinessDays: 2 },
  },
  /** 10/12/2026: marcações de reuniões — estados (o primeiro é o de omissão; «Cancelada» cancela a tarefa na Agenda). */
  meetings: {
    schema: z.object({ statuses: z.array(z.string().trim().min(1).max(40)).min(1).max(12) }),
    defaults: { statuses: DEFAULT_MEETING_STATUSES },
  },
  /** 28/12/2026: prospeção por email (2.ª parte) — textos aprovados pelo Administrador, quem assina e etapas que param os emails. */
  emailCampaign: {
    schema: emailCampaignSchema,
    defaults: DEFAULT_EMAIL_CAMPAIGN,
  },
  messages: {
    schema: z.object({
      templates: z.array(z.object({ id: z.string().min(1).max(40), label: z.string().trim().min(2).max(60), text: z.string().trim().min(5).max(1000), active: z.boolean() })).min(1),
      signature: z.string().max(600).default(DEFAULT_SIGNATURE),
    }),
    defaults: { templates: DEFAULT_MESSAGE_TEMPLATES, signature: DEFAULT_SIGNATURE },
  },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;

export async function getSetting<K extends SettingKey>(db: Db, key: K): Promise<SettingValue<K>> {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, key) });
  const parsed = SETTINGS[key].schema.safeParse(row?.value);
  const v = (parsed.success ? parsed.data : SETTINGS[key].defaults) as SettingValue<K>;
  // Resultados novos (ex.: «Agendar reunião», 07/12/2026) aparecem também nos catálogos já gravados.
  if (key === "catalogs") {
    const c = v as SettingValue<"catalogs">;
    // 07/12/2026: «comercial de rua» passou a «Gestor Comercial» (o nome antigo gravado também muda).
    // 10/12/2026: «Agendar reunião» passou do grupo Proposta para Outro.
    const outcomes = c.outcomes.map((o) => (o.id === "field_meeting" && ["Agendar reunião (comercial de rua)", "Agendar reunião (G Comercial)"].includes(o.label) ? { ...o, label: "Agendar reunião (Gestor Comercial)" } : o))
      .map((o) => (o.id === "field_meeting" && o.group !== "other" ? { ...o, group: "other" as const } : o));
    const missing = DEFAULT_OUTCOMES.filter((d) => !outcomes.some((o) => o.id === d.id));
    if (missing.length || outcomes.some((o, i) => o !== c.outcomes[i])) return { ...c, outcomes: [...outcomes, ...missing] } as SettingValue<K>;
  }
  return v;
}

export async function getAllSettings(db: Db) {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(SETTINGS) as SettingKey[]) out[k] = await getSetting(db, k);
  return out;
}

export async function setSetting(db: Db, key: SettingKey, value: unknown, userId: string) {
  const v = SETTINGS[key].schema.parse(value);
  if (key === "catalogs") checkCatalogs(v as SettingValue<"catalogs">);
  await db.insert(settings).values({ key, value: v, updatedBy: userId })
    .onConflictDoUpdate({ target: settings.key, set: { value: v, updatedAt: new Date(), updatedBy: userId } });
  await db.insert(auditLog).values({ userId, action: "configuracao_alterada", entity: "settings", entityId: key, details: JSON.stringify(v) });
  return v;
}

/**
 * Regras estruturais dos catálogos: o Administrador muda nomes, ativa/desativa e cria motivos,
 * mas não apaga resultados nem muda o que cada um faz; os identificadores não se repetem; os prazos são coerentes.
 */
export function checkCatalogs(v: SettingValue<"catalogs">) {
  const bad = (m: string): never => { throw new AuthError(400, m); };
  for (const d of DEFAULT_OUTCOMES) {
    const o = v.outcomes.find((x) => x.id === d.id);
    if (!o) bad(`O resultado «${d.label}» não pode ser apagado (pode ser desativado).`);
    if (o!.effect !== d.effect || o!.group !== d.group) bad(`O que o resultado «${d.label}» faz não pode ser mudado.`);
  }
  const ids = v.reasons.map((r) => r.id);
  if (new Set(ids).size !== ids.length) bad("Há motivos repetidos.");
  if (!v.reasons.some((r) => r.active)) bad("Tem de haver pelo menos um motivo ativo.");
  if (v.opportunities.warnDays >= v.opportunities.lateDays) bad("O alerta das oportunidades tem de vir antes do prazo de atrasada.");
}

/** Todas as tags de campanha (os nomes, sem os grupos). */
export function tagNames(v: SettingValue<"tags">) {
  return v.groups.flatMap((g) => g.tags);
}
