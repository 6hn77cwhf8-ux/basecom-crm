import { eq } from "drizzle-orm";
import { z } from "zod";
import { cleanNif, isValidNif, normalizeCompanyName, normalizePhone, splitSalutation } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { auditLog, companies, companyContacts, companyNotes } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";

export type NewCompanyInput = {
  nif: string; name: string; kind: "NN" | "NC" | "FC";
  phones?: string[]; email?: string | null; decisor?: string | null;
  address?: string | null; postalCode?: string | null; locality?: string | null; municipality?: string | null; district?: string | null;
  sector?: string | null; operator?: string | null; l2bMonthly?: number | null; loyaltyMonths?: number | null; loyaltyEnd?: string | null; note?: string | null;
  /** 07/12/2026: os mesmos campos da importação por Excel. */
  title?: string | null; decisor2?: string | null; title2?: string | null; email2?: string | null;
  size?: string | null; employeesBand?: string | null; economicGroup?: string | null; annualRevenue?: number | null; locationsPotential?: string | null;
  foundedOn?: string | null; product?: string | null; technology?: string | null; portalStatus?: string | null; nosExitMonth?: string | null;
  nboCampaign?: string | null; tags?: string[]; rgu?: Record<string, number> | null;
  /** Origem (coluna «Fontes»): por omissão «Criada no CRM». */
  source?: string;
};

const s = z.string().max(200).nullable().optional();
/** Campos aceites ao criar uma empresa (janela «Nova empresa» e Carregador de leads). */
export const newCompanySchema = z.object({ nif: z.string().max(20), name: z.string().max(200), kind: z.enum(["NN", "NC", "FC"]), phones: z.array(z.string().max(30)).max(10).optional(), email: s, decisor: s,
      address: s, postalCode: s, locality: s, municipality: s, district: s, sector: s, operator: s, l2bMonthly: z.number().min(0).max(100_000).nullable().optional(),
      loyaltyMonths: z.number().int().min(0).max(120).nullable().optional(), loyaltyEnd: z.string().date().nullable().optional(), note: z.string().max(1000).nullable().optional(),
      title: s, decisor2: s, title2: s, email2: s, size: s, employeesBand: s, economicGroup: s, annualRevenue: z.number().min(0).max(1e12).nullable().optional(),
      locationsPotential: s, foundedOn: z.string().date().nullable().optional(), product: s, technology: s, portalStatus: s, nosExitMonth: s, nboCampaign: s,
      tags: z.array(z.string().max(60)).max(30).optional(), rgu: z.record(z.enum(["VM", "DM", "IM", "VF", "DF", "IF", "TV", "IT", "Alarmes"]), z.number().int().min(0).max(10_000)).nullable().optional() });

/**
 * Criar uma empresa no CRM (20 nov): qualquer perfil; NN, NC ou FC; NIF válido e sem duplicados (se já existir,
 * devolve a existente). Fica sem carteira e sem campanha; entra nas campanhas quando o Administrador as atualizar.
 */
export async function createCompany(db: Db, by: PublicUser, input: NewCompanyInput) {
  const nif = cleanNif(input.nif);
  if (!isValidNif(nif)) throw new AuthError(400, "NIF inválido (9 algarismos, com dígito de controlo certo).");
  const name = input.name.trim();
  if (name.length < 2) throw new AuthError(400, "Indique o nome da empresa.");
  const existing = await db.query.companies.findFirst({ where: eq(companies.nif, nif) });
  if (existing) return { id: existing.id, existed: true };
  const phones = (input.phones ?? []).map((p) => p.trim()).filter(Boolean).map((p) => ({ raw: p, n: normalizePhone(p) }));
  const bad = phones.find((p) => !p.n);
  if (bad) throw new AuthError(400, `Telefone inválido: ${bad.raw}`);
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) throw new AuthError(400, "Email inválido.");
  if (input.postalCode && !/^\d{4}-\d{3}$/.test(input.postalCode.trim())) throw new AuthError(400, "Código postal no formato 1234-567.");
  if (input.email2 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email2.trim())) throw new AuthError(400, "Email do 2.º decisor inválido.");
  if (input.nosExitMonth && !/^\d{4}-\d{2}$/.test(input.nosExitMonth.trim())) throw new AuthError(400, "Mês de saída da NOS no formato AAAA-MM.");
  // Decisor com título (como na importação): o título escrito à parte manda sobre o que vier no nome.
  const person = (title?: string | null, name?: string | null) => {
    if (!name?.trim()) return null;
    const sp = splitSalutation(name.trim());
    return { name: sp.name, salutation: title?.trim() || sp.salutation };
  };
  const dec = person(input.title, input.decisor);
  const dec2 = person(input.title2, input.decisor2);
  const t = (v?: string | null) => v?.trim() || null;
  const rgu = Object.fromEntries(Object.entries(input.rgu ?? {}).filter(([, v]) => Number.isInteger(v) && v > 0));
  const tags = [...new Set((input.tags ?? []).map((x) => x.trim()).filter(Boolean))];
  const id = await db.transaction(async (tx) => {
    const [co] = await tx.insert(companies).values({
      nif, nifValid: true, name, nameKey: normalizeCompanyName(name),
      accountType: input.kind === "NN" ? "prospect" : "client", walletKind: input.kind === "FC" ? "FC" : "NC", walletKindConfirmed: input.kind !== "NN",
      address: t(input.address), postalCode: t(input.postalCode), locality: t(input.locality), municipality: t(input.municipality), district: t(input.district),
      sector: t(input.sector), operator: t(input.operator), l2bMonthly: input.l2bMonthly != null ? String(input.l2bMonthly) : null,
      loyaltyMonths: input.loyaltyMonths ?? null, loyaltyEnd: t(input.loyaltyEnd), portalStatus: t(input.portalStatus) ?? (input.kind === "NN" ? null : "CLIENTE"),
      size: t(input.size), employeesBand: t(input.employeesBand), economicGroup: t(input.economicGroup),
      annualRevenue: input.annualRevenue != null ? String(input.annualRevenue) : null, locationsPotential: t(input.locationsPotential),
      foundedOn: t(input.foundedOn), product: t(input.product), technology: t(input.technology), nosExitMonth: t(input.nosExitMonth),
      nboCampaign: t(input.nboCampaign), rgu: Object.keys(rgu).length ? rgu : null, tags,
      sources: input.source ?? "Criada no CRM", addressEditedAt: input.address || input.postalCode ? new Date() : null,
    }).returning({ id: companies.id });
    for (const [i, p] of phones.entries()) {
      await tx.insert(companyContacts).values({ companyId: co!.id, kind: "phone", value: p.n!.national, phoneType: p.n!.type, isPrimary: i === 0, personName: i === 0 ? dec?.name ?? null : null, salutation: i === 0 ? dec?.salutation ?? null : null });
    }
    if (t(input.email)) await tx.insert(companyContacts).values({ companyId: co!.id, kind: "email", value: input.email!.trim().toLowerCase(), isPrimary: true, personName: dec?.name ?? null, salutation: dec?.salutation ?? null });
    if (dec && !phones.length && !t(input.email)) await tx.insert(companyContacts).values({ companyId: co!.id, kind: "person", value: dec.name, personName: dec.name, salutation: dec.salutation, isPrimary: true });
    const email2 = t(input.email2)?.toLowerCase();
    if (email2 && email2 !== t(input.email)?.toLowerCase()) await tx.insert(companyContacts).values({ companyId: co!.id, kind: "email", value: email2, personName: dec2?.name ?? null, salutation: dec2?.salutation ?? null });
    else if (dec2) await tx.insert(companyContacts).values({ companyId: co!.id, kind: "person", value: dec2.name, personName: dec2.name, salutation: dec2.salutation });
    await tx.insert(companyNotes).values({ companyId: co!.id, kind: "note", userId: by.id, text: `Empresa criada no CRM por ${by.name} (${input.kind})${t(input.note) ? ` · ${t(input.note)}` : ""}` });
    await tx.insert(auditLog).values({ userId: by.id, action: "empresa_criada", entity: "company", entityId: co!.id, details: `${nif} · ${name} · ${input.kind}` });
    return co!.id;
  });
  return { id, existed: false };
}
