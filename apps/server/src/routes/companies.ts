import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { requireAuth } from "./auth.js";
import { assertCanOpenCompany, companyScope, submitToLead } from "../companies/access.js";
import { AuthError } from "../auth/service.js";
import { editCompanyData, editL2B, liftDissatisfied, markFormerClient } from "../companies/status.js";
import { createCompany } from "../companies/create.js";
import { companiesXlsx } from "../companies/export.js";
import { getSetting, tagNames } from "../settings.js";
import { setCompanyTags } from "../companies/tags.js";
import { companyKpis, listCompanyIds, filterOptions, getCompany, listCompanies, quickSearch, SORT_KEYS } from "../companies/service.js";
import { addContact, editAddress, editContact, auditForeignView, identifyWalletKind, cancelScheduled, listScheduled, scheduleTransfer, setContactStatus, setDoNotContact, setWalletKind, walletHistory } from "../companies/wallet.js";

/**
 * Empresas. Carteiras escondidas (07/12/2026): só o Administrador vê a base inteira; os outros veem a sua carteira
 * (o Chefe de Equipa, a da equipa) e as empresas sem carteira. A ficha de um colega só abre se a empresa lhe ligou.
 */
export async function companyRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;
  const any = { preHandler: requireAuth(db) };
  /** Rotas /companies/:id: recusa as empresas de outra carteira. */
  const own = { preHandler: [requireAuth(db), async (req: { user?: unknown; params: unknown }) => assertCanOpenCompany(db, req.user as never, z.object({ id: z.string().uuid() }).parse(req.params).id)] };

  const many = z.preprocess((v) => (v === undefined || Array.isArray(v) ? v : [v]), z.array(z.string().max(100)).max(400).optional());
  const num = z.coerce.number().min(0).max(1e12).optional();
  const day = z.string().date().optional();
  const filters = z.object({
      q: z.string().max(100).optional(), accountType: z.enum(["client", "prospect"]).optional(),
      owner: z.union([z.literal("none"), z.literal("any"), z.string().uuid()]).optional(), wallet: z.enum(["NC", "FC"]).optional(),
      status: z.enum(["dnc", "review", "nif", "mismatch", "unidentified"]).optional(),
      // 10 dez: vários concelhos, distritos, setores, tags, operadoras e dimensões (o parâmetro repete-se).
      municipality: many, district: many, sector: many, tag: many, operator: many, size: many,
      l2bMin: num, l2bMax: num, revenueMin: num, revenueMax: num, loyaltyFrom: day, loyaltyTo: day, foundedFrom: day, foundedTo: day,
      sort: z.enum(SORT_KEYS).optional(), dir: z.enum(["asc", "desc"]).optional(),
      offset: z.coerce.number().int().min(0).optional(), limit: z.coerce.number().int().min(1).max(200).optional(),
    });
  app.get("/companies", any, async (req) => listCompanies(db, filters.parse(req.query), await companyScope(db, req.user!)));
  app.get("/companies/ids", { preHandler: requireAuth(db, ["admin"]) }, async (req) => ({ ids: await listCompanyIds(db, filters.parse(req.query)) }));
  app.get("/companies.xlsx", { preHandler: requireAuth(db, ["admin"]) }, async (req, reply) => reply.header("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    .header("content-disposition", 'attachment; filename="Empresas.xlsx"').send(await companiesXlsx(db, req.user!, filters.parse(req.query))));
  app.get("/companies/kpis", any, async (req) => companyKpis(db, await companyScope(db, req.user!)));
  app.get("/companies/options", any, async () => filterOptions(db));
  // Só as tags configuradas pelo Administrador (sem dados de empresas): usada pelo Carregador de leads no ecrã Nova empresa.
  // 08/12/2026: as mesmas tags que o Administrador vê na «Nova empresa» — as das Configurações e as que já existem nas empresas (só os nomes).
  app.get("/companies/new-tags", { preHandler: requireAuth(db) }, async () => {
    const used = (await db.execute(sql`select distinct t from companies, unnest(tags) t where t <> '' order by t`)).rows.map((r) => (r as { t: string }).t);
    return { tags: [...new Set([...tagNames(await getSetting(db, "tags")), ...used])] };
  });
  app.get("/search", any, async (req) => ({ results: await quickSearch(db, z.object({ q: z.string().max(100) }).parse(req.query).q, await companyScope(db, req.user!)) }));
  app.get("/companies/:id", own, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const r = await getCompany(db, id);
    await auditForeignView(db, req.user!, id, r.company.ownerId);
    return { ...r, wallet: await walletHistory(db, id) };
  });

  const admin = { preHandler: requireAuth(db, ["admin"]) };
  const reason = z.string().trim().min(3).max(500);
  app.post("/companies/transfer", admin, async (req) => {
    const b = z.object({ companyIds: z.array(z.string().uuid()).min(1).max(5000), toOwnerId: z.string().uuid().nullable(), when: z.enum(["current", "next"]), reason }).parse(req.body);
    return scheduleTransfer(db, req.user!, b);
  });
  app.get("/wallet/scheduled", admin, async () => ({ changes: await listScheduled(db) }));
  app.post("/wallet/scheduled/:id/cancel", admin, async (req) => { await cancelScheduled(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id); return { ok: true }; });
  // 07/12/2026: cliente da carteira de um colega — o comercial dá tratamento e submete o pedido ao Chefe de Equipa.
  app.post("/companies/:id/submit-to-lead", own, async (req) => {
    const b = z.object({ text: z.string().max(2000) }).parse(req.body);
    return submitToLead(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, b.text);
  });
  app.post("/companies/:id/wallet-kind", own, async (req) => {
    const b = z.object({ kind: z.enum(["NC", "FC"]), reason }).parse(req.body);
    await setWalletKind(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, b.kind, b.reason);
    return { ok: true };
  });
  app.post("/companies/:id/do-not-contact", own, async (req) => {
    const b = z.object({ value: z.boolean(), reason }).parse(req.body);
    await setDoNotContact(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, b.value, b.reason);
    return { ok: true };
  });
  app.post("/companies/:id/identify-kind", own, async (req) => {
    const b = z.object({ kind: z.enum(["NC", "FC"]) }).parse(req.body);
    await identifyWalletKind(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, b.kind);
    return { ok: true };
  });
  app.post("/companies/:id/contacts", own, async (req) => {
    const b = z.object({ kind: z.enum(["phone", "email"]), value: z.string().trim().min(3).max(200), personName: z.string().max(120).optional(), salutation: z.string().max(20).optional(), primary: z.boolean().optional() }).parse(req.body);
    return addContact(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, b);
  });
  app.patch("/contacts/:id", any, async (req) => {
    const b = z.object({ status: z.enum(["valid", "incorrect"]).optional(), personName: z.string().max(120).nullable().optional(), salutation: z.string().max(20).nullable().optional() }).parse(req.body);
    const cid = z.object({ id: z.string().uuid() }).parse(req.params).id;
    if (b.status) await setContactStatus(db, req.user!, cid, b.status);
    if (b.personName !== undefined || b.salutation !== undefined) await editContact(db, req.user!, cid, b);
    return { ok: true };
  });
  // 20 nov: criar empresa no CRM (qualquer perfil).
  app.post("/companies", any, async (req) => {
    const s = z.string().max(200).nullable().optional();
    const b = z.object({ nif: z.string().max(20), name: z.string().max(200), kind: z.enum(["NN", "NC", "FC"]), phones: z.array(z.string().max(30)).max(10).optional(), email: s, decisor: s,
      address: s, postalCode: s, locality: s, municipality: s, district: s, sector: s, operator: s, l2bMonthly: z.number().min(0).max(100_000).nullable().optional(),
      loyaltyMonths: z.number().int().min(0).max(120).nullable().optional(), loyaltyEnd: z.string().date().nullable().optional(), note: z.string().max(1000).nullable().optional(),
      title: s, decisor2: s, title2: s, email2: s, size: s, employeesBand: s, economicGroup: s, annualRevenue: z.number().min(0).max(1e12).nullable().optional(),
      locationsPotential: s, foundedOn: z.string().date().nullable().optional(), product: s, technology: s, portalStatus: s, nosExitMonth: s, nboCampaign: s,
      tags: z.array(z.string().max(60)).max(30).optional(), rgu: z.record(z.enum(["VM", "DM", "IM", "VF", "DF", "IF", "TV", "IT", "Alarmes"]), z.number().int().min(0).max(10_000)).nullable().optional() }).parse(req.body);
    const r = await createCompany(db, req.user!, b);
    // 18/12/2026: criada à mão pelo Carregador de leads → entra logo no Ligar com prioridade (fila «Leads novos»).
    if (req.user!.role === "lead_loader" && !r.existed) await (await import("../dialer/service.js")).enqueueLeads(db);
    // O Carregador de leads só fica a saber se a empresa já existia: não recebe a ficha.
    return req.user!.role === "lead_loader" ? { existed: r.existed } : r;
  });
  // 18 nov: passar a ex-cliente (com justificação), corrigir o L2B e retirar o «Insatisfeito NOS».
  app.post("/companies/:id/former-client", own, async (req) => markFormerClient(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, z.object({ reason: z.string().max(500) }).parse(req.body).reason));
  app.patch("/companies/:id/l2b", own, async (req) => {
    const b = z.object({ l2bMonthly: z.number().nullable().optional(), loyaltyMonths: z.number().int().nullable().optional() }).parse(req.body);
    return editL2B(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, b);
  });
  // 10 dez: editar os dados da empresa na ficha (Administrador em todas; comercial nas da sua carteira).
  app.patch("/companies/:id/data", own, async (req) => {
    const t = z.string().max(200).nullable().optional();
    const b = z.object({ accountType: z.enum(["client", "prospect"]).optional(), walletKind: z.enum(["NC", "FC"]).optional(),
      foundedOn: z.string().date().nullable().optional(), sector: t, size: t, annualRevenue: z.number().min(0).max(1e12).nullable().optional(),
      locationsPotential: t, economicGroup: t, operator: t, loyaltyEnd: z.string().date().nullable().optional(), product: t, technology: t }).strict().parse(req.body);
    return editCompanyData(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, b);
  });
  app.delete("/companies/:id/dissatisfied", own, async (req) => liftDissatisfied(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id));
  // 03 dez: o Administrador muda as tags na ficha (as que tira ficam protegidas contra a importação).
  app.patch("/companies/:id/tags", admin, async (req) => {
    const b = z.object({ tags: z.array(z.string().trim().min(1).max(60)).max(50) }).parse(req.body);
    return setCompanyTags(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, b.tags);
  });
  app.patch("/companies/:id/address", own, async (req) => {
    const s = z.string().max(200).nullable().optional();
    const b = z.object({ address: s, postalCode: s, locality: s, municipality: s, district: s }).parse(req.body);
    await editAddress(db, req.user!, z.object({ id: z.string().uuid() }).parse(req.params).id, b);
    return { ok: true };
  });
}
