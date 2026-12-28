import { createHash } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { EMAIL_LEGAL_FORMS, EMAIL_SEQUENCES, emailCompanyName, renderEmail, type EmailCampaignConfig, type EmailSequenceId, type EmailSigner } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { auditLog, companies, emailBatches, emailBatchItems, emailProspects, users } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { EMAIL_BLOCK_LABEL, emailDecisions, type EmailBlock } from "./eligibility.js";
import { unsubscribePath } from "./unsubscribe.js";

/** Endereço público do CRM (ligações e imagem da assinatura nos emails). */
export const publicUrl = () => (process.env.PUBLIC_URL ?? "https://crm.basecom.pt").replace(/\/+$/, "");
export const SIGNATURE_IMAGE_PATH = "/app/email/assinatura-nos-basecom.png";

/** Motivos de um lote, além dos da decisão de envio. */
const EXTRA_LABEL: Record<string, string> = {
  in_batch: "Já está noutro lote por enviar",
  started: "Sequência já começou",
};
export function outLabel(key: string) {
  if (key.startsWith("missing:")) return `Email bloqueado: falta ${key.slice(8)}`;
  return EMAIL_BLOCK_LABEL[key as EmailBlock] ?? EXTRA_LABEL[key] ?? key;
}

export type BatchInput = { sequence: EmailSequenceId; district?: string | null; sector?: string | null; quantity: number };

const OPEN = ["draft", "approved"];
const MAX_SAMPLES = 5;

/** Nome do contacto, pela mesma regra do script do Ligar: o decisor indicado primeiro; com o tratamento (Sr., Dra., …). */
async function contactNames(db: Db, ids: string[]) {
  const map = new Map<string, string>();
  if (!ids.length) return map;
  const res = await db.execute(sql`
    select distinct on (company_id) company_id::text as id, trim(coalesce(salutation || ' ', '') || person_name) as name
    from company_contacts
    where company_id in (select (jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))::uuid)
      and person_name is not null and trim(person_name) <> '' and status <> 'incorrect'
    order by company_id, (kind = 'person' and is_primary) desc, is_primary desc, created_at`);
  for (const r of res.rows as { id: string; name: string }[]) map.set(r.id, r.name);
  return map;
}

/**
 * Impressão digital do que muda o aspeto dos emails (textos, botões, resposta, linha do cargo, quem assina, formas legais).
 * Se mudar entre preparar e aprovar, o ecrã avisa e a aprovação só passa depois de ver os emails atualizados.
 */
/** JSON com as chaves por ordem (a base de dados guarda os campos por outra ordem). */
const stable = (v: unknown): string => Array.isArray(v) ? `[${v.map(stable).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}` : JSON.stringify(v);

export function emailConfigHash(cfg: EmailCampaignConfig) {
  const { intervalDays, sequences, buttons, replyText, signatureRole, signers } = cfg;
  const parts = { intervalDays, sequences, buttons, replyText, signatureRole, signers, legalForms: cfg.legalForms ?? EMAIL_LEGAL_FORMS };
  return createHash("sha256").update(stable(parts)).digest("hex").slice(0, 16);
}

/** Nome da empresa no email: o corrigido à mão pelo Administrador ou o automático (curto e normal). */
export const companyNameFor = (cfg: EmailCampaignConfig, name: string, override: string | null) => override?.trim() || emailCompanyName(name, cfg.legalForms ?? EMAIL_LEGAL_FORMS);

/** Prepara os três emails de uma empresa tal como vão sair (ou diz o que falta). */
export function renderSequence(cfg: EmailCampaignConfig, key: string, co: { nif: string; name: string; email: string; sequence: EmailSequenceId }, contactName: string | null, signer: EmailSigner | undefined) {
  const base = publicUrl();
  const links = { unsubscribeUrl: base + unsubscribePath(key, { nif: co.nif, email: co.email }), imageUrl: base + SIGNATURE_IMAGE_PATH };
  return cfg.sequences[co.sequence].map((tpl) => renderEmail(cfg, tpl, { contactName, company: co.name, signer }, links));
}

/**
 * Prepara um lote (fica «por aprovar»). Mostra quantas empresas entram e quantas ficam de fora, com os motivos.
 * Reparte as empresas por igual pelas pessoas ativas que assinam; quem já tem pessoa atribuída mantém-na (a mesma
 * pessoa assina os três emails). Não envia nada.
 */
export async function prepareBatch(db: Db, user: PublicUser, input: BatchInput, key: string) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador prepara lotes de emails.");
  const cfg = await getSetting(db, "emailCampaign");
  const active = cfg.signers.filter((s) => s.active);
  if (!active.length) throw new AuthError(400, "Não há ninguém ativo para assinar os emails (Configurações › Emails da campanha).");

  const conds = [eq(emailProspects.sequence, input.sequence)];
  if (input.district) conds.push(eq(companies.district, input.district));
  if (input.sector) conds.push(eq(companies.sector, input.sector));
  const cands = await db.select({ id: companies.id, nif: companies.nif, name: companies.name, email: emailProspects.email, state: emailProspects.state, signerId: emailProspects.signerId, override: emailProspects.companyNameOverride })
    .from(emailProspects).innerJoin(companies, eq(companies.id, emailProspects.companyId)).where(and(...conds)).orderBy(companies.name, companies.id);

  const decisions = await emailDecisions(db, cands.map((c) => c.id));
  const busy = new Set((await db.select({ id: emailBatchItems.companyId }).from(emailBatchItems)
    .innerJoin(emailBatches, eq(emailBatches.id, emailBatchItems.batchId)).where(inArray(emailBatches.status, OPEN))).map((r) => r.id));
  const out: Record<string, number> = {};
  const add = (k: string) => { out[k] = (out[k] ?? 0) + 1; };
  const eligible = cands.filter((c) => {
    const d = decisions.get(c.id)!;
    if (!d.allowed) { add(d.reason); return false; }
    if (busy.has(c.id)) { add("in_batch"); return false; }
    if (c.state !== "not_started") { add("started"); return false; }
    return true;
  });

  // Carga de cada pessoa: empresas já atribuídas mais as dos lotes por aprovar.
  const load = new Map(active.map((s) => [s.id, 0]));
  const assigned = await db.execute(sql`
    select signer_id as id, count(*)::int as n from (
      select signer_id from email_prospects where signer_id is not null
      union all select i.signer_id from email_batch_items i join email_batches b on b.id = i.batch_id where b.status = 'draft'
    ) x group by signer_id`);
  for (const r of assigned.rows as { id: string; n: number }[]) if (load.has(r.id)) load.set(r.id, r.n);
  const leastLoaded = () => active.reduce((a, b) => (load.get(b.id)! < load.get(a.id)! ? b : a));

  const names = await contactNames(db, eligible.map((c) => c.id));
  const items: { companyId: string; signerId: string }[] = [];
  let i = 0;
  for (; i < eligible.length && items.length < input.quantity; i++) {
    const c = eligible[i]!;
    const signer = (c.signerId && active.find((s) => s.id === c.signerId)) || leastLoaded();
    const mails = renderSequence(cfg, key, { ...c, name: companyNameFor(cfg, c.name, c.override), sequence: input.sequence }, names.get(c.id) ?? null, signer);
    const missing = [...new Set(mails.flatMap((m) => (m.ok ? [] : m.missing)))];
    if (missing.length) { add(`missing:${missing.join(", ")}`); continue; }
    items.push({ companyId: c.id, signerId: signer.id });
    load.set(signer.id, load.get(signer.id)! + 1);
  }
  const counts = { candidates: cands.length, included: items.length, leftover: eligible.length - i, out };

  const id = await db.transaction(async (tx) => {
    const [b] = await tx.insert(emailBatches).values({ sequence: input.sequence, district: input.district || null, sector: input.sector || null, quantity: input.quantity, counts, createdBy: user.id, configHash: emailConfigHash(cfg) }).returning();
    for (let k = 0; k < items.length; k += 1000) await tx.insert(emailBatchItems).values(items.slice(k, k + 1000).map((x) => ({ batchId: b!.id, ...x })));
    await tx.insert(auditLog).values({ userId: user.id, action: "lote_emails_preparado", entity: "email_batch", entityId: b!.id, details: `Lote nº ${b!.number}: ${items.length} empresas (${seqLabel(input.sequence)})` });
    return b!.id;
  });
  return batchView(db, key, id);
}

const seqLabel = (s: string) => EMAIL_SEQUENCES.find((x) => x.id === s)?.label ?? s;

type ItemRow = { id: string; nif: string; name: string; email: string; signerId: string; override: string | null; companyName: string | null; contactName: string | null };

/**
 * Os emails de cada empresa do lote. Lote aprovado: tal como foi aprovado (textos, quem assina, nome da empresa e do
 * contacto fixados nesse momento). Lote por aprovar: com as Configurações e os nomes de agora.
 * A ligação para cancelar é sempre calculada na hora.
 */
async function batchItems(db: Db, b: typeof emailBatches.$inferSelect, cfg: EmailCampaignConfig, key: string, only?: string) {
  const conds = [eq(emailBatchItems.batchId, b.id)];
  if (only) conds.push(eq(emailBatchItems.companyId, only));
  const rows: ItemRow[] = await db.select({ id: companies.id, nif: companies.nif, name: companies.name, email: emailProspects.email, signerId: emailBatchItems.signerId,
    override: emailProspects.companyNameOverride, companyName: emailBatchItems.companyName, contactName: emailBatchItems.contactName })
    .from(emailBatchItems).innerJoin(companies, eq(companies.id, emailBatchItems.companyId)).innerJoin(emailProspects, eq(emailProspects.companyId, companies.id))
    .where(and(...conds)).orderBy(companies.name, companies.id);
  const fixed = b.status === "approved" && !!b.approvedConfig;
  const contacts = fixed ? new Map<string, string>() : await contactNames(db, rows.map((r) => r.id));
  return rows.map((r) => {
    const company = fixed ? r.companyName ?? r.name : companyNameFor(cfg, r.name, r.override);
    const contactName = fixed ? r.contactName : contacts.get(r.id) ?? null;
    const signer = cfg.signers.find((x) => x.id === r.signerId);
    const emails = renderSequence(cfg, key, { nif: r.nif, email: r.email, name: company, sequence: b.sequence as EmailSequenceId }, contactName, signer);
    return { row: r, company, contactName, signer, emails };
  });
}

const mailView = (m: ReturnType<typeof renderSequence>[number]) => (m.ok ? { ok: true as const, subject: m.subject, html: m.html, text: m.text } : { ok: false as const, missing: m.missing });
const blockedOf = (emails: ReturnType<typeof renderSequence>) => [...new Set(emails.flatMap((m) => (m.ok ? [] : m.missing)))];

/** O lote, as contagens com os motivos, quem assina quantas, todas as empresas com o nome tal como vai sair e os emails de algumas. */
export async function batchView(db: Db, key: string, id: string) {
  const [b] = await db.select().from(emailBatches).where(eq(emailBatches.id, id));
  if (!b) throw new AuthError(404, "Lote não encontrado.");
  const current = await getSetting(db, "emailCampaign");
  const cfg = b.status === "approved" && b.approvedConfig ? b.approvedConfig : current;
  const items = await batchItems(db, b, cfg, key);
  const signerName = (sid: string) => cfg.signers.find((s) => s.id === sid)?.name ?? sid;
  const bySigner = new Map<string, number>();
  for (const it of items) bySigner.set(it.row.signerId, (bySigner.get(it.row.signerId) ?? 0) + 1);
  const currentHash = emailConfigHash(current);
  return {
    id: b.id, number: b.number, sequence: b.sequence, sequenceLabel: seqLabel(b.sequence), district: b.district, sector: b.sector, quantity: b.quantity,
    status: b.status, createdAt: b.createdAt, decidedAt: b.decidedAt, intervalDays: cfg.intervalDays,
    /** Lote por aprovar: as Configurações mudaram desde que foi preparado (os emails mostrados já são os novos). */
    configChanged: b.status === "draft" && !!b.configHash && b.configHash !== currentHash,
    /** Lote aprovado: as Configurações mudaram depois, mas este lote fica como foi aprovado. */
    frozen: b.status === "approved" && !!b.approvedConfig,
    settingsChangedSince: b.status === "approved" && !!b.approvedConfig && emailConfigHash(b.approvedConfig) !== currentHash,
    configHash: currentHash,
    counts: { ...b.counts, out: Object.entries(b.counts.out).sort((x, y) => y[1] - x[1]).map(([k, n]) => ({ key: k, label: outLabel(k), n })) },
    signers: [...bySigner].map(([sid, n]) => ({ name: signerName(sid), n })),
    items: items.map((it) => ({ companyId: it.row.id, nif: it.row.nif, original: it.row.name, company: it.company, custom: b.status !== "approved" && !!it.row.override?.trim(), to: it.row.email, signer: it.signer?.name ?? it.row.signerId, blocked: blockedOf(it.emails) })),
    samples: items.slice(0, MAX_SAMPLES).map((it) => sampleView(it)),
  };
}

const sampleView = (it: Awaited<ReturnType<typeof batchItems>>[number]) => ({
  companyId: it.row.id, company: it.company, nif: it.row.nif, to: it.row.email, signer: it.signer?.name ?? it.row.signerId, emails: it.emails.map(mailView),
});

/** Os três emails de uma empresa do lote, tal como vão sair. */
export async function batchPreview(db: Db, key: string, id: string, companyId: string) {
  const [b] = await db.select().from(emailBatches).where(eq(emailBatches.id, id));
  if (!b) throw new AuthError(404, "Lote não encontrado.");
  const cfg = b.status === "approved" && b.approvedConfig ? b.approvedConfig : await getSetting(db, "emailCampaign");
  const [it] = await batchItems(db, b, cfg, key, companyId);
  if (!it) throw new AuthError(404, "Esta empresa não está no lote.");
  return sampleView(it);
}

/**
 * Corrigir à mão o nome da empresa nos emails, num lote por aprovar. Fica guardado para os emails seguintes dessa
 * empresa. Vazio (ou igual ao automático) volta ao automático. O nome da ficha não muda.
 */
export async function setBatchCompanyName(db: Db, user: PublicUser, id: string, companyId: string, name: string) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador corrige os nomes dos emails.");
  const [b] = await db.select().from(emailBatches).where(eq(emailBatches.id, id));
  if (!b) throw new AuthError(404, "Lote não encontrado.");
  if (b.status !== "draft") throw new AuthError(409, "Este lote já está fechado: os nomes só se corrigem antes de aprovar.");
  const [row] = await db.select({ name: companies.name }).from(emailBatchItems).innerJoin(companies, eq(companies.id, emailBatchItems.companyId))
    .where(and(eq(emailBatchItems.batchId, id), eq(emailBatchItems.companyId, companyId)));
  if (!row) throw new AuthError(404, "Esta empresa não está no lote.");
  const cfg = await getSetting(db, "emailCampaign");
  const clean = name.replace(/\s+/g, " ").trim();
  const override = !clean || clean === emailCompanyName(row.name, cfg.legalForms ?? EMAIL_LEGAL_FORMS) ? null : clean;
  await db.update(emailProspects).set({ companyNameOverride: override, updatedAt: new Date() }).where(eq(emailProspects.companyId, companyId));
  await db.insert(auditLog).values({ userId: user.id, action: "email_nome_empresa", entity: "company", entityId: companyId, details: override ? `Nome nos emails: ${override}` : "Nome nos emails: automático" });
}

export async function listBatches(db: Db) {
  const rows = await db.select({ b: emailBatches, by: users.name }).from(emailBatches).innerJoin(users, eq(users.id, emailBatches.createdBy)).orderBy(desc(emailBatches.createdAt)).limit(100);
  return rows.map(({ b, by }) => ({ id: b.id, number: b.number, sequenceLabel: seqLabel(b.sequence), district: b.district, sector: b.sector, status: b.status, included: b.counts.included, createdAt: b.createdAt, decidedAt: b.decidedAt, by }));
}

/** Filtros possíveis para um lote: distritos e setores das empresas dessa sequência na lista. */
export async function batchOptions(db: Db, sequence: EmailSequenceId) {
  const q = (col: typeof companies.district | typeof companies.sector) => db.select({ v: col, n: sql<number>`count(*)::int` }).from(emailProspects)
    .innerJoin(companies, eq(companies.id, emailProspects.companyId)).where(and(eq(emailProspects.sequence, sequence), sql`${col} is not null`)).groupBy(col).orderBy(col);
  const [districts, sectors] = await Promise.all([q(companies.district), q(companies.sector)]);
  return { districts: districts.map((x) => ({ value: x.v!, n: x.n })), sectors: sectors.map((x) => ({ value: x.v!, n: x.n })) };
}

/**
 * Aprovar ou recusar um lote por aprovar. Aprovar só o deixa pronto: não envia nada. Fica fechado com os textos, os
 * botões, a resposta, a linha do cargo, quem assina e os nomes de agora; mudar as Configurações depois não o altera.
 * Se as Configurações mudaram desde que o Administrador abriu o lote (configHash diferente), não aprova: tem de ver
 * os emails atualizados primeiro. No envio, emailDecision e a ligação para cancelar voltam a ser calculadas.
 */
export async function decideBatch(db: Db, user: PublicUser, id: string, approve: boolean, key = "", seenHash?: string) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador aprova lotes de emails.");
  await db.transaction(async (tx) => {
    const [b] = await tx.select().from(emailBatches).where(eq(emailBatches.id, id)).for("update");
    if (!b) throw new AuthError(404, "Lote não encontrado.");
    if (b.status !== "draft") throw new AuthError(409, b.status === "approved" ? "Este lote já foi aprovado." : "Este lote foi recusado.");
    if (!approve) {
      await tx.update(emailBatches).set({ status: "rejected", decidedBy: user.id, decidedAt: new Date() }).where(eq(emailBatches.id, id));
    } else {
      const cfg = await getSetting(tx as unknown as Db, "emailCampaign");
      if (seenHash !== emailConfigHash(cfg)) throw new AuthError(409, "As Configurações dos emails mudaram. Veja os emails atualizados antes de aprovar.");
      const items = await batchItems(tx as unknown as Db, b, cfg, key);
      const blocked = items.filter((it) => blockedOf(it.emails).length);
      if (blocked.length) throw new AuthError(409, `${blocked.length} empresa(s) deste lote têm emails bloqueados (falta ${blockedOf(blocked[0]!.emails).join(", ")}). Corrija as Configurações ou recuse o lote.`);
      await tx.update(emailBatches).set({ status: "approved", decidedBy: user.id, decidedAt: new Date(), approvedConfig: cfg, configHash: emailConfigHash(cfg) }).where(eq(emailBatches.id, id));
      const fixed = JSON.stringify(items.map((it) => ({ id: it.row.id, c: it.company, n: it.contactName })));
      await tx.execute(sql`update email_batch_items i set company_name = x.c, contact_name = x.n
        from jsonb_to_recordset(${fixed}::jsonb) as x(id uuid, c text, n text) where i.batch_id = ${id}::uuid and i.company_id = x.id`);
      await tx.execute(sql`update email_prospects p set signer_id = i.signer_id, updated_at = now()
        from email_batch_items i where i.batch_id = ${id}::uuid and i.company_id = p.company_id and p.signer_id is null`);
    }
    await tx.insert(auditLog).values({ userId: user.id, action: approve ? "lote_emails_aprovado" : "lote_emails_recusado", entity: "email_batch", entityId: id, details: `Lote nº ${b.number}: ${b.counts.included} empresas` });
  });
}
