import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { auditLog, companies, companyNotes, walletChanges } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { reassignCompany } from "../campaigns/service.js";

async function load(db: Db, id: string) {
  const co = await db.query.companies.findFirst({ where: eq(companies.id, id) });
  if (!co) throw new AuthError(404, "Empresa não encontrada.");
  return co;
}

/**
 * Passar a ex-cliente (18 nov): qualquer perfil, com justificação. Deixa de ser cliente NOS, perde a carteira (NC/FC),
 * sai das campanhas de clientes atuais e entra nas de ex-clientes. A importação seguinte não volta a pôr «Cliente».
 */
export async function markFormerClient(db: Db, by: PublicUser, companyId: string, reason: string) {
  const why = reason.trim();
  if (why.length < 3) throw new AuthError(400, "Indique porque passa a ex-cliente.");
  const co = await load(db, companyId);
  if (co.accountType !== "client" && co.portalStatus?.toUpperCase() === "EX-CLIENTE") throw new AuthError(409, "Esta empresa já é ex-cliente.");
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(companies).set({ accountType: "prospect", portalStatus: "EX-CLIENTE", ownerId: null, walletKind: "NC", walletKindConfirmed: false, statusEditedAt: now, updatedAt: now }).where(eq(companies.id, co.id));
    if (co.ownerId) await tx.insert(walletChanges).values({ companyId: co.id, fromOwnerId: co.ownerId, toOwnerId: null, kind: "release", effectiveFrom: now.toISOString().slice(0, 10), status: "applied", reason: `Passou a ex-cliente: ${why}`, createdBy: by.id, appliedAt: now });
    await tx.insert(companyNotes).values({ companyId: co.id, kind: "note", userId: by.id, text: `Passou a ex-cliente (${co.accountType === "client" ? `era cliente${co.ownerId ? ` ${co.walletKind}` : ""}` : "estado anterior: " + (co.portalStatus ?? "—")}) · ${why}` });
    await tx.insert(auditLog).values({ userId: by.id, action: "ex_cliente", entity: "company", entityId: co.id, details: why });
  });
  return reassignCompany(db, co.id);
}

/**
 * Corrigir o L2B (mensalidade NOS e meses de permanência) — 18 nov. Fica no histórico (antigo → novo), a empresa troca
 * logo de campanha e as importações seguintes não apagam a correção.
 */
export async function editL2B(db: Db, by: PublicUser, companyId: string, input: { l2bMonthly?: number | null; loyaltyMonths?: number | null }) {
  const co = await load(db, companyId);
  const changes: string[] = [];
  const patch: Partial<typeof companies.$inferInsert> = {};
  const eur = (v: number | string | null) => (v == null ? "—" : `${Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`);
  if (input.l2bMonthly !== undefined && Number(co.l2bMonthly ?? NaN) !== Number(input.l2bMonthly ?? NaN)) {
    if (input.l2bMonthly != null && (input.l2bMonthly < 0 || input.l2bMonthly > 100_000)) throw new AuthError(400, "Mensalidade inválida.");
    patch.l2bMonthly = input.l2bMonthly == null ? null : String(input.l2bMonthly);
    changes.push(`L2B: ${eur(co.l2bMonthly)} → ${eur(input.l2bMonthly)}`);
  }
  if (input.loyaltyMonths !== undefined && (co.loyaltyMonths ?? null) !== (input.loyaltyMonths ?? null)) {
    if (input.loyaltyMonths != null && (input.loyaltyMonths < 0 || input.loyaltyMonths > 120)) throw new AuthError(400, "Meses de permanência inválidos.");
    patch.loyaltyMonths = input.loyaltyMonths;
    changes.push(`Meses de permanência: ${co.loyaltyMonths ?? "—"} → ${input.loyaltyMonths ?? "—"}`);
  }
  if (!changes.length) return { left: [], joined: [] };
  await db.update(companies).set({ ...patch, l2bEditedAt: new Date(), updatedAt: new Date() }).where(eq(companies.id, co.id));
  await db.insert(companyNotes).values({ companyId: co.id, kind: "note", userId: by.id, text: `L2B corrigido no CRM · ${changes.join(" · ")}` });
  await db.insert(auditLog).values({ userId: by.id, action: "l2b_alterado", entity: "company", entityId: co.id, details: changes.join(" · ") });
  return reassignCompany(db, co.id);
}

/** Insatisfeito NOS: só o Administrador retira antes do prazo. */
export async function liftDissatisfied(db: Db, by: PublicUser, companyId: string) {
  if (by.role !== "admin") throw new AuthError(403, "Só o Administrador retira o «Insatisfeito NOS» antes do prazo.");
  const co = await load(db, companyId);
  if (!co.dissatisfiedUntil) return { left: [], joined: [] };
  await db.update(companies).set({ dissatisfiedUntil: null, campaignEligibleFrom: null, updatedAt: new Date() }).where(eq(companies.id, co.id));
  await db.insert(companyNotes).values({ companyId: co.id, kind: "note", userId: by.id, text: `«Insatisfeito NOS» retirado antes do prazo (era até ${co.dissatisfiedUntil}).` });
  await db.insert(auditLog).values({ userId: by.id, action: "insatisfeito_retirado", entity: "company", entityId: co.id, details: co.dissatisfiedUntil });
  return reassignCompany(db, co.id);
}

/** Campos da ficha que se editam à mão (10 dez): blocos «Empresa» e «Serviços NOS» (o L2B tem a sua própria correção). */
export type CompanyDataInput = {
  accountType?: "client" | "prospect"; walletKind?: "NC" | "FC";
  foundedOn?: string | null; sector?: string | null; size?: string | null; annualRevenue?: number | null; locationsPotential?: string | null;
  economicGroup?: string | null; operator?: string | null; loyaltyEnd?: string | null; product?: string | null; technology?: string | null;
};
const DATA_LABEL: Record<string, string> = {
  foundedOn: "Data de constituição", sector: "Setor", size: "Dimensão", annualRevenue: "Faturação anual", locationsPotential: "Potencial de localizações",
  economicGroup: "Grupo económico", operator: "Operadora atual", loyaltyEnd: "Fim de fidelização", product: "Produto", technology: "Tecnologia",
};

/**
 * Editar os dados da empresa na ficha (10 dez): o Administrador em todas; cada comercial nas da sua carteira.
 * Passar a Cliente NOS pede NC ou FC (fica identificado). Fica no histórico (antes → depois), a empresa troca logo de
 * campanhas e as importações seguintes não apagam o que foi editado.
 */
export async function editCompanyData(db: Db, by: PublicUser, companyId: string, input: CompanyDataInput) {
  const co = await load(db, companyId);
  if (by.role !== "admin" && co.ownerId !== by.id) throw new AuthError(403, "Só edita os dados das empresas da sua carteira. Fale com o Administrador.");
  const patch: Partial<typeof companies.$inferInsert> = {};
  const changes: string[] = [];
  const show = (v: unknown) => (v == null || v === "" ? "—" : String(v));
  for (const k of Object.keys(DATA_LABEL) as (keyof typeof DATA_LABEL)[]) {
    if (!(k in input)) continue;
    let v = (input as Record<string, unknown>)[k];
    if (typeof v === "string") v = v.trim() || null;
    const cur = (co as Record<string, unknown>)[k];
    const same = k === "annualRevenue" ? Number(cur ?? NaN) === Number(v ?? NaN) || (cur == null && v == null) : (cur ?? null) === (v ?? null);
    if (same) continue;
    (patch as Record<string, unknown>)[k] = k === "annualRevenue" && v != null ? String(v) : v;
    changes.push(`${DATA_LABEL[k]}: ${show(cur)} → ${show(v)}`);
  }
  const now = new Date();
  let statusChanged = false;
  if (input.accountType && input.accountType !== co.accountType) {
    if (input.accountType === "client") {
      if (!input.walletKind) throw new AuthError(400, "Indique se o cliente é NC ou FC.");
      Object.assign(patch, { accountType: "client", walletKind: input.walletKind, walletKindConfirmed: true, portalStatus: "CLIENTE" });
      changes.unshift(`Tipo de conta: Prospeto → Cliente NOS ${input.walletKind}`);
    } else {
      Object.assign(patch, { accountType: "prospect", walletKind: "NC", walletKindConfirmed: false, ...(co.portalStatus?.toUpperCase() === "CLIENTE" ? { portalStatus: "PROSPECT" } : {}) });
      changes.unshift("Tipo de conta: Cliente NOS → Prospeto");
    }
    statusChanged = true;
  } else if (co.accountType === "client" && input.walletKind && (input.walletKind !== co.walletKind || !co.walletKindConfirmed)) {
    Object.assign(patch, { walletKind: input.walletKind, walletKindConfirmed: true });
    changes.push(`Carteira: ${co.walletKindConfirmed ? co.walletKind : "por identificar"} → ${input.walletKind}`);
  }
  if (!changes.length) return { left: [], joined: [] };
  await db.transaction(async (tx) => {
    await tx.update(companies).set({ ...patch, dataEditedAt: now, ...(statusChanged ? { statusEditedAt: now } : {}), updatedAt: now }).where(eq(companies.id, co.id));
    await tx.insert(companyNotes).values({ companyId: co.id, kind: "note", userId: by.id, text: `Dados corrigidos no CRM · ${changes.join(" · ")}` });
    await tx.insert(auditLog).values({ userId: by.id, action: "dados_empresa_alterados", entity: "company", entityId: co.id, details: changes.join(" · ") });
  });
  return reassignCompany(db, co.id);
}
