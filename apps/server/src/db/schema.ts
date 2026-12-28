import type { EmailCampaignConfig } from "@basecom/shared";
import { pgTable, uuid, text, timestamp, pgEnum, boolean, integer, jsonb, numeric, date, serial, index, uniqueIndex, customType, primaryKey } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** Perfis aprovados (Fase 02, matriz de permissões). */
/** lead_loader (07/12/2026): «Carregador de leads» — só cria empresas novas; não vê nem tira dados. */
export const roleEnum = pgEnum("role", ["admin", "team_lead", "sales", "lead_loader"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  role: roleEnum("role").notNull(),
  /** Gestor Comercial (07/12/2026): perfil Comercial sem o Ligar automático. */
  fieldSales: boolean("field_sales").notNull().default(false),
  /** Gestor Comercial: zonas (distritos, concelhos ou localidades) para escolher a quem vai uma reunião. */
  zones: text("zones").array().notNull().default([]),
  active: boolean("active").notNull().default(true),
  /** Data de admissão: a fase de carreira muda sozinha a partir dela. */
  hiredAt: timestamp("hired_at", { withTimezone: true }),
  /** Tema escolhido pela pessoa (17 nov): light | dark | auto. */
  theme: text("theme").notNull().default("light"),
  /** Foto da pessoa (imagem pequena em data URL, até ~150 KB), usada no Pipeline e no menu. */
  photo: text("photo"),
  /** Assinatura das mensagens (19 nov): cargo, telemóvel e email profissional, como no cartão de visita. */
  jobTitle: text("job_title"),
  mobile: text("mobile"),
  workEmail: text("work_email"),
  passwordHash: text("password_hash"),
  /** Segredo do Microsoft Authenticator, encriptado. Nulo até a 2FA estar ativa. */
  totpSecretEnc: text("totp_secret_enc"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  /** Palavra-passe provisória: tem de ser trocada na próxima entrada. */
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  /** Campanha de Novos clientes em que o comercial trabalha, decidida pelo Administrador. */
  dialerCampaignId: uuid("dialer_campaign_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Passo intermédio do login: palavra-passe certa, falta o código 2FA. Dura 5 minutos. */
export const authChallenges = pgTable("auth_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: uuid("user_id").notNull().references(() => users.id),
  /** Segredo proposto durante a ativação da 2FA (encriptado), antes de confirmado. */
  pendingTotpSecretEnc: text("pending_totp_secret_enc"),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Sessões abertas (uma por aparelho). O Administrador pode terminar a de um aparelho perdido. */
export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: uuid("user_id").notNull().references(() => users.id),
  device: text("device"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** Registo de auditoria: quem fez o quê e quando. Nunca se apaga. */
export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id),
  action: text("action").notNull(),
  entity: text("entity"),
  entityId: text("entity_id"),
  details: text("details"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

/** Configurações editáveis pelo Administrador (chave → valor). */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id),
});

/* ───────────── Fase 2: Empresas ───────────── */

/** Cliente NOS ou prospeto (folhas NC e NN da base). */
export const accountTypeEnum = pgEnum("account_type", ["client", "prospect"]);
/** NC por omissão; FC só por alteração manual (conta 50 %). */
export const walletKindEnum = pgEnum("wallet_kind", ["NC", "FC"]);

export const importBatches = pgTable("import_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Número do lote, mostrado no ecrã («Lote 3»). */
  number: serial("number").notNull(),
  kind: text("kind").notNull(),
  fileName: text("file_name").notNull(),
  fileSha256: text("file_sha256").notNull(),
  /** O ficheiro original fica guardado com o lote, para consulta e auditoria. */
  fileData: bytea("file_data").notNull(),
  /** preview → committed → reverted (ou discarded, se nunca foi gravado). */
  status: text("status").notNull().default("preview"),
  options: jsonb("options").notNull(),
  summary: jsonb("summary").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  committedAt: timestamp("committed_at", { withTimezone: true }),
  revertedAt: timestamp("reverted_at", { withTimezone: true }),
});

export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  nif: text("nif").notNull().unique(),
  nifValid: boolean("nif_valid").notNull().default(true),
  name: text("name").notNull(),
  /** Nome limpo para comparar duplicados. */
  nameKey: text("name_key").notNull(),
  accountType: accountTypeEnum("account_type").notNull(),
  size: text("size"),
  employeesBand: text("employees_band"),
  /** Mensalidade contratada com a NOS (Valor L2B). */
  l2bMonthly: numeric("l2b_monthly", { precision: 12, scale: 2 }),
  loyaltyEnd: date("loyalty_end"),
  address: text("address"),
  postalCode: text("postal_code"),
  locality: text("locality"),
  municipality: text("municipality"),
  operator: text("operator"),
  economicGroup: text("economic_group"),
  /** Dono da carteira; nulo = sem carteira («Basecom»). */
  ownerId: uuid("owner_id").references(() => users.id),
  walletKind: walletKindEnum("wallet_kind").notNull().default("NC"),
  /** NC/FC identificado: sempre nas empresas em carteira; nos clientes sem carteira, o comercial tem de identificar. */
  walletKindConfirmed: boolean("wallet_kind_confirmed").notNull().default(false),
  /**
   * O CRM manda (revisão de 13 nov): morada editada no CRM → a importação deixa de a alterar;
   * contactos/nomes editados no CRM ou já confirmados numa chamada atendida → a importação deixa de os alterar.
   */
  addressEditedAt: timestamp("address_edited_at", { withTimezone: true }),
  /** L2B (mensalidade e meses de permanência) corrigido no CRM: a importação deixa de o alterar (18 nov). */
  l2bEditedAt: timestamp("l2b_edited_at", { withTimezone: true }),
  /** Passou a ex-cliente no CRM: a importação não volta a pôr o estado do portal (18 nov). */
  statusEditedAt: timestamp("status_edited_at", { withTimezone: true }),
  /** 10 dez: dados da empresa/serviços editados na ficha — a importação deixa de alterar esses campos. */
  dataEditedAt: timestamp("data_edited_at", { withTimezone: true }),
  /** Recusa «Insatisfeito NOS»: fora de todas as campanhas até esta data (12 meses por omissão). */
  dissatisfiedUntil: date("dissatisfied_until"),
  contactsLockedAt: timestamp("contacts_locked_at", { withTimezone: true }),
  /** RGPD: nunca é reativada por uma importação. */
  doNotContact: boolean("do_not_contact").notNull().default(false),
  /** 28/12/2026: pediu para não receber emails. Só trava os emails (o Ligar continua) e nenhuma importação a retira. */
  doNotEmail: boolean("do_not_email").notNull().default(false),
  /** Empresa encerrada (resultado «Empresa encerrada»): sai de todas as campanhas. */
  inactive: boolean("inactive").notNull().default(false),
  /** Não entra em campanhas antes desta data (prazo de reutilização do motivo de recusa). */
  campaignEligibleFrom: date("campaign_eligible_from"),
  /**
   * 10/12/2026: recontacto depois de uma recusa com prazo. Nessa data a empresa entra na fila «Recontactos» do Ligar
   * (qualquer comercial de atendimento; as de carteira só o dono), à frente e com aviso. O motivo é o texto do aviso.
   */
  recontactAt: date("recontact_at"),
  recontactReason: text("recontact_reason"),
  /** Duplicado provável (nome parecido + telefone ou código postal): lista de revisão. */
  needsReview: text("needs_review"),
  district: text("district"),
  sector: text("sector"),
  annualRevenue: numeric("annual_revenue", { precision: 14, scale: 2 }),
  locationsPotential: text("locations_potential"),
  /** Serviços NOS do cliente (folha «Lista Famílias»: VM, DM, IM, VF, DF, IF, TV, IT, Alarmes). */
  rgu: jsonb("rgu").$type<Record<string, number>>(),
  product: text("product"),
  technology: text("technology"),
  loyaltyMonths: integer("loyalty_months"),
  /** Dados do portal NOS: CLIENTE, EX-CLIENTE ou PROSPECT; mês de saída da NOS. */
  portalStatus: text("portal_status"),
  nosExitMonth: text("nos_exit_month"),
  /** Campanha NBO do portal, com a oferta («Campanha — Oferta»). */
  nboCampaign: text("nbo_campaign"),
  /** Tags da base (23 nov): as de campanha (lista nas Configurações) e as de origem (ex.: «Nome via nif.pt»). */
  /** 03 dez: data de constituição da empresa (coluna «Data de constituição» do Excel): o comercial vê-a na ficha e no Ligar. */
  foundedOn: date("founded_on"),
  tags: text("tags").array().notNull().default([]),
  /** 03 dez: tags que o CRM tirou (venda, fim da prioridade, Administrador): uma importação não as volta a pôr. */
  tagsRemoved: text("tags_removed").array().notNull().default([]),
  lastSourceYear: integer("last_source_year"),
  sources: text("sources"),
  batchId: uuid("batch_id").references(() => importBatches.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("companies_name_key_idx").on(t.nameKey), index("companies_owner_idx").on(t.ownerId), index("companies_postal_idx").on(t.postalCode), index("companies_district_idx").on(t.district), index("companies_sector_idx").on(t.sector), index("companies_tags_idx").using("gin", t.tags)]);

/** Telefones e emails da empresa. Um número marcado «Incorreto» nunca é reativado por importação. */
export const companyContacts = pgTable("company_contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  /** Telefone em 9 algarismos ou email em minúsculas. */
  value: text("value").notNull(),
  phoneType: text("phone_type"),
  personName: text("person_name"),
  salutation: text("salutation"),
  isPrimary: boolean("is_primary").notNull().default(false),
  status: text("status").notNull().default("valid"),
  /** Número em quarentena (18 nov): «Não atende permanentemente» / «Voicemail permanente». */
  statusNote: text("status_note"),
  /** Desde quando se contam as tentativas sem resposta deste número (volta a zero quando a empresa entra em quarentena). */
  noReplyResetAt: timestamp("no_reply_reset_at", { withTimezone: true }),
  batchId: uuid("batch_id").references(() => importBatches.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("company_contacts_value_idx").on(t.value), index("company_contacts_company_idx").on(t.companyId)]);

/** Histórico da empresa: notas importadas, campanhas antigas e, mais tarde, resultados de chamadas. */
export const companyNotes = pgTable("company_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  userId: uuid("user_id").references(() => users.id),
  batchId: uuid("batch_id").references(() => importBatches.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("company_notes_company_idx").on(t.companyId)]);

/** Zona de preparação: cada linha do ficheiro com o resultado previsto, antes de gravar. */
export const importRows = pgTable("import_rows", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").notNull().references(() => importBatches.id, { onDelete: "cascade" }),
  sheet: text("sheet").notNull(),
  rowNumber: integer("row_number").notNull(),
  nif: text("nif"),
  name: text("name"),
  /** new | update | duplicate_review | nif_to_verify | blocked | review | rejected */
  result: text("result").notNull(),
  detail: text("detail"),
  data: jsonb("data").notNull(),
  /** Valores anteriores numa atualização, para anular o lote. */
  before: jsonb("before"),
  companyId: uuid("company_id"),
}, (t) => [index("import_rows_batch_idx").on(t.batchId)]);

/**
 * Histórico de carteira (fluxo 5.2): cada atribuição, transferência, devolução ou conquista.
 * As transferências valem a partir do início de um ciclo; ficam «agendadas» até essa data.
 */
export const walletChanges = pgTable("wallet_changes", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  fromOwnerId: uuid("from_owner_id").references(() => users.id),
  /** Nulo = sem carteira («Basecom»). */
  toOwnerId: uuid("to_owner_id").references(() => users.id),
  /** import | transfer | release | conquest */
  kind: text("kind").notNull(),
  effectiveFrom: date("effective_from").notNull(),
  /** scheduled | applied | cancelled */
  status: text("status").notNull(),
  reason: text("reason"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
}, (t) => [index("wallet_changes_company_idx").on(t.companyId), index("wallet_changes_status_idx").on(t.status, t.effectiveFrom)]);

/* ───────────── Fase 3: Trabalho comercial ───────────── */

/**
 * Campanhas: «Novos clientes» (Power Dialer) ou «Clientes atuais» (Preview Dialer).
 * Os filtros escolhem as empresas; o script tem campos automáticos ({comercial}, {empresa}, {decisor1}, {decisor2}).
 */
export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** new = Novos clientes (Power Dialer) · current = Clientes atuais (Preview Dialer) */
  mode: text("mode").notNull(),
  /** active | paused | ended — só o Chefe de Equipa ou o Administrador pausam ou param. */
  status: text("status").notNull().default("active"),
  /** Passo 1 · abertura (pede o responsável e confirma o decisor). */
  script: text("script").notNull().default(""),
  /** Passo 2 · apresentação a empresas sem serviços NOS (NN) e a clientes NOS. Vazio = texto por omissão. */
  scriptPitchNew: text("script_pitch_new"),
  scriptPitchCurrent: text("script_pitch_current"),
  /** power = encadeia sozinho (por omissão) · preview = mostra a empresa e espera que o comercial ligue (só campanhas de clientes atuais). */
  dialMode: text("dial_mode").notNull().default("power"),
  filters: jsonb("filters").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const campaignMembers = pgTable("campaign_members", {
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id),
}, (t) => [index("campaign_members_user_idx").on(t.userId)]);

/** Uma empresa numa campanha: estado, tentativas e próxima tentativa. */
export const campaignEntries = pgTable("campaign_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  /** Nulo = conjunto comum da campanha; preenchido = só esse comercial (a sua carteira ou «Agendar para mim»). */
  assignedTo: uuid("assigned_to").references(() => users.id),
  /** pending | done | exhausted | removed */
  status: text("status").notNull().default("pending"),
  nextAt: timestamp("next_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  lastOutcome: text("last_outcome"),
  /** Reserva enquanto um comercial a tem no ecrã (evita duas pessoas a ligar à mesma empresa). */
  lockedBy: uuid("locked_by").references(() => users.id),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  /** Todos os números sem resposta (18 nov): vai para o fim da fila e só sai quando não houver empresas por contactar. */
  quarantined: boolean("quarantined").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("campaign_entries_queue_idx").on(t.campaignId, t.status, t.nextAt), index("campaign_entries_company_idx").on(t.companyId)]);

/** Chamadas: início e fim, resultado, motivo, comentários e feedback de outra operadora. */
export const calls = pgTable("calls", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
  entryId: uuid("entry_id").references(() => campaignEntries.id, { onDelete: "set null" }),
  userId: uuid("user_id").notNull().references(() => users.id),
  contactId: uuid("contact_id").references(() => companyContacts.id, { onDelete: "set null" }),
  phone: text("phone"),
  /** new | current | wallet | ficha | agenda — de onde foi feita a chamada. */
  source: text("source").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  outcomeId: text("outcome_id"),
  effect: text("effect"),
  reasonId: text("reason_id"),
  comment: text("comment"),
  details: jsonb("details"),
  savedAt: timestamp("saved_at", { withTimezone: true }),
  /** Segundos entre o fim da chamada e o registo do resultado (limite: 15 s, configurável). */
  resultSeconds: integer("result_seconds"),
  /** Vindos da app Android (Fase 4): duração real da conversa e se foi atendida (duração > 0 no registo do telemóvel). */
  durationSeconds: integer("duration_seconds"),
  answered: boolean("answered"),
  /** app = início/fim informados pelo telemóvel · manual = botões do CRM */
  via: text("via").notNull().default("manual"),
}, (t) => [index("calls_company_idx").on(t.companyId), index("calls_user_idx").on(t.userId, t.startedAt), index("calls_entry_idx").on(t.entryId)]);

/** Oportunidades (catálogo 3): Interesse → Levantamento → Proposta → Negociação → Documentos → Ganha/Perdida. */
export const opportunities = pgTable("opportunities", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  /** interest | survey | proposal | negotiation | documents | won | lost */
  stage: text("stage").notNull(),
  services: text("services"),
  lostReasonId: text("lost_reason_id"),
  /** Código da oportunidade no programa da NOS (7 algarismos). */
  nosOp: text("nos_op"),
  /** Tipos de venda e valor de cada um em €/mês (até 2: FID + XSell ou FID + Upsell; NN sozinho). */
  saleTypes: jsonb("sale_types").$type<Partial<Record<"NN" | "FID" | "XSell" | "Upsell", number>>>(),
  /** Valor proposto (€/mês) para o Pipeline: soma dos valores por tipo. */
  proposedValue: numeric("proposed_value", { precision: 12, scale: 2 }),
  /** Canal por onde a proposta foi enviada (Email, WhatsApp, SMS, Em chamada, Presencial — configurável). */
  sentChannel: text("sent_channel"),
  /** Quando entrou na etapa atual (lembrete automático em «Aguarda docs»). */
  stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  /** Venda confirmada ao cêntimo (23 nov): tipos e valor vendidos (a proposta fica em saleTypes/proposedValue). */
  soldTypes: jsonb("sold_types").$type<Partial<Record<"NN" | "FID" | "XSell" | "Upsell", number>>>(),
  soldValue: numeric("sold_value", { precision: 12, scale: 2 }),
  /** Quem fechou e onde (pipeline | client | call): os fechos no Pipeline e no Em cliente contam no dia (23 nov). */
  closedBy: uuid("closed_by").references(() => users.id),
  closedVia: text("closed_via"),
}, (t) => [index("opportunities_company_idx").on(t.companyId), index("opportunities_owner_idx").on(t.ownerId, t.stage)]);

/** Tarefas (catálogo 7): criadas à mão ou automaticamente por chamadas, motivos e oportunidades. */
export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  assignedTo: uuid("assigned_to").notNull().references(() => users.id),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  /** open | done | cancelled */
  status: text("status").notNull().default("open"),
  description: text("description"),
  origin: text("origin").notNull(),
  callId: uuid("call_id").references(() => calls.id, { onDelete: "set null" }),
  opportunityId: uuid("opportunity_id").references(() => opportunities.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  doneAt: timestamp("done_at", { withTimezone: true }),
}, (t) => [index("tasks_user_idx").on(t.assignedTo, t.status, t.dueAt), index("tasks_company_idx").on(t.companyId)]);

/**
 * Registo de tempos e de ponto (catálogo, secção 14): cada período num estado.
 * working = A trabalhar · training = Formação · break = Intervalo · switch = Mudança de campanha.
 * O primeiro período do dia é a entrada; o fim do último é a saída. Registo inalterável:
 * correções do Administrador ficam com justificação e autor (ainda por fazer).
 */
export const timeEntries = pgTable("time_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id),
  state: text("state").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  /** Último sinal de vida da aplicação: se fechar sem sair, o período termina aqui. */
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  /** Quem pôs neste estado, se não foi o próprio (formação marcada pelo Chefe de Equipa ou Administrador). */
  setBy: uuid("set_by").references(() => users.id),
  /** «Em cliente»: empresa, código da oportunidade na NOS (7 algarismos) e tipo de trabalho (proposal | sale). */
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  opCode: text("op_code"),
  workKind: text("work_kind"),
  /** 16 dez: «device» quando o período abriu com um toque na app Android (o ponto começa no 1.º toque do dia). */
  source: text("source").notNull().default("desktop"),
}, (t) => [index("time_entries_user_idx").on(t.userId, t.startedAt)]);

/**
 * Avisos (catálogo, secção 14): resultado registado fora do prazo → Chefe de Equipa (e Administrador, enquanto não há equipas);
 * intervalo acima do limite → Administrador. Cada pessoa vê os seus.
 */
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** result_late | break_over | training_over | switch_over */
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  aboutUserId: uuid("about_user_id").references(() => users.id, { onDelete: "set null" }),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  /** Para não repetir o mesmo aviso no mesmo dia (ex.: «break_over:2026-11-12:<pessoa>»). */
  dedupeKey: text("dedupe_key"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
}, (t) => [index("notifications_user_idx").on(t.userId, t.readAt), uniqueIndex("notifications_dedupe_idx").on(t.userId, t.dedupeKey)]);

/** Equipas (Configurações → Equipas): cada uma com um Chefe de Equipa; cada comercial pertence a uma equipa no máximo. */
export const teams = pgTable("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  leadId: uuid("lead_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const teamMembers = pgTable("team_members", {
  teamId: uuid("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
}, (t) => [uniqueIndex("team_members_user_idx").on(t.userId)]);

/**
 * Telemóveis emparelhados (Fase 4, app BASECOM no Android): um por comercial.
 * O token fica guardado só como hash; o telemóvel envia-o em cada pedido.
 */
export const devices = pgTable("devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  model: text("model"),
  tokenHash: text("token_hash").notNull().unique(),
  pairedAt: timestamp("paired_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [index("devices_user_idx").on(t.userId)]);

/** Código de 6 algarismos para emparelhar o telemóvel (válido 10 minutos, uma vez). */
export const pairingCodes = pgTable("pairing_codes", {
  code: text("code").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Pedidos do CRM ao telemóvel: «liga para este número». */
export const phoneCommands = pgTable("phone_commands", {
  id: uuid("id").primaryKey().defaultRandom(),
  deviceId: uuid("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  callId: uuid("call_id").references(() => calls.id, { onDelete: "cascade" }),
  number: text("number").notNull(),
  /** dial = marcar o número · hangup = desligar a chamada em curso («Desligar» no CRM) · sms = abrir a mensagem no telemóvel */
  kind: text("kind").notNull().default("dial"),
  /** Texto da SMS (só em kind = sms). */
  text: text("text"),
  /** Empresa da SMS (20 nov: a app envia sozinha e o resultado fica no histórico desta empresa). */
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  /** pending | sent | done | failed (answer: o telemóvel não deixou; motivo em text) | expired */
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
}, (t) => [index("phone_commands_device_idx").on(t.deviceId, t.status)]);

/** Chamadas recebidas no telemóvel do comercial (aviso «Chamada a entrar» e contagem «Recebidas»). */
export const incomingCalls = pgTable("incoming_calls", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  number: text("number").notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  ringingAt: timestamp("ringing_at", { withTimezone: true }).notNull().defaultNow(),
  answered: boolean("answered"),
  /** Quando o comercial atendeu no telemóvel (abre a janela de chamada no CRM). */
  answeredAt: timestamp("answered_at", { withTimezone: true }),
  durationSeconds: integer("duration_seconds"),
  endedAt: timestamp("ended_at", { withTimezone: true }),
}, (t) => [index("incoming_calls_user_idx").on(t.userId, t.ringingAt)]);

/**
 * Vendas (Arranque B, 07/12/2026): uma venda por oportunidade ganha, com linhas «produto × quantidade».
 * O comercial regista logo no «Ganha»; os estados seguem o fluxo 3 (Vendida → Em ativação → Ativa → Desativada).
 */
export const sales = pgTable("sales", {
  id: uuid("id").primaryKey().defaultRandom(),
  opportunityId: uuid("opportunity_id").notNull().references(() => opportunities.id, { onDelete: "cascade" }),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  /** O comercial que fez a venda (as vendas ficam dele mesmo que a carteira mude). */
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  /** NC ou FC no momento da venda (FC conta 50 %). */
  walletKind: text("wallet_kind").notNull(),
  nosOp: text("nos_op"),
  /** 14/12/2026: serviços incluídos na venda, por categoria do RGU (VM, DM, IM, VF, DF, IF, TV, IT, Alarmes) × quantidade. Na ativação substituem o RGU da empresa. */
  services: jsonb("services").$type<Record<string, number>>(),
  /** RGU da empresa antes de a venda o substituir (na ativação). Num CB Total de toda a venda, volta a este. */
  rguBefore: jsonb("rgu_before").$type<Record<string, number> | null>(),
  /** Quando a venda substituiu o RGU (null = ainda não substituiu). */
  rguAppliedAt: timestamp("rgu_applied_at", { withTimezone: true }),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("sales_opportunity_idx").on(t.opportunityId), index("sales_company_idx").on(t.companyId), index("sales_owner_idx").on(t.ownerId)]);

export const saleLines = pgTable("sale_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  saleId: uuid("sale_id").notNull().references(() => sales.id, { onDelete: "cascade" }),
  /** NN | XSell | FID | Upsell */
  kind: text("kind").notNull(),
  productId: text("product_id").notNull(),
  /** Nome do produto no momento da venda (a lista pode mudar). */
  productName: text("product_name").notNull(),
  option: text("option"),
  quantity: integer("quantity").notNull().default(1),
  /** Mensalidade nova da linha (total, €/mês). */
  monthly: numeric("monthly", { precision: 12, scale: 2 }).notNull(),
  previousMonthly: numeric("previous_monthly", { precision: 12, scale: 2 }),
  contractMonths: integer("contract_months").notNull(),
  monthsLeft: integer("months_left"),
  /** Valor concluído previsto (€/mês) até chegar a Receita Ponderada do RUN. */
  value: numeric("value", { precision: 12, scale: 2 }).notNull(),
  /** sold | activating | active | deactivated | cancelled | not_activated */
  state: text("state").notNull().default("sold"),
  stateReason: text("state_reason"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  activatedOn: date("activated_on"),
  /** Ciclo da data de ativação (ex.: C13/2026): é aí que a linha conta. */
  cycle: text("cycle"),
  /** 23/12/2026 (Leonardo): ciclo das comissões por exceção do Administrador (com justificação). Vazio = ciclo da ativação. */
  commissionCycle: text("commission_cycle"),
  /** Nº do processo na NOS (ligado pela importação do ficheiro de processos). */
  nosProcess: text("nos_process"),
  /** 15/12/2026: último comentário da NOS (subestado + observações) já registado na ficha. */
  nosComment: text("nos_comment"),
  /** 16/12/2026: processo com várias moradas — esta linha é a morada nosSite de nosSites (valor dividido em partes iguais). */
  nosSite: integer("nos_site"),
  nosSites: integer("nos_sites"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("sale_lines_sale_idx").on(t.saleId), index("sale_lines_state_idx").on(t.state), index("sale_lines_nos_process_idx").on(t.nosProcess)]);

/** Histórico de cada linha: todas as mudanças de estado, com motivo e autor. */
export const saleLineEvents = pgTable("sale_line_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  lineId: uuid("line_id").notNull().references(() => saleLines.id, { onDelete: "cascade" }),
  fromState: text("from_state"),
  toState: text("to_state").notNull(),
  reason: text("reason"),
  note: text("note"),
  userId: uuid("user_id").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("sale_line_events_line_idx").on(t.lineId)]);

/** Pendências (Catálogos, secção 5): bloqueiam a passagem da linha a Ativa até serem resolvidas. */
/**
 * 15/12/2026 (Leonardo): feedback do backoffice da NOS (importação de processos) — sai do histórico da empresa e
 * mostra-se numa aba nas Vendas e nas Pendências. kind: state | pendency_open | pendency_resolved | comment.
 */
export const backofficeFeedback = pgTable("backoffice_feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  lineId: uuid("line_id").references(() => saleLines.id, { onDelete: "cascade" }),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  process: text("process"),
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  userId: uuid("user_id").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("backoffice_feedback_line_idx").on(t.lineId), index("backoffice_feedback_company_idx").on(t.companyId)]);

export const pendencies = pgTable("pendencies", {
  id: uuid("id").primaryKey().defaultRandom(),
  lineId: uuid("line_id").notNull().references(() => saleLines.id, { onDelete: "cascade" }),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  /** Comercial responsável (recebe o alerta do prazo). */
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  typeId: text("type_id").notNull(),
  typeLabel: text("type_label").notNull(),
  detail: text("detail"),
  /** Rede de Exteriores: estado de elegibilidade (A, C, G) e rede. */
  extState: text("ext_state"),
  extNetwork: text("ext_network"),
  openedOn: date("opened_on").notNull(),
  /** null = «Próximo slot disponível» (sem prazo). */
  dueOn: date("due_on"),
  /** open | resolved */
  status: text("status").notNull().default("open"),
  resolution: text("resolution"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolvedBy: uuid("resolved_by").references(() => users.id),
}, (t) => [index("pendencies_line_idx").on(t.lineId), index("pendencies_owner_idx").on(t.ownerId, t.status)]);

/**
 * Fichas de colegas que um comercial já viu (07/12/2026: «se o comercial viu uma vez, verá sempre»): a empresa ligou-lhe,
 * teve uma oportunidade ou tarefa, ou o pedido foi-lhe submetido como Chefe de Equipa.
 */
export const companyAccess = pgTable("company_access", {
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("company_access_pk").on(t.companyId, t.userId)]);

/**
 * RUN e chargebacks da NOS (09/12/2026, só o Administrador e a gerência): um registo por ficheiro gravado.
 * O ficheiro original fica guardado; anular apaga as linhas e as vendas antigas criadas por ele.
 */
export const nosRunImports = pgTable("nos_run_imports", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: serial("number").notNull(),
  /** Ciclo do RUN (ex.: C04/2026): o dos movimentos e o do pagamento dos chargebacks. */
  cycle: text("cycle").notNull(),
  fileName: text("file_name").notNull(),
  fileSha256: text("file_sha256").notNull(),
  fileData: bytea("file_data").notNull(),
  /** CB provisório (ficheiro só com chargebacks, antes do RUN final). */
  provisional: boolean("provisional").notNull().default(false),
  /** committed | reverted */
  status: text("status").notNull().default("committed"),
  summary: jsonb("summary").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revertedAt: timestamp("reverted_at", { withTimezone: true }),
});

/** Linhas do RUN (vendidos): o que a NOS pagou por cada movimento. */
export const nosRunLines = pgTable("nos_run_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  importId: uuid("import_id").notNull().references(() => nosRunImports.id, { onDelete: "cascade" }),
  cycle: text("cycle").notNull(),
  row: integer("row").notNull(),
  nif: text("nif").notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  name: text("name"),
  dc: text("dc"),
  movement: text("movement").notNull(),
  kind: text("kind"),
  revenueStart: numeric("revenue_start", { precision: 12, scale: 2 }),
  revenueEnd: numeric("revenue_end", { precision: 12, scale: 2 }),
  revenueNet: numeric("revenue_net", { precision: 12, scale: 2 }),
  weighted: numeric("weighted", { precision: 12, scale: 2 }),
  permanenceEnd: numeric("permanence_end", { precision: 8, scale: 2 }),
  permanenceFactor: numeric("permanence_factor", { precision: 8, scale: 4 }),
  clientValue: numeric("client_value", { precision: 12, scale: 2 }),
  /** «Valor do cliente» = 0: a NOS mostra mas não paga (downgrades). */
  notPaid: boolean("not_paid").notNull().default(false),
  multiple: numeric("multiple", { precision: 8, scale: 4 }),
  commission: numeric("commission", { precision: 12, scale: 2 }),
  /** Linha de venda do CRM ligada (encontrada ou criada como venda antiga). */
  saleLineId: uuid("sale_line_id").references(() => saleLines.id, { onDelete: "set null" }),
  /** Valor concluído da linha antes da importação (para anular). */
  previousValue: numeric("previous_value", { precision: 12, scale: 2 }),
  /** 28/12/2026: o tipo que a linha tinha no CRM quando o RUN o mudou (para anular o RUN). */
  previousKind: text("previous_kind"),
  /** Venda antiga criada por esta linha (apagada ao anular). */
  createdOpportunityId: uuid("created_opportunity_id"),
  createdCompany: boolean("created_company").notNull().default(false),
}, (t) => [index("nos_run_lines_nif_idx").on(t.nif, t.cycle), index("nos_run_lines_import_idx").on(t.importId)]);

/** Chargebacks: ligados ao ciclo original e verificados contra o que a venda rendeu. */
export const nosCbLines = pgTable("nos_cb_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  importId: uuid("import_id").notNull().references(() => nosRunImports.id, { onDelete: "cascade" }),
  /** Ciclo em que o chargeback é descontado. */
  cycle: text("cycle").notNull(),
  row: integer("row").notNull(),
  nif: text("nif").notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  name: text("name"),
  dc: text("dc"),
  movement: text("movement").notNull(),
  kind: text("kind"),
  percent: numeric("percent", { precision: 6, scale: 4 }),
  /** Ciclo da venda original (CicloPagamento). */
  originCycle: text("origin_cycle"),
  monthlyBefore: numeric("monthly_before", { precision: 12, scale: 2 }),
  monthlyNow: numeric("monthly_now", { precision: 12, scale: 2 }),
  reduction: numeric("reduction", { precision: 12, scale: 2 }),
  /** total | partial */
  type: text("type"),
  multiple: numeric("multiple", { precision: 8, scale: 4 }),
  amount: numeric("amount", { precision: 12, scale: 2 }),
  /** ok | over | warning | unverified */
  checkStatus: text("check_status").notNull(),
  checkMessages: jsonb("check_messages").$type<string[]>().notNull(),
  earned: numeric("earned", { precision: 12, scale: 2 }),
  returned: numeric("returned", { precision: 12, scale: 2 }),
  /** A reclamar à NOS (devolve a mais): open | resolved; nulo = nada a reclamar. */
  claimStatus: text("claim_status"),
  claimNote: text("claim_note"),
  claimResolvedAt: timestamp("claim_resolved_at", { withTimezone: true }),
}, (t) => [index("nos_cb_lines_origin_idx").on(t.nif, t.originCycle), index("nos_cb_lines_import_idx").on(t.importId)]);

/**
 * Ciclo apurado congelado (16/12/2026): quando o ciclo passa a «apurado» (depois do pagamento N+60) guardam-se as linhas
 * que contaram e os planos desse momento. A comissão desse ciclo deixa de mudar; o que vier depois entra como acerto (chargeback).
 */
export const commissionSnapshots = pgTable("commission_snapshots", {
  cycle: text("cycle").primaryKey(),
  frozenAt: timestamp("frozen_at", { withTimezone: true }).notNull().defaultNow(),
  /** { ownerId: { name, lines: CommissionLine[] } } */
  people: jsonb("people").notNull(),
  plan: jsonb("plan").notNull(),
  fieldPlan: jsonb("field_plan").notNull(),
  fieldIds: jsonb("field_ids").$type<string[]>().notNull(),
});

/**
 * Conta-corrente das comissões (10/12/2026): descontos de chargeback ao comercial.
 * Desconto = comissão do ciclo original × pontos perdidos ÷ pontos do ciclo; entra na comissão seguinte a receber (payCycle).
 */
export const commissionAdjustments = pgTable("commission_adjustments", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id),
  /** Chargeback do RUN que deu origem (apagado se o RUN for anulado). */
  cbLineId: uuid("cb_line_id").references(() => nosCbLines.id, { onDelete: "cascade" }),
  saleLineId: uuid("sale_line_id").references(() => saleLines.id, { onDelete: "set null" }),
  nif: text("nif").notNull(),
  companyName: text("company_name"),
  kind: text("kind"),
  /** total | partial */
  type: text("type"),
  originCycle: text("origin_cycle").notNull(),
  /** Ciclo cuja comissão (paga a N+60) leva o desconto. */
  payCycle: text("pay_cycle").notNull(),
  cycleTotal: numeric("cycle_total", { precision: 12, scale: 2 }).notNull(),
  cyclePoints: numeric("cycle_points", { precision: 12, scale: 2 }).notNull(),
  lostPoints: numeric("lost_points", { precision: 12, scale: 2 }).notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("commission_adjustments_user_idx").on(t.userId, t.payCycle)]);

/**
 * Marcações de reuniões (10/12/2026, parecido com o calendário de marcações da NOS): cada reunião marcada para um
 * Gestor Comercial, com estado (lista nas Configurações), quem marcou e os dados da empresa no dia (editáveis).
 * A tarefa na Agenda do Gestor Comercial acompanha a data, o comercial e o cancelamento.
 */
export const meetings = pgTable("meetings", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  /** meeting = Reunião · call = Pedido para ligar */
  mode: text("mode").notNull().default("meeting"),
  at: timestamp("at", { withTimezone: true }).notNull(),
  status: text("status").notNull(),
  kind: text("kind").notNull(),
  companyName: text("company_name").notNull(),
  decisor: text("decisor").notNull(),
  phone: text("phone").notNull(),
  address: text("address").notNull(),
  postalCode: text("postal_code"),
  municipality: text("municipality"),
  notes: text("notes"),
  assignedTo: uuid("assigned_to").notNull().references(() => users.id),
  bookedBy: uuid("booked_by").notNull().references(() => users.id),
  callId: uuid("call_id").references(() => calls.id, { onDelete: "set null" }),
  /** 14/12/2026 — seguimento da reunião: proposal · won · lost (null = ainda sem seguimento). */
  outcome: text("outcome"),
  outcomeNote: text("outcome_note"),
  outcomeAt: timestamp("outcome_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("meetings_at_idx").on(t.at), index("meetings_assigned_idx").on(t.assignedTo, t.at), index("meetings_booked_idx").on(t.bookedBy, t.at), index("meetings_company_idx").on(t.companyId)]);

/**
 * Solicitações (16/12/2026, Leonardo): pedidos pós-venda/serviço. Tipos configuráveis (sem subtipos: descrição livre).
 * Estados: nova → em_tratamento ↔ aguarda_nos / aguarda_cliente → resolvida → fechada. Responsável = dono da carteira
 * da empresa à data da criação (sem carteira fica sem responsável). Fecha o responsável ou o Administrador, com resolução.
 */
export const tickets = pgTable("tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: serial("number").notNull(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  description: text("description").notNull(),
  nosRef: text("nos_ref"),
  state: text("state").notNull().default("nova"),
  ownerId: uuid("owner_id").references(() => users.id),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Última mudança (estado, nota, referência ou data): serve para o aviso «sem movimento». */
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  nextAction: text("next_action"),
  expectedOn: date("expected_on"),
  resolution: text("resolution"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  closedBy: uuid("closed_by").references(() => users.id),
}, (t) => [index("tickets_company_idx").on(t.companyId), index("tickets_owner_idx").on(t.ownerId, t.state), index("tickets_state_idx").on(t.state)]);

/** Histórico de cada solicitação: kind = created | state | note | update. */
export const ticketEvents = pgTable("ticket_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  kind: text("kind").notNull(),
  text: text("text").notNull(),
}, (t) => [index("ticket_events_ticket_idx").on(t.ticketId)]);

/**
 * 23/12/2026 (Leonardo): ficha do processo NOS, como no portal — o que o último ficheiro importado trouxe
 * (dados do processo e um negócio por linha). Só leitura: muda apenas com uma importação nova.
 */
export const nosProcessRecords = pgTable("nos_process_records", {
  process: text("process").primaryKey(),
  nif: text("nif"),
  fields: jsonb("fields").notNull(),
  deals: jsonb("deals").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id),
}, (t) => [index("nos_process_records_nif_idx").on(t.nif)]);

/** Histórico da ficha: uma entrada por importação que mudou alguma coisa no processo. */
export const nosProcessHistory = pgTable("nos_process_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  process: text("process").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  userId: uuid("user_id").references(() => users.id),
  changes: jsonb("changes").notNull(),
}, (t) => [index("nos_process_history_process_idx").on(t.process, t.at)]);

/* ───────────── Prospeção por email (28/12/2026) — ver docs/prospecao-email.md ───────────── */

/** Uma linha por empresa que está na campanha de email: que endereço usar e em que ponto da sequência está. */
export const emailProspects = pgTable("email_prospects", {
  companyId: uuid("company_id").primaryKey().references(() => companies.id, { onDelete: "cascade" }),
  /** Sempre em minúsculas. */
  email: text("email").notNull(),
  /** Só para usar se o principal for devolvido. */
  reserveEmail: text("reserve_email"),
  /** Resultado do serviço de verificação. Nulo = ainda por verificar. */
  emailValid: boolean("email_valid"),
  /** Falso = o endereço é partilhado e quem recebe é outra empresa. */
  send: boolean("send").notNull(),
  /** Origem «campanha de email»: a marca que o desenho das comissões vai usar. */
  origin: text("origin").notNull().default("email_campaign"),
  /** prospect = captação · nos_client = clientes NOS (renovação e upgrade), com mensagem própria */
  sequence: text("sequence").notNull(),
  /** not_started | active | replied | finished | opted_out */
  state: text("state").notNull().default("not_started"),
  /** Quantos emails da sequência já foram enviados. */
  step: integer("step").notNull().default(0),
  /** Quem assina os três emails desta empresa (id da lista em Configurações), escolhido ao aprovar o primeiro lote. */
  signerId: text("signer_id"),
  /** Nome da empresa nos emails corrigido à mão pelo Administrador (nulo = automático). O nome da ficha não muda. */
  companyNameOverride: text("email_company_name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("email_prospects_email_idx").on(t.email), index("email_prospects_state_idx").on(t.state, t.sequence)]);

/**
 * Pedidos para deixar de receber emails. De propósito sem ligação à empresa: o pedido continua a valer
 * se a empresa for apagada e voltar a entrar, e vale para todas as empresas que usem o mesmo endereço.
 */
export const emailOptOuts = pgTable("email_opt_outs", {
  id: uuid("id").primaryKey().defaultRandom(),
  nif: text("nif").notNull(),
  email: text("email").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("email_opt_outs_nif_email_idx").on(t.nif, t.email), index("email_opt_outs_email_idx").on(t.email)]);

/**
 * Lotes de emails (2.ª parte, 28/12/2026): o Administrador escolhe sequência, distrito, setor e quantidade, vê quem entra
 * e quem fica de fora, vê os emails e aprova ou recusa. Aprovar só deixa o lote pronto: não envia nada, e no envio
 * a decisão (emailDecision) é repetida para cada empresa.
 */
export const emailBatches = pgTable("email_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: serial("number").notNull(),
  sequence: text("sequence").notNull(),
  district: text("district"),
  sector: text("sector"),
  quantity: integer("quantity").notNull(),
  /** draft = por aprovar · approved = pronto (não enviado) · rejected = recusado */
  status: text("status").notNull().default("draft"),
  /** Contagens no momento em que o lote foi preparado: candidates, included, leftover e out (motivo → n). */
  counts: jsonb("counts").$type<{ candidates: number; included: number; leftover: number; out: Record<string, number> }>().notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedBy: uuid("decided_by").references(() => users.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  /** Impressão digital das Configurações dos emails quando o lote foi preparado (para avisar se mudarem antes de aprovar). */
  configHash: text("config_hash"),
  /** Textos, botões, resposta, linha do cargo e quem assina, fixados ao aprovar: mudar as Configurações depois não muda o lote. */
  approvedConfig: jsonb("approved_config").$type<EmailCampaignConfig>(),
}, (t) => [index("email_batches_status_idx").on(t.status)]);

export const emailBatchItems = pgTable("email_batch_items", {
  batchId: uuid("batch_id").notNull().references(() => emailBatches.id, { onDelete: "cascade" }),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  /** Quem vai assinar (repartido por igual pelas pessoas ativas). */
  signerId: text("signer_id").notNull(),
  /** Fixados ao aprovar: o nome da empresa e o nome do contacto tal como vão no email. */
  companyName: text("company_name"),
  contactName: text("contact_name"),
}, (t) => [primaryKey({ columns: [t.batchId, t.companyId] }), index("email_batch_items_company_idx").on(t.companyId)]);
