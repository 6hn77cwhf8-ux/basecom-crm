import { asc, eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";
import type { Db } from "../db/client.js";
import { auditLog, companies, companyContacts, users } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { companyWhere, type CompanyFilters } from "./service.js";

const day = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
const when = (d: Date | null) => (d ? d.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "short", timeStyle: "short" }) : "");
const num = (v: string | null) => (v == null ? null : Number(v));

/**
 * 28/12/2026 (Leonardo): exportar a base de empresas para Excel — só o Administrador, com os filtros do ecrã
 * (sem filtros = a base toda). Uma linha por empresa, com os contactos juntos. Fica na auditoria.
 */
export async function companiesXlsx(db: Db, user: PublicUser, f: CompanyFilters) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador exporta a base de empresas.");
  const rows = await db.select({ c: companies, owner: users.name }).from(companies).leftJoin(users, eq(users.id, companies.ownerId))
    .where(companyWhere(f)).orderBy(asc(companies.name));
  const contacts = new Map<string, (typeof companyContacts.$inferSelect)[]>();
  const ids = rows.map((r) => r.c.id);
  for (let i = 0; i < ids.length; i += 5000) {
    const part = await db.select().from(companyContacts).where(inArray(companyContacts.companyId, ids.slice(i, i + 5000)))
      .orderBy(asc(companyContacts.companyId), asc(companyContacts.createdAt));
    for (const k of part) contacts.set(k.companyId, [...(contacts.get(k.companyId) ?? []), k]);
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Empresas");
  ws.columns = [
    ["NIF", "nif", 12], ["Nome", "name", 40], ["Tipo", "type", 10], ["Estado no portal", "portal", 14], ["Carteira", "owner", 20], ["NC/FC", "wallet", 7],
    ["Morada", "address", 36], ["Código postal", "postal", 12], ["Localidade", "locality", 18], ["Concelho", "municipality", 18], ["Distrito", "district", 14],
    ["Setor", "sector", 22], ["Dimensão", "size", 12], ["Empregados", "employees", 12], ["Faturação anual", "revenue", 14], ["Data de constituição", "founded", 14],
    ["Operadora", "operator", 12], ["Grupo económico", "group", 20], ["Valor L2B (€/mês)", "l2b", 12], ["Fim da fidelização", "loyaltyEnd", 14], ["Meses de permanência", "loyaltyMonths", 10],
    ["Produto", "product", 16], ["Tecnologia", "technology", 12], ["Serviços (RGU)", "rgu", 26], ["Campanha NBO", "nbo", 26], ["Saída da NOS", "exit", 12],
    ["Telefones", "phones", 40], ["Emails", "emails", 34], ["Responsáveis", "people", 30], ["Etiquetas", "tags", 26],
    ["Não contactar", "dnc", 10], ["Encerrada", "inactive", 10], ["NIF válido", "nifValid", 9], ["Criada no CRM", "created", 15], ["Atualizada", "updated", 15],
  ].map(([header, key, width]) => ({ header: header as string, key: key as string, width: width as number }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const mark = (k: { status: string }) => (k.status === "valid" ? "" : k.status === "invalid" ? " (incorreto)" : ` (${k.status})`);
  for (const { c, owner } of rows) {
    const ks = contacts.get(c.id) ?? [];
    const phones = ks.filter((k) => k.kind === "phone").map((k) => `${k.value}${k.phoneType ? ` ${k.phoneType}` : ""}${k.personName ? ` · ${k.personName}` : ""}${mark(k)}`);
    const emails = ks.filter((k) => k.kind === "email").map((k) => `${k.value}${k.personName ? ` · ${k.personName}` : ""}${mark(k)}`);
    const people = [...new Set(ks.map((k) => [k.salutation, k.personName].filter(Boolean).join(" ")).filter(Boolean))];
    ws.addRow({
      nif: c.nif, name: c.name, type: c.accountType === "client" ? "Cliente" : "Prospect", portal: c.portalStatus ?? "", owner: owner ?? "Sem carteira", wallet: c.ownerId ? c.walletKind : "",
      address: c.address ?? "", postal: c.postalCode ?? "", locality: c.locality ?? "", municipality: c.municipality ?? "", district: c.district ?? "",
      sector: c.sector ?? "", size: c.size ?? "", employees: c.employeesBand ?? "", revenue: num(c.annualRevenue), founded: day(c.foundedOn),
      operator: c.operator ?? "", group: c.economicGroup ?? "", l2b: num(c.l2bMonthly), loyaltyEnd: day(c.loyaltyEnd), loyaltyMonths: c.loyaltyMonths,
      product: c.product ?? "", technology: c.technology ?? "", rgu: Object.entries(c.rgu ?? {}).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(" · "),
      nbo: c.nboCampaign ?? "", exit: c.nosExitMonth ?? "", phones: phones.join("; "), emails: emails.join("; "), people: people.join("; "), tags: c.tags.join(", "),
      dnc: c.doNotContact ? "Sim" : "", inactive: c.inactive ? "Sim" : "", nifValid: c.nifValid ? "Sim" : "Não", created: when(c.createdAt), updated: when(c.updatedAt),
    });
  }
  for (const k of ["revenue", "l2b"]) ws.getColumn(k).numFmt = "#,##0.00";
  ws.autoFilter = { from: "A1", to: "AI1" };
  const fs = Object.entries(f).filter(([k, v]) => v != null && v !== "" && !["offset", "limit", "sort", "dir"].includes(k) && !(Array.isArray(v) && !v.length));
  await db.insert(auditLog).values({ userId: user.id, action: "exportacao_empresas", details: `${rows.length} empresas${fs.length ? ` · filtros: ${fs.map(([k, v]) => `${k}=${Array.isArray(v) ? v.join("|") : v}`).join(", ")}` : " · base toda"}` });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
