import type { EmailCampaignConfig, EmailSequenceId } from "@basecom/shared";
import { withOpChoice } from "./OpChoice";
import type { ExteriorsTable, HolidayConfig, PendencyType, Product, SaleReasons } from "@basecom/shared";
/** Endereço do servidor: local em desenvolvimento, crm.basecom.pt em produção. */
// Ecrãs servidos pelo servidor em /app/ (atualização automática): a API é o próprio servidor.
export const API_URL: string = import.meta.env.VITE_API_URL || (location.protocol.startsWith("http") && location.pathname.startsWith("/app") ? location.origin : "http://localhost:3000");

/* Vendas (Arranque B, 07/12/2026). */
export type SaleCatalog = {
  products: { id: string; name: string; group: string; quantity: boolean; options?: string[]; note?: string; active: boolean }[];
  reasons: { not_activated: string[]; cancelled: string[]; deactivated: string[]; badConduct: string[] };
  pendencyTypes: { id: string; label: string; days: number | null; exteriors?: boolean; active: boolean }[];
  exteriors: { networks: string[]; states: { id: string; description: string; days: (number | null)[] }[] };
  fidDivisor: number;
};
export type SaleLineDraft = { kind: "NN" | "FID" | "XSell" | "Upsell"; productId: string; option?: string | null; quantity: number; monthly: number; previousMonthly?: number | null; contractMonths: 24 | 36; monthsLeft?: number | null };
export type LineState = "sold" | "activating" | "active" | "deactivated" | "cancelled" | "not_activated";
/** 23/12/2026: ficha do processo NOS (só leitura), como no portal. */
export type NosProcessRow = {
  process: string; nif: string; name: string; partnerOwner: string; kindText: string; createdText: string; stateText: string; state: "concluded" | "in_progress" | "pending" | "cancelled" | null;
  kind: "NN" | "XSell" | "Upsell" | "FID" | null; nosKind: string | null; kindMismatch: boolean; saleCycle: string | null; activationCycles: string[]; monthly: number | null; deals: number; dealsDone: number; counter: string; nextInstall: string; updatedAt: string; crmLines: number; crmOwners: string[]; crmStates: string[]; companyId: string | null;
};
export type NosProcessSheet = {
  process: string; fields: [string, string][]; updatedAt: string | null;
  deals: { tariff: string; state: string; concludedAt: string; installedOn: string; substate: string; notes: string }[];
  lines: { id: string; state: LineState; stateLabel: string; kind: string; monthly: string; cycle: string | null; activatedOn: string | null; nosSite: number | null; nosSites: number | null; productName: string; owner: string; nosOp: string | null }[];
  lastChange: { at: string; user: string | null; changes: string[] } | null;
  feedback: { at: string; kind: string; text: string; user: string | null }[];
};
export type SaleLineRow = { id: string; kind: string; productName: string; option: string | null; quantity: number; monthly: string; previousMonthly: string | null; contractMonths: number; monthsLeft: number | null; value: string; state: LineState; stateReason: string | null; activatedOn: string | null; cycle: string | null; commissionCycle?: string | null; fromRun?: boolean; submittedAt: string | null; createdAt: string; nosProcess?: string | null; nosSite?: number | null; nosSites?: number | null; saleId: string; walletKind: string; nosOp: string | null; ownerId: string; services: Record<string, number> | null; productId: string; owner: string; companyId: string; company: string; nif: string; openPendencies: number };
export type ToRegister = { id: string; nosOp: string | null; closedAt: string; soldTypes: Record<string, number> | null; soldValue: string | null; companyId: string; company: string; nif: string; owner: string; ownerId: string };
export type Pendency = { id: string; typeId: string; typeLabel: string; detail: string | null; extState: string | null; extNetwork: string | null; openedOn: string; dueOn: string | null; status: "open" | "resolved"; resolution: string | null; resolvedAt: string | null; ownerId: string; owner: string; companyId: string; company: string; nif: string; lineId: string; kind: string; productName: string; option: string | null; quantity: number; deadline: "ok" | "soon" | "late" | "slot" | "resolved" };

export type Role = "admin" | "team_lead" | "sales" | "lead_loader";
export type User = { id: string; name: string; email: string; role: Role; fieldSales?: boolean; mustChangePassword: boolean; theme?: "light" | "dark" | "auto"; photo?: string | null; jobTitle?: string | null; mobile?: string | null; workEmail?: string | null };
export type TeamMember = { photo?: string | null; jobTitle?: string | null; mobile?: string | null; workEmail?: string | null; id: string; name: string; email: string; role: Role; fieldSales?: boolean; zones?: string[]; active: boolean; hiredAt: string | null; totpEnabled: boolean; mustChangePassword: boolean; locked: boolean };
export type AuditEntry = { id: string; action: string; userName: string; targetName: string | null; details: string | null; at: string };
export type Settings = {
  emailCampaign?: EmailCampaignConfig;
  tickets?: { types: string[]; staleBusinessDays: number };
  messages: { templates: { id: string; label: string; text: string; active: boolean }[]; signature?: string };
  auth: { maxFailedLogins: number; lockMinutes: number; sessionHours: number };
  timeLimits: { resultSeconds: number; nextCallSeconds: number; campaignSwitchMinutes: number; trainingMinutes: number; breakMinutes: number; dailyMinutes: number; saturdayMinutes: number; officeMinutes: number; clientAlertMinutes: number; callbackMaxMonths: number; resultAlertSeconds: number; shortCallSeconds: number; nextCallLockSeconds?: number; idleReturnMinutes?: number; meetingMinutes?: number; colleagueOppDays?: number };
  nosRevenue: { NN: number; XSell: number; FID: number; Upsell: number; plans?: NosRevenuePlan[] };
  alerts: { l2bJumpFactor: number };
  commissions: CommissionPlan;
  commissionsField: CommissionPlan;
  nosProcessRules: { states: Record<string, "concluded" | "in_progress" | "pending" | "cancelled">; kinds: Record<string, "NN" | "XSell" | "FID" | "Upsell"> };
  tags: TagSettings;
  meetings: { statuses: string[] };
  holidays: HolidayConfig;
  sales: { products: Product[]; reasons: SaleReasons; pendencyTypes: PendencyType[]; exteriors: ExteriorsTable; fidDivisor: number; pendencyWarnDays: number };
};
export type CompanyRow = {
  id: string; nif: string; name: string; accountType: "client" | "prospect"; municipality: string | null; locality: string | null; district: string | null; sector: string | null;
  ownerId: string | null; owner: string | null; walletKind: "NC" | "FC"; doNotContact: boolean; needsReview: string | null;
  nifValid: boolean; operator: string | null; loyaltyEnd: string | null;
  l2bMonthly: string | null; portalStatus: string | null; walletKindConfirmed: boolean;
};
export type CompanyKpis = { total: number; noOwner: number; withOwner: number; nc: number; fc: number; clients: number; dnc: number; review: number; mismatch: number; unidentified: number };
/** Receita NOS por escalões de NN do ciclo da empresa (2027). */
export type NosMult = { NN: number; XSell: number; FID: number; Upsell: number };
export type NosRevenuePlan = { fromCycle: string; tiers: { minNN: number; m: NosMult }[] };
/** Solicitações (16/12/2026). */
export type TicketState = "nova" | "em_tratamento" | "aguarda_nos" | "aguarda_cliente" | "resolvida" | "fechada";
export type TicketRow = { id: string; number: number; companyId: string; companyName: string; nif: string; type: string; description: string; state: TicketState; nosRef: string | null; ownerId: string | null; ownerName: string | null; createdBy: string; createdAt: string; changedAt: string; expectedOn: string | null; nextAction: string | null; stale: boolean };
export type TicketDetail = TicketRow & { resolution: string | null; resolvedAt: string | null; closedAt: string | null; closedByName: string | null; createdByName: string; canClose: boolean; next: TicketState[]; events: { id: string; at: string; kind: string; text: string; userName: string }[] };
export type TicketList = { tickets: TicketRow[]; counts: { byType: Record<string, number>; byState: Record<string, number>; open: number }; types: string[] };
export type CompanyFilters = Partial<{ sort: string; dir: "asc" | "desc"; q: string; accountType: string; owner: string; wallet: string; status: string; municipality: string[]; district: string[]; sector: string[]; tag: string[]; operator: string[]; size: string[]; l2bMin: number; l2bMax: number; revenueMin: number; revenueMax: number; loyaltyFrom: string; loyaltyTo: string; foundedFrom: string; foundedTo: string; offset: number; limit: number }>;
export type FilterOptions = { municipalities: string[]; districts: string[]; sectors: string[]; operators?: string[]; products?: string[]; technologies?: string[]; portalStatuses?: string[]; sizes?: string[]; municipalitiesByDistrict?: Record<string, string[]>; nboCampaigns?: { v: string; n: number }[]; l2bBuckets?: { b: number; n: number }[]; loyaltyBuckets?: { le9: number; le21: number; gt21: number }; tags?: { v: string; n: number }[]; tagConfig?: TagSettings };
export type TagSettings = { groups: { name: string; tags: string[] }[]; minCompanies: number; priorityTags?: string[] };
export type CampaignFilters = Partial<{ accountType: "client" | "prospect"; districts: string[]; municipalities: string[]; sectors: string[]; operators: string[]; sizes: string[]; products: string[]; technologies: string[]; portalStatus: string[]; loyaltyEndFrom: string; loyaltyEndTo: string; onlyWithoutOwner: boolean; nboCampaigns: string[]; l2bRanges: [number, number | null][]; l2bMin: number; l2bMax: number; loyaltyMonths: ("le9" | "le21" | "gt21")[]; takeFromOtherCampaigns: boolean; tags: string[]; monthsLeftMin: number; monthsLeftMax: number; l2bMode: "join" | "restrict"; list: CompanyFilters; personal: string }>;
export type CampaignPreview = { matching: number; total: number; clients: number; in_wallet: number; blocked: number; sold?: number; cooldown: number; no_phone: number; other_wallet: number; other_campaign: number };
export type Campaign = { id: string; name: string; mode: "new" | "current"; status: "active" | "paused" | "ended"; script: string; scriptPitchNew: string | null; scriptPitchCurrent: string | null; dialMode: "power" | "preview"; filters: CampaignFilters; createdAt: string; members: { id: string; name: string }[]; total: number; pending: number; ready: number; done: number; exhausted: number };
export type Contact = { id: string; kind: "phone" | "email" | "person"; value: string; phoneType: string | null; personName: string | null; salutation: string | null; isPrimary: boolean; status: string ; statusNote?: string | null };
export type Note = { id: string; kind: string; text: string; at: string; user: string | null; batchId: string | null; phone?: string | null };
export type CompanyDetail = {
  company: CompanyRow & { size: string | null; employeesBand: string | null; l2bMonthly: string | null; address: string | null; postalCode: string | null; economicGroup: string | null; lastSourceYear: number | null; sources: string | null; createdAt: string; updatedAt: string;
    annualRevenue: string | null; locationsPotential: string | null; rgu: Record<string, number> | null; product: string | null; technology: string | null;
    loyaltyMonths: number | null; portalStatus: string | null; nosExitMonth: string | null; nboCampaign: string | null; foundedOn?: string | null; tags?: string[]; addressEditedAt: string | null; contactsLockedAt: string | null; dissatisfiedUntil?: string | null; doNotEmail?: boolean; l2bEditedAt?: string | null };
  contacts: Contact[]; notes: Note[];
  wallet: { id: string; kind: string; status: string; effectiveFrom: string; reason: string | null; toOwner: string | null; createdAt: string }[];
};
export type Outcome = { id: string; label: string; group: "refuse" | "callback" | "noanswer" | "proposal" | "sale" | "other"; effect: string; active: boolean };
export type Reason = { id: string; label: string; effect: "cooldown" | "loyalty_end" | "new_contract" | "followup_task" | "company_closed" | "dissatisfied" | "recent_nos" | "other"; days?: number; months?: number; monthsBefore?: number; contractMonths?: number; unknownMonths?: number; contactAfterMonths?: number; active: boolean };
export type L2BInput = { monthly?: number; contractMonths?: number; monthsLeft?: number };
/** «Guardar e fechar» do Em cliente (17 nov): tipos e valor; na proposta, canal, próxima ação e data. */
export type CloseClient = { saleTypes: Partial<Record<"NN" | "FID" | "XSell" | "Upsell", number>>; channel?: string; followUp?: "call" | "sms" | "email" | "whatsapp"; at?: string; comment?: string; l2b?: L2BInput; services?: Record<string, number> };
export type CommissionPerson = {
  userId: string; name: string; active: boolean; lines: number; points: number; level: number; base: number; raa: number; penalized: boolean;
  afterPenalty: number; nifs: number; champion: boolean; bonus: number; total: number; value: Record<"NN" | "XSell" | "FID" | "Upsell", number>; nosRevenue?: number; discount?: number; carried?: number; carryOut?: number; toPay?: number;
  /** 15 dez: Gestor Comercial (plano do vendedor de rua). */
  field?: boolean;
  /** 12 dez: previsão (Ativas + Vendida/Em ativação), só no ciclo em curso. */
  forecast?: { pendingLines: number; pendingValue: number; points: number; level: number; raa: number; penalized: boolean; nifs: number; champion: boolean; bonus: number; total: number };
};
export type CommissionDiscount = { id: string; userId: string; nif: string; company: string | null; kind: string | null; type: string | null; originCycle: string; cycleTotal: number; cyclePoints: number; lostPoints: number; amount: number };
export type CommissionsReport = {
  cycle: string; start: string; end: string; payOn: string; status: "estimated" | "provisional" | "final"; frozenAt?: string | null; champion: string | null; showRevenue: boolean; nos?: { tier: number | null; plan: string | null; companyNN: number; m: NosMult }; people: CommissionPerson[]; discounts?: CommissionDiscount[]; forecast?: { champion: string | null } | null;
  plan: CommissionPlan; fieldPlan: CommissionPlan; myPlan: "phone" | "field" | null;
};
/** 15 dez: feedback do backoffice da NOS (importação de processos). */
export type BackofficeFeedback = {
  id: string; kind: "state" | "pendency_open" | "pendency_resolved" | "comment"; text: string; process: string | null; at: string; lineId: string | null;
  lineKind: string | null; productName: string | null; option: string | null; quantity: number | null; state: string | null; companyId: string; company: string; nif: string; owner: string | null;
};
export type CommissionPlan = {
  pointsPerEuro: Record<"NN" | "XSell" | "FID" | "Upsell", number>; tiers: [number, number][]; perPointAbove: number; raaMin: number; penaltyPct: number; fcFactor: number; championPct: number; championMinNifs: number;
  raaKinds?: ("NN" | "XSell" | "FID" | "Upsell")[]; zeroBelow?: number;
};
export type CallLogRow = {
  id: string; dir: "out" | "in"; at: string; number: string | null; userId: string; user: string;
  companyId: string | null; company: string | null; nif: string | null; companies: { id: string; name: string; nif: string }[];
  source: string | null; campaign: string | null; contact: string | null; outcomeId: string | null;
  answered: boolean | null; durationSeconds: number | null; missed: boolean; returnedAt: string | null;
};
export type ReceivedCall = { id: string; number: string; ringingAt: string; answered: boolean | null; durationSeconds: number | null; endedAt: string | null; returned: boolean; missed: boolean; companies: { id: string; name: string; nif: string }[] };
export type NewCompany = {
  nif: string; name: string; kind: "NN" | "NC" | "FC"; phones?: string[]; email?: string | null; decisor?: string | null;
  address?: string | null; postalCode?: string | null; locality?: string | null; municipality?: string | null; district?: string | null;
  sector?: string | null; operator?: string | null; l2bMonthly?: number | null; loyaltyMonths?: number | null; loyaltyEnd?: string | null; note?: string | null;
  title?: string | null; decisor2?: string | null; title2?: string | null; email2?: string | null;
  size?: string | null; employeesBand?: string | null; economicGroup?: string | null; annualRevenue?: number | null; locationsPotential?: string | null;
  foundedOn?: string | null; product?: string | null; technology?: string | null; portalStatus?: string | null; nosExitMonth?: string | null;
  nboCampaign?: string | null; tags?: string[]; rgu?: Record<string, number> | null;
};
export type PipelineAgg = { open: number; openValue: number; late: number; won: number; wonValue: number; lost: number; lostValue: number };
export type PipelineStats = { metric: "eur" | "points"; cycle: string; total: PipelineAgg; byUser: (PipelineAgg & { id: string; name: string; photo: string | null; team: string | null })[]; byTeam: (PipelineAgg & { name: string })[] };
export type Catalogs = { catalogs: { outcomes: Outcome[]; reasons: Reason[]; attempts: { maxAttemptsTotal: number; mobileFirst?: boolean } & Record<string, number | boolean | undefined>; taskTypes: string[]; opportunities?: { channels?: string[] } }; timeLimits: { resultSeconds: number; nextCallSeconds: number } & Record<string, number>; alerts?: { l2bJumpFactor: number } };
export type DialerEntry = {
  /** 26 nov: oportunidade em curso e origem de um callback/follow-up (faixa laranja). */
  opportunity?: { id: string; stage: string; nosOp: string | null } | null;
  /** 03 dez: tags prioritárias da empresa (ex.: «Empresa nova»): aviso no Ligar. */
  priority?: string[];
  /** 10 dez: recontacto — chegou o prazo de uma recusa (ex.: fim de fidelização noutra operadora). */
  recontact?: { reason: string; loyaltyEnd: string | null; operator: string | null } | null;
  callback?: { kind: "callback" | "followup"; campaign: string | null; by: string | null; at: string | null } | null;
  entry: { id: string; attempts: number; lastOutcome: string | null; assignedToMe: boolean };
  campaign: { id: string; name: string; mode: "new" | "current"; dialMode: "power" | "preview" };
  company: { id: string; name: string; nif: string; accountType: "client" | "prospect"; walletKind: "NC" | "FC"; owner: string | null; municipality: string | null; operator: string | null; loyaltyEnd: string | null; l2bMonthly: string | null; needsKind: boolean; district: string | null; loyaltyMonths: number | null; walletKindConfirmed: boolean; foundedOn?: string | null };
  phone: { id: string; value: string; type: string | null } | null;
  otherPhones: { id: string; value: string; type: string | null }[];
  script: string; decisors: string[];
  scripts: { opening: string; pitch: string }; vars: Record<string, string>; people: { salutation: string | null; name: string }[];
  history: { at: string; user: string | null; outcome: string | null; text: string | null; kind: string; imported?: boolean }[];
  /** 18 nov: ainda não houve nenhum não atende nesta empresa (SMS «Tentámos ligar»). */
  firstNoAnswer?: boolean;
};
export type ResultInput = { outcomeId: string; reasonId?: string; comment?: string; date?: string; at?: string; forMe?: boolean; nextAction?: string; services?: string; decisorName?: string; competitor?: { operator?: string; renewalDate?: string; text?: string }; walletKind?: "NC" | "FC" | "NN"; followUp?: "call" | "sms" | "email" | "whatsapp"; newDecisor?: { salutation?: string | null; name: string }; opCode?: string; saleTypes?: Partial<Record<"NN" | "FID" | "XSell" | "Upsell", number>>; l2b?: L2BInput; meeting?: FieldMeeting; futureDate?: boolean };
/** 07/12/2026: «Agendar reunião (Gestor Comercial)». */
export type FieldMeeting = { mode: "meeting" | "call"; at: string; address: string; decisor: string; phone: string; kind: "NC" | "NN" | "FC"; note?: string; userId?: string; status?: string; postalCode?: string; municipality?: string; companyName?: string };
export type MeetingRow = { id: string; companyId: string; nif: string; mode: "meeting" | "call"; at: string; status: string; kind: "NC" | "NN" | "FC"; companyName: string; decisor: string; phone: string; address: string; postalCode: string | null; municipality: string | null; notes: string | null; assignedTo: string; assignedName: string; bookedBy: string; bookedName: string; createdAt: string; updatedAt: string; outcome: "proposal" | "won" | "lost" | null; outcomeNote: string | null; outcomeAt: string | null };
export type NifLookup = { found: false; nifValid?: boolean; field?: FieldSalesList } | { found: true; company: { id: string; nif: string; name: string; address: string | null; postalCode: string | null; municipality: string | null; locality: string | null; kind: "NC" | "NN" | "FC" }; decisors: string[]; phones: { value: string; person: string | null }[]; field: FieldSalesList };
export type FieldSalesList = { users: { id: string; name: string; zones: string[] }[]; suggestedId: string | null };
export type Task = { id: string; type: string; dueAt: string; description: string | null; companyId: string; company: string; nif: string; status: string };
export type AgendaTask = { id: string; type: string; dueAt: string; description: string | null; origin: string; status: string; opportunityId: string | null; companyId: string; company: string; nif: string; municipality: string | null; assignedName: string; assignedTo: string; phone: string | null };
export type MyDay = { refusals: number; incoming: IncomingStats; ponto: Ponto; oppsLate: number; oppsWarn: number; calls: number; effective: number; proposals: number; sales: number; breakUsed: number; breakLimit: number; worked: number; loggedIn: number; received: number | null; late: number; points: { cycle: string; confirmed: number; forecast: number; next: { points: number; bonus: number } | null }; clientSeconds: number; officeSeconds: number; officeLimit: number; supportSeconds: number; next: { id: string; dueAt: string; type: string; company: string; companyId: string }[]; billing: CycleBilling | null };
export type BillingPart = { sales: number; lines: number; monthly: number; value: number };
export type CycleBilling = { cycle: string; start: string; end: string; sold: BillingPart; active: BillingPart };
export type Opportunity = { id: string; stage: string; stageLabel: string; services: string | null; lastActivityAt: string; createdAt: string; closedAt: string | null; lostReasonId: string | null; nosOp: string | null; proposedValue: string | null; saleTypes: Record<string, number> | null; soldTypes?: Record<string, number> | null; soldValue?: string | null; ownerPhoto: string | null; companyId: string; company: string; nif: string; l2bMonthly: string | null; nn?: boolean; owner: string; ownerId: string; nextTaskAt: string | null; alert: { days: number; level: "ok" | "warn" | "late" } | null };
export type WalletRow = { id: string; name: string; nif: string; walletKind: string; l2bMonthly: string | null; loyaltyEnd: string | null; owner: string; lines: number; decisor: string | null; phone: string | null; lastContact: string | null; openTasks: number; nextAction: { type: string; dueAt: string } | null };
export type PhoneDevice = { id: string; model: string | null; pairedAt: string; lastSeenAt: string | null; online: boolean };
export type Incoming = { id: string; number: string; ringingAt: string; answeredAt: string | null; endedAt: string | null; companyId: string | null; company: string | null; nif: string | null; owner: string | null; openTasks: number; companies: { id: string; name: string; nif: string }[] };
export type WorkState = "working" | "training" | "break" | "switch" | "office" | "client" | "support";
export type WorkKind = "proposal" | "sale";
export type ClientWork = { companyId: string | null; company: string | null; nif: string | null; nn?: boolean; opCode: string | null; kind: WorkKind; since: string };
export type DaySummary = {
  day: string; state: WorkState | null; entrada: string | null; saida: string | null; total: number;
  seconds: Record<WorkState, number>; limits: { breakSeconds: number; trainingSeconds: number; switchSeconds: number; officeSeconds: number };
  client: ClientWork | null;
  used: { break: number; ownTraining: number; switch: number }; over: { break: boolean; training: boolean; switch: boolean };
  periods: { state: WorkState; from: string; to: string | null; byOther: boolean }[];
  ponto: Ponto;
};
export type Ponto = { entrada: string | null; saidaAlmoco: string | null; regressoAlmoco: string | null; saida: string | null; presenceSeconds: number; expectedSeconds: number; balanceSeconds: number; expectedExit: string | null };
export type IncomingStats = { received: number; answered: number; returned: number; toReturn: number };
export type ScheduledChange = { id: string; companyId: string; company: string; nif: string; kind: string; effectiveFrom: string; reason: string | null; toOwnerId: string | null; toOwner: string | null; createdAt: string };
/** foreign: NIF de uma empresa de outra carteira (07/12/2026): só o aviso, sem dados. */
export type SearchHit = { id: string; nif: string; name: string; municipality: string | null; owner: string | null; accountType: string | null; foreign?: boolean };
export type SheetAction = "import" | "review" | "skip";
export type SheetAnalysis = { name: string; rows: number; headers: string[]; unknownColumns: string[]; action: SheetAction; validNif: number; invalidNif: number; emptyNif: number; phones: number; badPhones: number; noContact: number };
export type Upload = { id: string; number: number; fileName: string; sheets: SheetAnalysis[]; fields: Record<string, string>; mapping: Record<string, string>; trialSize: number };
export type ReportQuery = { from: string; to: string; userId?: string; campaignId?: string };
export type CallsReport = { people: { userId: string; name: string; calls: number; answered: number; loginSeconds: number; perHour: number }[]; outcomes: { campaign: string; outcome: string; n: number }[] };
export type OppsReport = { stages: { stage: string; label: string; n: number; d7: number; d30: number; d90: number; older: number }[]; won: number; lost: number; lostReasons: { reason: string; n: number }[] };
export type ProductionReport = { cycle: string; status: string; start: string; end: string; people: { userId: string; name: string; lines: number; value: Record<"NN" | "XSell" | "FID" | "Upsell", number>; points: number; level: number; raa: number; total: number }[] };
const clean = (q: Record<string, string | undefined>) => Object.fromEntries(Object.entries(q).filter(([, v]) => v)) as Record<string, string>;
export type PreviewSummary = { total: number; byResult: Record<string, number>; clients: number; prospects: number; withOwner: number; l2bJumps?: number };
export type ImportRow = { id: string; sheet: string; rowNumber: number; nif: string | null; name: string | null; result: string; detail: string | null; accountType: string | null; owner: string | null };
export type Batch = { id: string; number: number; kind: string; fileName: string; status: string; summary: { preview?: PreviewSummary; committed?: { created: number; updated: number } }; createdAt: string; committedAt: string | null; revertedAt: string | null; createdBy: string | null };

/** Avisa os ecrãs abertos (faixa «Em cliente», barra de estados) de que o estado mudou. */
/** Chamada recebida em curso (a tocar ou atendida): o Ligar não marca a seguinte e pergunta se a sua chamada continua (18 nov). */
export const INCOMING_EVENT = "bc-incoming";
export const INCOMING_DISMISS = "bc-incoming-dismiss";
/** «Abrir script» numa chamada a entrar (20 nov): o Ligar abre o script grande dessa empresa. */
export const OPEN_SCRIPT_EVENT = "bc-open-script";
/** 27 nov (0.16.3): aviso vermelho quando o telemóvel não atende pelo CRM (o comercial atende no telemóvel). */
export const PHONE_NOTICE = "bc-phone-notice";
export function answerOnPhone() {
  const fail = (m: string) => window.dispatchEvent(new CustomEvent(PHONE_NOTICE, { detail: `Atenda no telemóvel: ${m}` }));
  api.phoneAnswer().then(async (r) => {
    if (!r.id) return;
    for (let i = 0; i < 10; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      const c = await api.phoneCommand(r.id).catch(() => null);
      if (!c || c.status === "done") return;
      if (c.status === "failed") { fail(c.error ?? "o telemóvel não deixou atender pelo CRM."); return; }
    }
    fail("o telemóvel não respondeu ao pedido para atender (confirme que a app BASECOM está aberta e atualizada).");
  }).catch((e) => fail((e as Error).message));
}
/**
 * 27 nov: o pedido «abrir o script desta empresa» fica guardado até o Ligar o ler. Sem isto, quando a chamada entra
 * fora do Ligar, o Ligar abria depois do pedido e mostrava a empresa seguinte da fila (empresa errada).
 */
export const pendingScript: { current: { companyId: string; number: string; contactId?: string; at: number } | null } = { current: null };
export function openScript(detail: { companyId: string; number: string; contactId?: string }) {
  pendingScript.current = { ...detail, at: Date.now() };
  window.dispatchEvent(new CustomEvent(OPEN_SCRIPT_EVENT, { detail }));
}
export const WORK_EVENT = "bc-work-changed";
/** 14/12/2026: depois de um resultado com conversa, a empresa ainda tem agendamentos abertos — pergunta-se se fecham. */
export const OPEN_TASKS_EVENT = "bc-open-tasks";
export type OpenTask = { id: string; type: string; dueAt: string; description: string | null };
function workChanged<T>(x: T): T { try { window.dispatchEvent(new Event(WORK_EVENT)); } catch { /* fora do navegador */ } return x; }

const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  // Listas (ex.: vários concelhos): o parâmetro repete-se.
  for (const [k, v] of Object.entries(o)) if (Array.isArray(v)) v.forEach((x) => p.append(k, String(x))); else if (v !== undefined && v !== "" && v !== null) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const ROLE_LABEL: Record<Role, string> = { admin: "Administrador", team_lead: "Chefe de Equipa", sales: "GC - Atendimento", lead_loader: "Carregador de leads" };
/** Perfis como aparecem no ecrã: o Gestor Comercial é um Comercial sem o Ligar automático (07/12/2026). */
export type Profile = Role | "field_sales";
export const PROFILE_LABEL: Record<Profile, string> = { admin: "Administrador", team_lead: "Chefe de Equipa", sales: "GC - Atendimento", field_sales: "Gestor Comercial", lead_loader: "Carregador de leads" };
export const profileOf = (u: { role: Role; fieldSales?: boolean }): Profile => (u.role === "sales" && u.fieldSales ? "field_sales" : u.role);
export const profilePatch = (p: Profile): { role: Role; fieldSales: boolean } => (p === "field_sales" ? { role: "sales", fieldSales: true } : { role: p, fieldSales: false });
export type LoginStep =
  | { step: "totp"; challengeToken: string }
  | { step: "enroll"; challengeToken: string; qrDataUrl: string; secret: string }
  /** Carregador de leads: entra sem 2FA. */
  | { step: "done"; token: string; user: User };

let token: string | null = sessionStorage.getItem("basecom_token");

export type NosImport = {
  applied: boolean;
  summary: { processes: number; linked: number; ignored: number; unknown: number; changes: number; warnings: number };
  processes: { process: string; nif: string; name: string; stateText: string; kindText: string; status: "linked" | "unknown"; changes: string[]; warnings: string[] }[];
};

/** Prospeção por email, 2.ª parte (28/12/2026): lotes para aprovar (não envia nada). */
export type EmailBatchMail = { ok: true; subject: string; html: string; text: string } | { ok: false; missing: string[] };
export type EmailBatch = {
  id: string; number: number; sequence: EmailSequenceId; sequenceLabel: string; district: string | null; sector: string | null; quantity: number;
  status: "draft" | "approved" | "rejected"; createdAt: string; decidedAt: string | null; intervalDays: number;
  configChanged: boolean; frozen: boolean; settingsChangedSince: boolean; configHash: string;
  items: { companyId: string; nif: string; original: string; company: string; custom: boolean; to: string; signer: string; blocked: string[] }[];
  counts: { candidates: number; included: number; leftover: number; out: { key: string; label: string; n: number }[] };
  signers: { name: string; n: number }[];
  samples: EmailBatchSample[];
};
export type EmailBatchSample = { companyId: string; company: string; nif: string; to: string; signer: string; emails: EmailBatchMail[] };
export type EmailBatchRow = { id: string; number: number; sequenceLabel: string; district: string | null; sector: string | null; status: EmailBatch["status"]; included: number; createdAt: string; decidedAt: string | null; by: string };

/** Prospeção por email (28/12/2026): contagens da importação e linhas que não entram. */
export type EmailProspectsImport = {
  applied: boolean;
  summary: { rows: number; linked: number; toSend: number; shared: number; prospects: number; nosClients: number; notFound: number; rejected: number };
  problems: { line: number; nif: string; problem: string }[];
};

/** RUN / CB da NOS (09/12/2026): só o Administrador. */
export type RunCheckStatus = "ok" | "over" | "warning" | "unverified";
export type NosRunImport = {
  applied: boolean;
  blocked: string | null;
  number: number | null;
  summary: {
    cycle: string; provisional: boolean;
    run: { lines: number; linked: number; created: number; newCompanies: number; notPaid: number; weighted: number; commission: number };
    cb: { lines: number; amount: number; over: number; warning: number; unverified: number; ok: number; overAmount: number };
    warnings: string[];
  };
  run: { row: number; nif: string; name: string | null; dc: string | null; movement: string; kind: string | null; weighted: number | null; clientValue: number | null; multiple: number | null; commission: number | null; company: "existing" | "new"; match: "linked" | "created" | "none"; warnings: string[] }[];
  cb: { row: number; nif: string; name: string | null; kind: string | null; percent: number | null; originCycle: string | null; type: "total" | "partial" | null; multiple: number | null; amount: number | null; reduction: number | null; originFound: boolean; check: { status: RunCheckStatus; earned: number | null; returned: number; messages: string[] } }[];
};
export type NosClaim = { id: string; cycle: string; originCycle: string | null; nif: string; name: string | null; dc: string | null; kind: string | null; type: string | null; percent: string | null; multiple: string | null; amount: string | null; earned: string | null; returned: string | null; messages: string[]; status: "open" | "resolved"; note: string | null; resolvedAt: string | null; runNumber: number };
export type NosRunSaved = { id: string; number: number; cycle: string; fileName: string; provisional: boolean; status: string; summary: NosRunImport["summary"]; createdAt: string; revertedAt: string | null };

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
    });
  } catch {
    throw new Error("Sem ligação ao servidor. Verifique a internet.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(body.error ?? "Ocorreu um erro. Tente novamente.") as Error & { data?: unknown }; e.data = body; throw e; }
  return body as T;
}

export const api = {
  login: async (email: string, password: string) => {
    const r = await call<LoginStep>("/auth/login", { method: "POST", body: JSON.stringify({ email, password, device: navigator.userAgent.slice(0, 120) }) });
    if (r.step === "done") { token = r.token; sessionStorage.setItem("basecom_token", r.token); }
    return r;
  },
  confirmCode: async (challengeToken: string, code: string) => {
    const r = await call<{ token: string; user: User }>("/auth/totp", { method: "POST", body: JSON.stringify({ challengeToken, code, device: navigator.userAgent.slice(0, 120) }) });
    token = r.token;
    sessionStorage.setItem("basecom_token", r.token);
    return r.user;
  },
  me: () => call<{ user: User }>("/auth/me").then((r) => r.user),
  logout: async () => {
    await call("/auth/logout", { method: "POST", body: "{}" }).catch(() => undefined);
    token = null;
    sessionStorage.removeItem("basecom_token");
  },
  hasToken: () => token !== null,
  changePassword: (current: string, next: string) => call("/auth/password", { method: "POST", body: JSON.stringify({ current, next }) }),
  users: () => call<{ users: TeamMember[] }>("/users").then((r) => r.users),
  createUser: (u: { name: string; email: string; role: Role; fieldSales?: boolean; hiredAt: string | null }) => call<{ id: string; tempPassword: string }>("/users", { method: "POST", body: JSON.stringify(u) }),
  updateUser: (id: string, patch: Partial<{ name: string; role: Role; fieldSales: boolean; zones: string[]; active: boolean; hiredAt: string | null }>) => call(`/users/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  resetPassword: (id: string) => call<{ tempPassword: string }>(`/users/${id}/reset-password`, { method: "POST", body: "{}" }),
  resetTotp: (id: string) => call(`/users/${id}/reset-2fa`, { method: "POST", body: "{}" }),
  settings: () => call<{ settings: Settings }>("/settings").then((r) => r.settings),
  saveSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => call(`/settings/${key}`, { method: "PUT", body: JSON.stringify(value) }),
  audit: (group?: string, limit?: number) => call<{ entries: AuditEntry[] }>(`/audit${qs({ group, limit })}`).then((r) => r.entries),

  companies: (f: CompanyFilters) => call<{ total: number; rows: CompanyRow[] }>(`/companies${qs(f)}`),
  companyIds: (f: CompanyFilters) => call<{ ids: string[] }>(`/companies/ids${qs(f)}`).then((r) => r.ids),
  companyKpis: () => call<CompanyKpis>("/companies/kpis"),
  filterOptions: () => call<FilterOptions>("/companies/options"),
  newCompanyTags: () => call<{ tags: string[] }>("/companies/new-tags"),
  company: (id: string) => call<CompanyDetail>(`/companies/${id}`),
  setTheme: (theme: "light" | "dark" | "auto") => call<{ theme: string }>("/me/theme", { method: "PUT", body: JSON.stringify({ theme }) }),
  setPhoto: (userId: string, photo: string | null) => call<{ ok: boolean }>(`/users/${userId}/photo`, { method: "PUT", body: JSON.stringify({ photo }) }),
  messageTemplates: () => call<{ templates: { id: string; label: string; text: string }[]; signature: string | null }>("/messages/templates").then((r) => r.templates),
  /** Modelos e a assinatura de quem está a enviar (19 nov). */
  messageKit: () => call<{ templates: { id: string; label: string; text: string }[]; signature: string | null }>("/messages/templates"),
  setProfile: (userId: string, b: { jobTitle?: string | null; mobile?: string | null; workEmail?: string | null }) => call<{ ok: boolean }>(`/users/${userId}/profile`, { method: "PUT", body: JSON.stringify(b) }),
  logMessage: (companyId: string, b: { channel: "whatsapp" | "sms" | "email"; templateId?: string; to: string; text: string }) => call<{ ok: boolean; viaPhone: boolean }>(`/companies/${companyId}/messages`, { method: "POST", body: JSON.stringify(b) }),
  search: (q: string) => call<{ results: SearchHit[] }>(`/search${qs({ q })}`).then((r) => r.results),

  transfer: (b: { companyIds: string[]; toOwnerId: string | null; when: "current" | "next"; reason: string }) =>
    call<{ scheduled: number; effectiveFrom: string; cycle: string; applied: number }>("/companies/transfer", { method: "POST", body: JSON.stringify(b) }),
  scheduledTransfers: () => call<{ changes: ScheduledChange[] }>("/wallet/scheduled").then((r) => r.changes),
  cancelTransfer: (id: string) => call(`/wallet/scheduled/${id}/cancel`, { method: "POST", body: "{}" }),
  setWalletKind: (id: string, kind: "NC" | "FC", reason: string) => call(`/companies/${id}/wallet-kind`, { method: "POST", body: JSON.stringify({ kind, reason }) }),
  createCompany: (b: NewCompany) => call<{ id: string; existed: boolean }>("/companies", { method: "POST", body: JSON.stringify(b) }),
  deleteCompanies: (ids: string[], reason: string, code: string) => call<{ deleted: number }>("/companies/delete", { method: "POST", body: JSON.stringify({ ids, reason, code }) }),
  setDoNotContact: (id: string, value: boolean, reason: string) => call(`/companies/${id}/do-not-contact`, { method: "POST", body: JSON.stringify({ value, reason }) }),
  identifyKind: (id: string, kind: "NC" | "FC") => call(`/companies/${id}/identify-kind`, { method: "POST", body: JSON.stringify({ kind }) }),
  addContact: (id: string, b: { kind: "phone" | "email"; value: string; personName?: string; salutation?: string; primary?: boolean }) => call<Contact>(`/companies/${id}/contacts`, { method: "POST", body: JSON.stringify(b) }),
  setCompanyTags: (id: string, tags: string[]) => call(`/companies/${id}/tags`, { method: "PATCH", body: JSON.stringify({ tags }) }),
  editAddress: (id: string, b: { address?: string | null; postalCode?: string | null; locality?: string | null; municipality?: string | null; district?: string | null }) => call(`/companies/${id}/address`, { method: "PATCH", body: JSON.stringify(b) }),
  editContact: (id: string, b: { personName?: string | null; salutation?: string | null }) => call(`/contacts/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  setContactStatus: (id: string, status: "valid" | "incorrect") => call(`/contacts/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),

  campaigns: () => call<{ campaigns: Campaign[] }>("/campaigns").then((r) => r.campaigns),
  previewCampaign: (filters: CampaignFilters, memberIds: string[]) => call<CampaignPreview>("/campaigns/preview", { method: "POST", body: JSON.stringify({ filters, memberIds }) }),
  createCampaign: (b: { name: string; mode: "new" | "current"; script: string; scriptPitchNew?: string | null; scriptPitchCurrent?: string | null; dialMode?: "power" | "preview"; filters: CampaignFilters; memberIds: string[] }) => call<{ id: string; added: number }>("/campaigns", { method: "POST", body: JSON.stringify(b) }),
  updateCampaign: (id: string, b: Partial<{ name: string; script: string; scriptPitchNew: string | null; scriptPitchCurrent: string | null; dialMode: "power" | "preview"; status: Campaign["status"]; memberIds: string[] }>) => call(`/campaigns/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  previewMyCampaign: (list: CompanyFilters) => call<CampaignPreview>("/campaigns/mine/preview", { method: "POST", body: JSON.stringify({ list }) }),
  createMyCampaign: (b: { name: string; script: string; list: CompanyFilters }) => call<{ id: string; added: number }>("/campaigns/mine", { method: "POST", body: JSON.stringify(b) }),
  updateMyCampaign: (id: string, b: { name?: string; script?: string; status?: "ended" }) => call<{ ok: true }>(`/campaigns/mine/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  repeatMyCampaign: (id: string) => call<{ back: number; added: number }>(`/campaigns/mine/${id}/repeat`, { method: "POST", body: "{}" }),
  refreshCampaign: (id: string, take = false) => call<{ added: number }>(`/campaigns/${id}/refresh`, { method: "POST", body: JSON.stringify({ take }) }),

  catalogs: () => call<Catalogs>("/catalogs"),
  myCampaign: () => call<{ campaignId: string | null }>("/dialer/my-campaign").then((r) => r.campaignId),
  dialerAssignments: () => call<{ users: { id: string; name: string; role: Role; campaignId: string | null }[] }>("/dialer/assignments").then((r) => r.users),
  setDialerCampaign: (userId: string, campaignId: string | null) => call(`/users/${userId}/dialer-campaign`, { method: "PUT", body: JSON.stringify({ campaignId }) }),
  dialerNext: (campaignId: string) => call<{ next: DialerEntry | null }>("/dialer/next", { method: "POST", body: JSON.stringify({ campaignId }) }).then((r) => r.next),
  pipelineStats: () => call<PipelineStats>("/opportunities/stats"),
  dialerStall: (reason: string, state: Record<string, string | number | boolean | null>) => call<{ ok: boolean }>("/dialer/stall", { method: "POST", body: JSON.stringify({ reason, state }) }),
  companyScriptView: (companyId: string) => call<DialerEntry>(`/companies/${companyId}/script-view`),
  requestHelp: (b: { companyId?: string | null; reason?: string | null }) => call<{ id: string }>("/help", { method: "POST", body: JSON.stringify(b) }),
  helpPending: () => call<{ items: { id: string; text: string; companyId: string | null; from: string | null; createdAt: string }[] }>("/help/pending").then((r) => r.items),
  helpAck: (id: string) => call<{ ok: boolean }>(`/help/${id}/ack`, { method: "POST", body: "{}" }),
  helpStatus: (id: string) => call<{ acked: boolean; text?: string }>(`/help/${id}`),
  dialerFollowUp: (entryId: string, at: string) => call<{ at: string }>(`/dialer/entries/${entryId}/followup`, { method: "POST", body: JSON.stringify({ at }) }),
  callNoResult: (callId: string, note?: string, opportunityId?: string) => call(`/calls/${callId}/no-result`, { method: "POST", body: JSON.stringify({ note, opportunityId }) }),
  dialerSkip: (entryId: string, reason: string) => call(`/dialer/entries/${entryId}/skip`, { method: "POST", body: JSON.stringify({ reason }) }),
  dialerRelease: (entryId: string) => call(`/dialer/entries/${entryId}/release`, { method: "POST", body: "{}" }),
  startCall: (b: { companyId: string; contactId?: string | null; entryId?: string | null; source: string; consultedNos?: boolean; phone?: string }) => call<{ id: string; startedAt: string; viaPhone: boolean; priorResultSeconds?: number }>("/calls", { method: "POST", body: JSON.stringify(b) }),
  endCall: (id: string) => call<{ endedAt: string }>(`/calls/${id}/end`, { method: "POST", body: "{}" }),
  saveResult: (id: string, b: ResultInput) => withOpChoice((opChoice) => call<{ outcome: string; resultSeconds: number; summary: string[]; clientWork: boolean; openTasks?: OpenTask[] }>(`/calls/${id}/result`, { method: "POST", body: JSON.stringify({ ...b, opChoice }) }))
    .then((r) => { if (r.openTasks?.length) try { window.dispatchEvent(new CustomEvent(OPEN_TASKS_EVENT, { detail: { outcome: r.outcome, tasks: r.openTasks } })); } catch { /* fora do navegador */ } return workChanged(r); }),
  agenda: (userId?: string) => call<{ tasks: AgendaTask[] }>(`/agenda${qs({ userId })}`).then((r) => r.tasks),
  notifications: () => call<{ unread: number; items: { id: string; kind: string; text: string; companyId: string | null; createdAt: string; read: boolean }[] }>("/notifications"),
  readNotifications: () => call("/notifications/read", { method: "POST", body: "{}" }),
  teams: () => call<{ teams: { id: string; name: string; leadId: string | null; leadName: string | null; members: { id: string; name: string }[] }[] }>("/teams").then((r) => r.teams),
  createTeam: (b: { name: string; leadId: string | null; memberIds: string[] }) => call("/teams", { method: "POST", body: JSON.stringify(b) }),
  updateTeam: (id: string, b: { name: string; leadId: string | null; memberIds: string[] }) => call(`/teams/${id}`, { method: "PUT", body: JSON.stringify(b) }),
  deleteTeam: (id: string) => call(`/teams/${id}`, { method: "DELETE" }),
  pairCode: () => call<{ code: string; expiresAt: string }>("/devices/pair-code", { method: "POST", body: "{}" }),
  myDevice: () => call<{ device: PhoneDevice | null }>("/devices/me").then((r) => r.device),
  unpairDevice: () => call("/devices/me", { method: "DELETE" }),
  callStatus: (id: string) => call<{ endedAt: string | null; durationSeconds: number | null; answered: boolean | null; via: string }>(`/calls/${id}/status`),
  incoming: () => call<{ incoming: Incoming | null }>("/phone/incoming").then((r) => r.incoming),
  myDay: () => call<MyDay>("/me/day"),
  opportunities: (q: { ownerId?: string; closed?: boolean } = {}) => call<{ opportunities: Opportunity[] }>(`/opportunities${qs({ ownerId: q.ownerId, closed: q.closed ? "1" : undefined })}`).then((r) => r.opportunities),
  companyOpportunities: (id: string) => call<{ opportunities: { id: string; stage: string; stageLabel: string; services: string | null; createdAt: string; closedAt: string | null; lastActivityAt: string; nosOp: string | null; saleTypes?: Record<string, number> | null }[] }>(`/companies/${id}/opportunities`).then((r) => r.opportunities),
  createOpportunity: (b: { companyId: string; stage?: string; services?: string; nosOp?: string; saleTypes?: Record<string, number> }) => withOpChoice((opChoice) => call("/opportunities", { method: "POST", body: JSON.stringify({ ...b, opChoice }) })),
  submitToLead: (companyId: string, text: string) => call<{ ok: boolean; to: string }>(`/companies/${companyId}/submit-to-lead`, { method: "POST", body: JSON.stringify({ text }) }),
  meetings: (from: string, to: string) => call<{ meetings: MeetingRow[]; statuses: string[] }>(`/meetings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  meetingNif: (nif: string) => call<NifLookup>(`/meetings/nif/${nif}`),
  createMeeting: (m: FieldMeeting & { companyId?: string; nif?: string }, callId?: string) => call<{ summary: string }>("/meetings", { method: "POST", body: JSON.stringify({ ...m, callId }) }),
  // 14/12/2026: seguimento da reunião.
  meetingOpportunity: (id: string) => call<Opportunity>(`/meetings/${id}/opportunity`),
  meetingProposal: (id: string, b: { nosOp: string; saleTypes: Record<string, number | undefined>; note?: string }) => call(`/meetings/${id}/proposal`, { method: "POST", body: JSON.stringify(b) }),
  meetingWin: (id: string, soldTypes: Record<string, number | undefined>, nosOp?: string, l2b?: L2BInput, services?: Record<string, number>) => call(`/meetings/${id}/win`, { method: "POST", body: JSON.stringify({ soldTypes, nosOp, l2b, services }) }),
  meetingLose: (id: string, reasonId: string, comment?: string, extra?: { operator: string; date: string }, l2b?: L2BInput) => call(`/meetings/${id}/lose`, { method: "POST", body: JSON.stringify({ reasonId, comment, ...extra, l2b }) }),
  meetingReschedule: (id: string, at: string, note: string) => call(`/meetings/${id}/reschedule`, { method: "POST", body: JSON.stringify({ at, note }) }),
  updateMeeting: (id: string, m: FieldMeeting) => call<{ ok: true }>(`/meetings/${id}`, { method: "PATCH", body: JSON.stringify(m) }),
  fieldSales: (companyId: string) => call<FieldSalesList>(`/companies/${companyId}/field-sales`),
  fieldMeeting: (companyId: string, meeting: FieldMeeting, callId?: string) => call<{ summary: string }>(`/companies/${companyId}/field-meeting`, { method: "POST", body: JSON.stringify({ meeting, callId }) }),
  moveOpportunity: (id: string, stage: string, comment?: string, nosOp?: string) => call(`/opportunities/${id}/stage`, { method: "POST", body: JSON.stringify({ stage, comment, nosOp }) }),
  opportunityActivity: (id: string, text: string) => call(`/opportunities/${id}/activity`, { method: "POST", body: JSON.stringify({ text }) }),
  saleCatalog: () => call<{ catalog: SaleCatalog }>("/sales/catalog").then((r) => r.catalog),
  registerSale: (opportunityId: string, lines: SaleLineDraft[]) => call(`/opportunities/${opportunityId}/sale`, { method: "POST", body: JSON.stringify({ lines }) }),
  registerSaleAuto: (opportunityId: string, services: Record<string, number>) => call<{ id: string }>(`/opportunities/${opportunityId}/sale/auto`, { method: "POST", body: JSON.stringify({ services }) }),
  setSaleServices: (saleId: string, services: Record<string, number>) => call(`/sales/${saleId}/services`, { method: "PUT", body: JSON.stringify({ services }) }),
  saleOf: (opportunityId: string) => call<{ sale: { id: string; lines: (Omit<SaleLineDraft, "monthly" | "previousMonthly"> & { monthly: string; previousMonthly: string | null; state: LineState })[] } | null }>(`/opportunities/${opportunityId}/sale`).then((r) => r.sale),
  backofficeFeedback: (q: { scope?: "sales" | "pendencies"; lineId?: string; companyId?: string } = {}) => call<{ feedback: BackofficeFeedback[] }>(`/backoffice-feedback${qs(q)}`).then((r) => r.feedback),
  sales: (q: { state?: string; ownerId?: string; q?: string; companyId?: string } = {}) => call<{ lines: SaleLineRow[]; toRegister: ToRegister[] }>(`/sales${qs(q)}`),
  nosProcessList: (f: Record<string, string | undefined>) => call<{ processes: NosProcessRow[] }>(`/nos-processes?${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][])}`),
  nosProcess: (process: string) => call<NosProcessSheet>(`/nos-processes/${encodeURIComponent(process)}`),
  lineHistory: (id: string) => call<{ events: { fromState: string | null; toState: string; reason: string | null; note: string | null; at: string; user: string | null }[]; pendencies: { id: string; typeLabel: string; status: string; openedOn: string; dueOn: string | null; resolution: string | null }[] }>(`/sale-lines/${id}`),
  /** 12 dez: só o Administrador; motivo obrigatório. */
  deleteSaleLine: (id: string, reason: string) => call<{ ok: boolean; saleDeleted: boolean }>(`/sale-lines/${id}`, { method: "DELETE", body: JSON.stringify({ reason }) }),
  setLineCycle: (id: string, cycle: string | null, note: string) => call<{ ok: true; cycle: string }>(`/sale-lines/${id}/cycle`, { method: "POST", body: JSON.stringify({ cycle, note }) }),
  changeLineState: (id: string, b: { to: LineState; reason?: string | null; note?: string | null; activatedOn?: string | null }) => call(`/sale-lines/${id}/state`, { method: "POST", body: JSON.stringify(b) }),
  openPendency: (lineId: string, b: { typeId: string; detail?: string | null; extState?: string | null; extNetwork?: string | null }) => call(`/sale-lines/${lineId}/pendencies`, { method: "POST", body: JSON.stringify(b) }),
  pendencies: (status?: "open" | "resolved", companyId?: string) => call<{ pendencies: Pendency[] }>(`/pendencies${qs({ status, companyId })}`).then((r) => r.pendencies),
  resolvePendency: (id: string, resolution: string) => call(`/pendencies/${id}/resolve`, { method: "POST", body: JSON.stringify({ resolution }) }),
  winOpportunity: (id: string, soldTypes: Record<string, number | undefined>, nosOp?: string, l2b?: L2BInput, services?: Record<string, number>) => call(`/opportunities/${id}/win`, { method: "POST", body: JSON.stringify({ soldTypes, nosOp, l2b, services }) }),
  giveUpClient: (b: { reasonId: string; comment?: string; operator?: string; date?: string; l2b?: L2BInput }) => call<DaySummary>("/time/client/give-up", { method: "POST", body: JSON.stringify(b) }),
  loseOpportunity: (id: string, reasonId: string, comment?: string, extra?: { operator: string; date: string }, l2b?: L2BInput) => call(`/opportunities/${id}/lose`, { method: "POST", body: JSON.stringify({ reasonId, comment, ...extra, l2b }) }),
  wallet: (q: { ownerId?: string; tasks?: string; q?: string }) => call<{ companies: WalletRow[] }>(`/wallet${qs(q)}`).then((r) => r.companies),
  callFromWallet: (id: string) => call<{ callId: string; phone: { id: string; value: string; type: string | null } }>(`/wallet/${id}/call`, { method: "POST", body: "{}" }),
  agendaPeople: () => call<{ people: { id: string; name: string; role: string; photo: string | null }[] }>("/agenda/people").then((r) => r.people),
  createTask: (b: { companyId: string; type: string; dueAt: string; description?: string; assignedTo?: string; opportunityId?: string }) => call("/agenda/tasks", { method: "POST", body: JSON.stringify(b) }),
  rescheduleTask: (id: string, dueAt: string, reason: string) => call(`/agenda/tasks/${id}/reschedule`, { method: "POST", body: JSON.stringify({ dueAt, reason }) }),
  closeTask: (id: string, status: "done" | "cancelled", note?: string) => call(`/agenda/tasks/${id}/close`, { method: "POST", body: JSON.stringify({ status, note }) }),
  callFromTask: (id: string) => call<{ callId: string; phone: { id: string; value: string; type: string | null } | null }>(`/agenda/tasks/${id}/call`, { method: "POST", body: "{}" }),
  tasks: () => call<{ tasks: Task[] }>("/tasks").then((r) => r.tasks),
  doneTask: (id: string) => call(`/tasks/${id}/done`, { method: "POST", body: "{}" }),

  heartbeat: () => call<{ state: WorkState }>("/time/heartbeat", { method: "POST", body: "{}" }),
  setWorkState: (state: WorkState, userId?: string) => call<DaySummary>("/time/state", { method: "POST", body: JSON.stringify({ state, userId }) }),
  startClient: (b: { companyId: string; kind: WorkKind; opCode: string }) => withOpChoice((opChoice) => call<DaySummary>("/time/client", { method: "POST", body: JSON.stringify({ ...b, opChoice }) })).then(workChanged),
  phoneAnswer: () => call<{ ok: boolean; id?: string }>("/phone/answer", { method: "POST", body: "{}" }),
  phoneCommand: (id: string) => call<{ status: string; error: string | null }>(`/phone/command/${id}`),
  phoneMute: (on: boolean) => call<{ ok: boolean; on: boolean }>("/phone/mute", { method: "POST", body: JSON.stringify({ on }) }),
  commissions: (cycle?: string) => call<CommissionsReport & { cycles: string[] }>(`/commissions${cycle ? `?cycle=${encodeURIComponent(cycle)}` : ""}`),
  callLog: (q: { days?: number; ownerId?: string } = {}) => call<{ calls: CallLogRow[] }>(`/call-log?${new URLSearchParams(Object.entries(q).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]))}`).then((r) => r.calls),
  receivedCalls: () => call<{ calls: ReceivedCall[] }>("/phone/received").then((r) => r.calls),
  badges: () => call<{ agenda: number; recebidas: number; oportunidades: number; pendencias: number; tickets?: number }>("/me/badges"),
  tickets: (q: { state?: string; type?: string; q?: string; open?: string; companyId?: string } = {}) => call<TicketList>(`/tickets?${new URLSearchParams(clean(q))}`),
  ticketTypes: () => call<{ types: string[] }>("/tickets/types").then((r) => r.types),
  ticket: (id: string) => call<TicketDetail>(`/tickets/${id}`),
  createTicket: (b: { companyId: string; type: string; description: string; nosRef?: string; expectedOn?: string; nextAction?: string }) => call<TicketRow>("/tickets", { method: "POST", body: JSON.stringify(b) }),
  updateTicket: (id: string, b: { state?: TicketState; note?: string; nosRef?: string | null; expectedOn?: string | null; nextAction?: string | null; resolution?: string }) => call<TicketDetail>(`/tickets/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  discardCall: (id: string, keepPhone = false) => call<{ ok: boolean }>(`/calls/${id}/discard`, { method: "POST", body: JSON.stringify(keepPhone ? { keepPhone: true } : {}) }),
  formerClient: (id: string, reason: string) => call<{ left: string[]; joined: string[] }>(`/companies/${id}/former-client`, { method: "POST", body: JSON.stringify({ reason }) }),
  editCompanyData: (id: string, b: Record<string, unknown>) => call<{ left: string[]; joined: string[] }>(`/companies/${id}/data`, { method: "PATCH", body: JSON.stringify(b) }),
  editL2B: (id: string, b: { l2bMonthly?: number | null; loyaltyMonths?: number | null }) => call<{ left: string[]; joined: string[] }>(`/companies/${id}/l2b`, { method: "PATCH", body: JSON.stringify(b) }),
  liftDissatisfied: (id: string) => call<{ left: string[]; joined: string[] }>(`/companies/${id}/dissatisfied`, { method: "DELETE" }),
  missedCount: () => call<{ n: number }>("/phone/missed-count").then((r) => r.n),
  endClient: (d: CloseClient) => call<DaySummary>("/time/client/end", { method: "POST", body: JSON.stringify(d) }).then(workChanged),
  today: (userId?: string) => call<DaySummary>(`/time/today${userId ? `?userId=${userId}` : ""}`),
  teamTime: () => call<{ people: (DaySummary & { id: string; name: string; role: Role; incoming: IncomingStats; calls: { calls: number; refusals: number; short: number } })[] }>("/time/team").then((r) => r.people),
  /** Descarrega o Excel do ponto (o pedido leva a sessão; o ficheiro é guardado pelo navegador). */
  /** Relatórios (16/12/2026): Administrador e Chefe de Equipa. */
  reportCalls: (q: ReportQuery) => call<CallsReport>(`/reports/calls?${new URLSearchParams(clean(q))}`),
  reportOpportunities: (q: ReportQuery) => call<OppsReport>(`/reports/opportunities?${new URLSearchParams(clean(q))}`),
  reportProduction: (cycle: string, userId?: string) => call<ProductionReport>(`/reports/production?${new URLSearchParams(clean({ cycle, userId }))}`),
  /** Excel de um relatório (só o Administrador, com o código 2FA). */
  exportReport: async (kind: "calls" | "opportunities" | "production", q: Record<string, string | undefined>, code: string) => {
    const res = await fetch(`${API_URL}/reports/${kind}/export?${new URLSearchParams(clean(q))}`, { headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "x-code": code } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Não foi possível exportar.");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = `relatorio_${kind}.xlsx`; a.click();
  },
  exportPonto: async (from: string, to: string) => {
    const res = await fetch(`${API_URL}/time/export?from=${from}&to=${to}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Não foi possível exportar.");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = `ponto_${from}_${to}.xlsx`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },

  imports: () => call<{ batches: Batch[] }>("/imports").then((r) => r.batches),
  nosRun: (file: File, cycle?: string, code?: string) => file.arrayBuffer().then((buf) => {
    const q = new URLSearchParams({ ...(code ? { apply: "1" } : {}), ...(cycle ? { cycle } : {}) }).toString();
    return call<NosRunImport>(`/imports/nos-run${q ? `?${q}` : ""}`, { method: "POST", body: buf, headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name), ...(code ? { "x-code": code } : {}) } });
  }),
  nosRuns: () => call<{ runs: NosRunSaved[] }>("/nos-runs"),
  nosClaims: () => call<{ claims: NosClaim[] }>("/nos-claims").then((r) => r.claims),
  updateNosClaim: (id: string, status: "open" | "resolved", note: string | null) => call<{ ok: true }>(`/nos-claims/${id}`, { method: "POST", body: JSON.stringify({ status, note }) }),
  /** 28/12/2026: só o Administrador; com os filtros do ecrã. */
  exportCompanies: async (f: CompanyFilters) => {
    const res = await fetch(`${API_URL}/companies.xlsx${qs({ ...f, offset: undefined, limit: undefined })}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Não foi possível exportar.");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = "Empresas.xlsx"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },
  exportNosProcesses: async (f: Record<string, string | undefined>) => {
    const res = await fetch(`${API_URL}/nos-processes.xlsx?${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][])}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Não foi possível exportar.");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = "Processos NOS.xlsx"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },
  exportNosClaims: async () => {
    const res = await fetch(`${API_URL}/nos-claims.xlsx`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Não foi possível exportar.");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = "CB a reclamar.xlsx"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },
  revertNosRun: (id: string, code: string) => call<{ ok: true }>(`/nos-runs/${id}/revert`, { method: "POST", body: JSON.stringify({ code }) }),
  nosProcesses: (file: File, code?: string) => file.arrayBuffer().then((buf) => call<NosImport>(`/imports/nos-processes${code ? "?apply=1" : ""}`, { method: "POST", body: buf, headers: { "content-type": "application/octet-stream", ...(code ? { "x-code": code } : {}) } })),
  emailBatches: () => call<{ batches: EmailBatchRow[] }>("/email-batches").then((r) => r.batches),
  emailBatchOptions: (sequence: EmailSequenceId) => call<{ districts: { value: string; n: number }[]; sectors: { value: string; n: number }[] }>(`/email-batches/options?sequence=${sequence}`),
  prepareEmailBatch: (b: { sequence: EmailSequenceId; district?: string | null; sector?: string | null; quantity: number }) => call<EmailBatch>("/email-batches", { method: "POST", body: JSON.stringify(b) }),
  emailBatch: (id: string) => call<EmailBatch>(`/email-batches/${id}`),
  decideEmailBatch: (id: string, approve: boolean, configHash = "") => call<EmailBatch>(`/email-batches/${id}/${approve ? "approve" : "reject"}`, { method: "POST", body: JSON.stringify(approve ? { configHash } : {}) }),
  emailBatchPreview: (id: string, companyId: string) => call<EmailBatchSample>(`/email-batches/${id}/items/${companyId}`),
  renameEmailBatchCompany: (id: string, companyId: string, name: string) => call<EmailBatch>(`/email-batches/${id}/items/${companyId}/name`, { method: "PUT", body: JSON.stringify({ name }) }),
  importEmailProspects: (file: File, code?: string) => file.arrayBuffer().then((buf) => call<EmailProspectsImport>(`/imports/email-prospects${code ? "?apply=1" : ""}`, { method: "POST", body: buf, headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name), ...(code ? { "x-code": code } : {}) } })),
  /** 08/12/2026: «Carregar Excel» do Carregador de leads (só empresas novas; devolve só contagens). */
  importLeads: (file: File) => file.arrayBuffer().then((buf) => call<{ number: number; created: number; existed: number; notImported: number; toCheck: number }>("/imports/leads", { method: "POST", body: buf, headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) } })),
  uploadBase: (file: File) => file.arrayBuffer().then((buf) => call<Upload>("/imports/base", { method: "POST", body: buf, headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) } })),
  previewImport: (id: string, body: { sheets: Record<string, SheetAction>; mapping: Record<string, string>; limit: number | null }) =>
    call<{ id: string; number: number; summary: PreviewSummary }>(`/imports/${id}/preview`, { method: "POST", body: JSON.stringify(body) }),
  importRows: (id: string, q: { result?: string; search?: string; offset?: number; limit?: number }) => call<{ total: number; rows: ImportRow[] }>(`/imports/${id}/rows${qs(q)}`),
  commitImport: (id: string, code: string) => call<{ number: number; created: number; updated: number; inCampaigns?: number }>(`/imports/${id}/commit`, { method: "POST", body: JSON.stringify({ code }) }),
  revertImport: (id: string, code: string) => call<{ number: number }>(`/imports/${id}/revert`, { method: "POST", body: JSON.stringify({ code }) }),
  discardImport: (id: string) => call(`/imports/${id}/discard`, { method: "POST", body: "{}" }),
};
