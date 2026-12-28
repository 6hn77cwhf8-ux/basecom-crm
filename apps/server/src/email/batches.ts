import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { EMAIL_SEQUENCES, renderEmail, type EmailCampaignConfig, type EmailSequenceId, type EmailSigner } from "@basecom/shared";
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
  const cands = await db.select({ id: companies.id, nif: companies.nif, name: companies.name, email: emailProspects.email, state: emailProspects.state, signerId: emailProspects.signerId })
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
    const mails = renderSequence(cfg, key, { ...c, sequence: input.sequence }, names.get(c.id) ?? null, signer);
    const missing = [...new Set(mails.flatMap((m) => (m.ok ? [] : m.missing)))];
    if (missing.length) { add(`missing:${missing.join(", ")}`); continue; }
    items.push({ companyId: c.id, signerId: signer.id });
    load.set(signer.id, load.get(signer.id)! + 1);
  }
  const counts = { candidates: cands.length, included: items.length, leftover: eligible.length - i, out };

  const id = await db.transaction(async (tx) => {
    const [b] = await tx.insert(emailBatches).values({ sequence: input.sequence, district: input.district || null, sector: input.sector || null, quantity: input.quantity, counts, createdBy: user.id }).returning();
    for (let k = 0; k < items.length; k += 1000) await tx.insert(emailBatchItems).values(items.slice(k, k + 1000).map((x) => ({ batchId: b!.id, ...x })));
    await tx.insert(auditLog).values({ userId: user.id, action: "lote_emails_preparado", entity: "email_batch", entityId: b!.id, details: `Lote nº ${b!.number}: ${items.length} empresas (${seqLabel(input.sequence)})` });
    return b!.id;
  });
  return batchView(db, key, id);
}

const seqLabel = (s: string) => EMAIL_SEQUENCES.find((x) => x.id === s)?.label ?? s;

/** O lote, as contagens com os motivos, quem assina quantas e os emails de algumas empresas tal como vão sair. */
export async function batchView(db: Db, key: string, id: string) {
  const [b] = await db.select().from(emailBatches).where(eq(emailBatches.id, id));
  if (!b) throw new AuthError(404, "Lote não encontrado.");
  const cfg = await getSetting(db, "emailCampaign");
  const bySigner = await db.select({ signerId: emailBatchItems.signerId, n: sql<number>`count(*)::int` }).from(emailBatchItems).where(eq(emailBatchItems.batchId, id)).groupBy(emailBatchItems.signerId);
  const sample = await db.select({ id: companies.id, nif: companies.nif, name: companies.name, email: emailProspects.email, signerId: emailBatchItems.signerId })
    .from(emailBatchItems).innerJoin(companies, eq(companies.id, emailBatchItems.companyId)).innerJoin(emailProspects, eq(emailProspects.companyId, companies.id))
    .where(eq(emailBatchItems.batchId, id)).orderBy(companies.name).limit(MAX_SAMPLES);
  const names = await contactNames(db, sample.map((s) => s.id));
  const signerName = (sid: string) => cfg.signers.find((s) => s.id === sid)?.name ?? sid;
  return {
    id: b.id, number: b.number, sequence: b.sequence, sequenceLabel: seqLabel(b.sequence), district: b.district, sector: b.sector, quantity: b.quantity,
    status: b.status, createdAt: b.createdAt, decidedAt: b.decidedAt, intervalDays: cfg.intervalDays,
    counts: { ...b.counts, out: Object.entries(b.counts.out).sort((x, y) => y[1] - x[1]).map(([k, n]) => ({ key: k, label: outLabel(k), n })) },
    signers: bySigner.map((s) => ({ name: signerName(s.signerId), n: s.n })),
    samples: sample.map((s) => ({
      companyId: s.id, company: s.name, nif: s.nif, to: s.email, signer: signerName(s.signerId),
      emails: renderSequence(cfg, key, { ...s, sequence: b.sequence as EmailSequenceId }, names.get(s.id) ?? null, cfg.signers.find((x) => x.id === s.signerId))
        .map((m) => (m.ok ? { ok: true as const, subject: m.subject, html: m.html, text: m.text } : { ok: false as const, missing: m.missing })),
    })),
  };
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
 * Aprovar ou recusar um lote por aprovar. Aprovar só o deixa pronto e fixa quem assina cada empresa: não envia nada.
 * No envio, emailDecision volta a ser pedida para cada empresa.
 */
export async function decideBatch(db: Db, user: PublicUser, id: string, approve: boolean) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador aprova lotes de emails.");
  await db.transaction(async (tx) => {
    const [b] = await tx.select().from(emailBatches).where(eq(emailBatches.id, id)).for("update");
    if (!b) throw new AuthError(404, "Lote não encontrado.");
    if (b.status !== "draft") throw new AuthError(409, b.status === "approved" ? "Este lote já foi aprovado." : "Este lote foi recusado.");
    await tx.update(emailBatches).set({ status: approve ? "approved" : "rejected", decidedBy: user.id, decidedAt: new Date() }).where(eq(emailBatches.id, id));
    if (approve) {
      await tx.execute(sql`update email_prospects p set signer_id = i.signer_id, updated_at = now()
        from email_batch_items i where i.batch_id = ${id}::uuid and i.company_id = p.company_id and p.signer_id is null`);
    }
    await tx.insert(auditLog).values({ userId: user.id, action: approve ? "lote_emails_aprovado" : "lote_emails_recusado", entity: "email_batch", entityId: id, details: `Lote nº ${b.number}: ${b.counts.included} empresas` });
  });
}

