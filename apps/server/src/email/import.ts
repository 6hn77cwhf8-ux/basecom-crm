import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { eq, sql } from "drizzle-orm";
import { cleanNif } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { auditLog, companies, emailOptOuts, emailProspects } from "../db/schema.js";
import { markOptedOut } from "./unsubscribe.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { readWorkbook } from "../imports/excel.js";
import type { EmailSequence } from "./eligibility.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PROBLEMS = 200;
const key = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const COLUMNS = { id: ["id crm", "id do crm"], nif: ["nif", "nipc"], sequence: ["sequencia"], send: ["enviar"], email: ["email a usar"], reserve: ["email reserva"], valid: ["email valido"] };
type Column = keyof typeof COLUMNS;

export type EmailImportReport = {
  applied: boolean;
  summary: { rows: number; linked: number; toSend: number; shared: number; prospects: number; nosClients: number; notFound: number; rejected: number };
  /** As primeiras linhas que não entraram, com o motivo. */
  problems: { line: number; nif: string; problem: string }[];
};

/** Lê o ficheiro (CSV com «;» ou Excel) para uma tabela; a linha 1 é o cabeçalho. */
async function readTable(data: Buffer): Promise<{ headers: string[]; rows: unknown[][] }> {
  if (data.subarray(0, 2).toString("latin1") === "PK") {
    const [sheet] = await readWorkbook(data);
    return sheet ?? { headers: [], rows: [] };
  }
  const wb = new ExcelJS.Workbook();
  const ws = await wb.csv.read(Readable.from([data.toString("utf8").replace(/^\uFEFF/, "")]), { parserOptions: { delimiter: ";" }, map: (v: unknown) => v });
  const table: unknown[][] = [];
  ws.eachRow({ includeEmpty: true }, (r) => { table.push((r.values as unknown[]).slice(1)); });
  return { headers: (table[0] ?? []).map((h) => String(h ?? "")), rows: table.slice(1) };
}

const yesNo = (v: string) => (v === "sim" ? true : v === "nao" ? false : null);
const sequenceOf = (v: string): EmailSequence | null => (v === "captacao" ? "prospect" : v.startsWith("clientes nos") ? "nos_client" : null);

/**
 * Importa o ficheiro de prospeção por email. Com apply=false só mostra o que mudaria.
 * Liga cada linha pela coluna «ID CRM», se existir, ou pelo NIF (único no CRM). Nunca cria empresas,
 * nunca recomeça uma sequência e nunca retira um pedido para sair.
 */
export async function importEmailProspects(db: Db, user: PublicUser, fileName: string, data: Buffer, apply: boolean): Promise<EmailImportReport> {
  let table;
  try { table = await readTable(data); } catch { throw new AuthError(400, "Não foi possível ler o ficheiro. Use o CSV da prospeção ou o mesmo em Excel (.xlsx)."); }
  const heads = table.headers.map(key);
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, heads.findIndex((h) => names.includes(h))])) as Record<Column, number>;
  const missing = [at.id < 0 && at.nif < 0 ? "NIF" : "", at.sequence < 0 ? "Sequência" : "", at.send < 0 ? "Enviar" : "", at.email < 0 ? "Email a usar" : ""].filter(Boolean);
  if (missing.length) throw new AuthError(400, `Este ficheiro não é o da prospeção por email. Faltam as colunas: ${missing.join(", ")}.`);

  const base = await db.select({ id: companies.id, nif: companies.nif }).from(companies);
  const byId = new Map(base.map((c) => [c.id, c])), byNif = new Map(base.map((c) => [c.nif, c]));
  const problems: EmailImportReport["problems"] = [];
  let notFound = 0, rejected = 0;
  const seen = new Set<string>();
  const items: (typeof emailProspects.$inferInsert)[] = [];

  table.rows.forEach((row, i) => {
    const cell = (c: Column) => (at[c] < 0 ? "" : String(row[at[c]] ?? "").trim());
    const nif = cleanNif(cell("nif")), id = cell("id").toLowerCase();
    if (!row.some((v) => String(v ?? "").trim())) return;
    const problem = (text: string) => { problems.push({ line: i + 2, nif, problem: text }); };
    const reject = (text: string) => { rejected++; problem(text); };
    const co = id ? byId.get(id) : byNif.get(nif);
    if (!co) { notFound++; return problem("Empresa não encontrada no CRM."); }
    if (nif && co.nif !== nif) return reject(`O ID CRM é da empresa com o NIF ${co.nif}, não deste NIF.`);
    if (seen.has(co.id)) return reject("Empresa repetida no ficheiro: ficou a primeira linha.");
    const email = cell("email").toLowerCase(), reserve = cell("reserve").toLowerCase();
    if (!EMAIL.test(email)) return reject("«Email a usar» em falta ou inválido.");
    const sequence = sequenceOf(key(cell("sequence")));
    if (!sequence) return reject(`Sequência desconhecida: «${cell("sequence")}».`);
    const send = yesNo(key(cell("send")));
    if (send === null) return reject("A coluna «Enviar» tem de dizer Sim ou Não.");
    const valid = key(cell("valid"));
    if (valid && yesNo(valid) === null) return reject("A coluna «Email válido» tem de dizer Sim, Não ou ficar vazia.");
    seen.add(co.id);
    items.push({ companyId: co.id, email, reserveEmail: EMAIL.test(reserve) ? reserve : null, emailValid: yesNo(valid), send, sequence });
  });

  // Cada endereço recebe por uma só empresa: contam as linhas do ficheiro e as que já cá estavam.
  const taken = new Set((await db.select({ id: emailProspects.companyId, email: emailProspects.email }).from(emailProspects).where(eq(emailProspects.send, true)))
    .filter((p) => !seen.has(p.id)).map((p) => p.email));
  for (const it of items) {
    if (!it.send) continue;
    if (taken.has(it.email)) it.send = false;
    else taken.add(it.email);
  }

  const count = (f: (x: (typeof items)[number]) => boolean) => items.filter(f).length;
  const summary = {
    rows: items.length + notFound + rejected, linked: items.length, toSend: count((x) => x.send), shared: count((x) => !x.send),
    prospects: count((x) => x.sequence === "prospect"), nosClients: count((x) => x.sequence === "nos_client"), notFound, rejected,
  };
  if (apply) {
    await db.transaction(async (tx) => {
      for (let i = 0; i < items.length; i += 1000) {
        await tx.insert(emailProspects).values(items.slice(i, i + 1000)).onConflictDoUpdate({
          target: emailProspects.companyId,
          set: {
            email: sql`excluded.email`, reserveEmail: sql`excluded.reserve_email`, send: sql`excluded.send`, sequence: sql`excluded.sequence`, updatedAt: new Date(),
            // Coluna vazia: fica a verificação que já havia, a não ser que o endereço tenha mudado.
            emailValid: sql`coalesce(excluded.email_valid, case when ${emailProspects.email} = excluded.email then ${emailProspects.emailValid} end)`,
          },
        });
      }
      // Quem já pediu para sair (pelo NIF ou pelo endereço) fica logo marcado, também se a empresa voltou a entrar no CRM.
      const nifOf = new Map(base.map((c) => [c.id, c.nif]));
      const outs = !items.length ? [] : await tx.select({ nif: emailOptOuts.nif, email: emailOptOuts.email }).from(emailOptOuts)
        .where(sql`${emailOptOuts.nif} in (select jsonb_array_elements_text(${JSON.stringify(items.map((x) => nifOf.get(x.companyId)!))}::jsonb))
          or ${emailOptOuts.email} in (select jsonb_array_elements_text(${JSON.stringify(items.map((x) => x.email))}::jsonb))`);
      await markOptedOut(tx, outs, "Já tinha pedido para não receber emails. Marcada «Não contactar por email» na importação da lista.", `Importação ${fileName}`);
      await tx.insert(auditLog).values({
        userId: user.id, action: "importacao_prospecao_email", entity: "import",
        details: `${fileName} (${createHash("sha256").update(data).digest("hex").slice(0, 12)}): ${summary.linked} empresas ligadas, ${summary.toSend} para enviar, ${notFound} não encontradas, ${rejected} recusadas`,
      });
    });
  }
  return { applied: apply, summary, problems: problems.slice(0, MAX_PROBLEMS) };
}
