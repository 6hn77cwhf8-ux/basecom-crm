/** Prospeção por email, 2.ª parte (28/12/2026): proposta em curso, textos em Configurações e lotes para aprovar. Só dados fictícios. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { DEFAULT_EMAIL_CAMPAIGN } from "@basecom/shared";
import { createDb } from "../db/client.js";
import { companies, companyContacts, emailBatches, emailProspects, opportunities, settings, users } from "../db/schema.js";
import { buildApp } from "../app.js";
import { hashPassword } from "../auth/service.js";
import { encrypt } from "../auth/crypto.js";
import { currentTotp, newTotpSecret } from "../auth/totp.js";
import { setSetting } from "../settings.js";
import { emailDecision } from "./eligibility.js";

const url = process.env.DATABASE_URL;
const KEY = Buffer.alloc(32, 7).toString("base64");

function nif(base8: string) {
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(base8[i]) * (9 - i);
  const r = sum % 11;
  return base8 + String(r < 2 ? 0 : 11 - r);
}

describe.skipIf(!url)("Prospeção por email — lotes", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const app = buildApp({ db, encryptionKey: KEY });
  const tag = String(Date.now()).slice(-6);
  const district = `Distrito ${tag}`;
  const adminEmail = `lotadm-${tag}@basecom.invalid`, salesEmail = `lotcom-${tag}@basecom.invalid`;
  const secret = newTotpSecret();
  const n = (k: number) => nif(`6${tag}${k}`);
  const ids: string[] = [];
  let adminId = "", admin = {}, seller = {};
  const signers = [
    { id: `a${tag}`, name: "Rita Exemplo", mailbox: "rita@exemplo.invalid", phone: "910 000 001", active: true },
    { id: `b${tag}`, name: "Rui Exemplo", mailbox: "rui@exemplo.invalid", phone: "910 000 002", active: true },
    { id: `c${tag}`, name: "Sem Dados", mailbox: "", phone: "", active: false },
  ];
  const config = (over: Partial<typeof DEFAULT_EMAIL_CAMPAIGN> = {}) => setSetting(db, "emailCampaign", { ...DEFAULT_EMAIL_CAMPAIGN, signers, ...over }, adminId);
  const approve = (b: { id: string; configHash: string }, hash = b.configHash) => app.inject({ method: "POST", url: `/email-batches/${b.id}/approve`, payload: { configHash: hash }, headers: admin });
  const view = async (id: string) => (await app.inject({ method: "GET", url: `/email-batches/${id}`, headers: admin })).json();
  const rename = (id: string, companyId: string, name: string) => app.inject({ method: "PUT", url: `/email-batches/${id}/items/${companyId}/name`, payload: { name }, headers: admin });
  const prepare = (body: object, auth: object = admin) => app.inject({ method: "POST", url: "/email-batches", payload: { sequence: "prospect", district, quantity: 10, ...body }, headers: auth });

  beforeAll(async () => {
    const passwordHash = await hashPassword("Correta-123");
    const [a] = await db.insert(users).values({ name: `Admin lote ${tag}`, email: adminEmail, role: "admin", passwordHash, mustChangePassword: false, totpEnabled: true, totpSecretEnc: encrypt(secret, KEY) }).returning();
    await db.insert(users).values({ name: `Comercial lote ${tag}`, email: salesEmail, role: "sales", passwordHash, mustChangePassword: false, totpEnabled: true, totpSecretEnc: encrypt(secret, KEY) });
    adminId = a!.id;
    const login = async (email: string) => {
      const first = await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: "Correta-123" } });
      const r = await app.inject({ method: "POST", url: "/auth/totp", payload: { challengeToken: first.json().challengeToken, code: currentTotp(secret, email) } });
      return { authorization: `Bearer ${r.json().token}` };
    };
    admin = await login(adminEmail);
    seller = await login(salesEmail);
  });
  beforeEach(async () => {
    await clean();
    await config();
    const rows = await db.insert(companies).values([1, 2, 3, 4, 5, 6].map((k) => ({ nif: n(k), name: `Fictícia ${k} ${tag}`, nameKey: `ficticia ${k} ${tag}`, accountType: "prospect" as const, district, sector: k % 2 ? "Restauração" : "Comércio" }))).returning({ id: companies.id });
    ids.splice(0, ids.length, "", ...rows.map((r) => r.id));
    await db.insert(emailProspects).values(rows.map((r, i) => ({ companyId: r.id, email: `lote${i + 1}-${tag}@lotes.invalid`, send: true, emailValid: true, sequence: "prospect" })));
  });
  async function clean() {
    await db.execute(sql`delete from email_batches where created_by = ${adminId || "00000000-0000-4000-8000-000000000000"}::uuid`);
    await db.delete(companies).where(inArray(companies.nif, [1, 2, 3, 4, 5, 6].map(n)));
  }
  afterAll(async () => {
    await clean();
    await db.delete(settings).where(eq(settings.key, "emailCampaign"));
    const who = sql`(select id from users where email in (${adminEmail}, ${salesEmail}))`;
    await db.execute(sql`delete from sessions where user_id in ${who}`);
    await db.execute(sql`delete from auth_challenges where user_id in ${who}`);
    await db.execute(sql`delete from audit_log where user_id in ${who}`);
    await db.execute(sql`delete from users where email in (${adminEmail}, ${salesEmail})`);
    await app.close(); await pool.end();
  });

  describe("proposta em curso", () => {
    it("da Proposta em diante a empresa deixa de receber, com motivo próprio; Interesse e Levantamento não param", async () => {
      await db.insert(opportunities).values({ companyId: ids[1]!, ownerId: adminId, stage: "survey" });
      expect((await emailDecision(db, ids[1]!)).allowed).toBe(true);
      for (const stage of ["proposal", "negotiation", "documents"]) {
        await db.update(opportunities).set({ stage }).where(eq(opportunities.companyId, ids[1]!));
        expect(await emailDecision(db, ids[1]!)).toEqual({ allowed: false, reason: "proposal_open" });
      }
    });

    it("as etapas que param os emails mudam em Configurações", async () => {
      await db.insert(opportunities).values({ companyId: ids[1]!, ownerId: adminId, stage: "interest" });
      await config({ stopStages: ["interest"] });
      expect(await emailDecision(db, ids[1]!)).toEqual({ allowed: false, reason: "proposal_open" });
    });

    it("uma venda feita continua a ficar de fora pelo motivo «venda feita»", async () => {
      await db.insert(opportunities).values({ companyId: ids[1]!, ownerId: adminId, stage: "won" });
      expect(await emailDecision(db, ids[1]!)).toEqual({ allowed: false, reason: "sold" });
    });
  });

  describe("textos em Configurações", () => {
    const put = (value: object, auth: object = admin) => app.inject({ method: "PUT", url: "/settings/emailCampaign", payload: value, headers: auth });
    it("recusa um campo que não existe e exige três emails por sequência", async () => {
      const bad = structuredClone(DEFAULT_EMAIL_CAMPAIGN);
      bad.sequences.prospect[0]!.body += " {cargo}";
      expect((await put(bad)).statusCode).toBe(400);
      const short = structuredClone(DEFAULT_EMAIL_CAMPAIGN);
      short.sequences.nos_client.pop();
      expect((await put(short)).statusCode).toBe(400);
      expect((await put(DEFAULT_EMAIL_CAMPAIGN)).statusCode).toBe(200);
    });
    it("só o Administrador muda os textos", async () => {
      expect((await put(DEFAULT_EMAIL_CAMPAIGN, seller)).statusCode).toBe(403);
    });
  });

  describe("lotes", () => {
    it("mostra quantas entram e quantas ficam de fora, com os motivos, e os emails tal como vão sair", async () => {
      await db.update(companies).set({ doNotContact: true }).where(eq(companies.id, ids[1]!));
      await db.update(emailProspects).set({ emailValid: null }).where(eq(emailProspects.companyId, ids[2]!));
      await db.insert(opportunities).values({ companyId: ids[3]!, ownerId: adminId, stage: "proposal" });
      await db.insert(companyContacts).values({ companyId: ids[4]!, kind: "person", value: "Ana Teste", personName: "Ana Teste", salutation: "Dra.", isPrimary: true });
      const r = await prepare({});
      expect(r.statusCode, r.body).toBe(200);
      const b = r.json();
      expect(b.status).toBe("draft");
      expect(b.counts).toMatchObject({ candidates: 6, included: 3, leftover: 0 });
      expect(b.counts.out).toEqual(expect.arrayContaining([
        { key: "do_not_contact", label: "«Não contactar»", n: 1 },
        { key: "email_not_verified", label: "Email por verificar", n: 1 },
        { key: "proposal_open", label: "Proposta em curso", n: 1 },
      ]));
      expect(b.samples).toHaveLength(3);
      const s4 = b.samples.find((s: { companyId: string }) => s.companyId === ids[4]);
      expect(s4.emails).toHaveLength(3);
      expect(s4.emails[0].text.startsWith("Olá Dra. Ana Teste,")).toBe(true);
      for (const s of b.samples) for (const m of s.emails) {
        expect(m.ok).toBe(true);
        expect(m.html).toContain(">Sim, quero falar</a>");
        expect(m.html).toContain(">Não tenho interesse</a>");
        expect(m.html).toMatch(/href="https:\/\/crm\.basecom\.pt\/cancelar-emails\?t=[^"]+"/);
        expect(m.html).toContain("https://crm.basecom.pt/app/email/assinatura-nos-basecom.png");
      }
      // O endereço de cancelar é o da 1.ª parte e funciona.
      const cancel = s4.emails[2].html.match(/href="https:\/\/crm\.basecom\.pt(\/cancelar-emails\?t=[^"]+)"/)[1].replace(/&amp;/g, "&");
      expect((await app.inject({ method: "GET", url: cancel })).statusCode).toBe(200);
    });

    it("filtra por setor e por quantidade (o resto fica para outro lote)", async () => {
      const b = (await prepare({ sector: "Restauração", quantity: 2 })).json();
      expect(b.counts).toMatchObject({ candidates: 3, included: 2, leftover: 1 });
    });

    it("reparte por igual pelas pessoas ativas; quem está inativo não assina", async () => {
      const b = (await prepare({})).json();
      expect(b.signers.sort((x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name))).toEqual([{ name: "Rita Exemplo", n: 3 }, { name: "Rui Exemplo", n: 3 }]);
    });

    it("sem telemóvel ou caixa de quem assina, o email fica bloqueado com o motivo", async () => {
      await config({ signers: [{ ...signers[0]!, phone: "" }] });
      const b = (await prepare({})).json();
      expect(b.counts.included).toBe(0);
      expect(b.counts.out).toEqual([{ key: "missing:o telemóvel de quem assina", label: "Email bloqueado: falta o telemóvel de quem assina", n: 6 }]);
    });

    it("uma empresa não entra em dois lotes por enviar; recusar o lote liberta-a", async () => {
      const first = (await prepare({})).json();
      expect((await prepare({})).json().counts).toMatchObject({ included: 0, out: [{ key: "in_batch", label: "Já está noutro lote por enviar", n: 6 }] });
      expect((await app.inject({ method: "POST", url: `/email-batches/${first.id}/reject`, headers: admin })).json().status).toBe("rejected");
      expect((await prepare({})).json().counts.included).toBe(6);
    });

    it("aprovar só deixa pronto: fixa quem assina, não envia nada e não se aprova duas vezes", async () => {
      const b = (await prepare({})).json();
      const ok = await approve(b);
      expect(ok.json().status).toBe("approved");
      const ps = await db.select().from(emailProspects).where(inArray(emailProspects.companyId, ids.slice(1)));
      expect(ps.every((p) => p.state === "not_started" && p.step === 0 && !!p.signerId)).toBe(true);
      expect((await approve(b)).statusCode).toBe(409);
      expect((await app.inject({ method: "POST", url: `/email-batches/${b.id}/reject`, headers: admin })).statusCode).toBe(409);
      // A aprovação não substitui a decisão no envio: quem pedir para sair depois fica de fora na mesma.
      await db.update(companies).set({ doNotEmail: true }).where(eq(companies.id, ids[1]!));
      expect(await emailDecision(db, ids[1]!)).toEqual({ allowed: false, reason: "opted_out" });
    });

    it("a mesma pessoa assina os três emails: quem já tem pessoa atribuída mantém-na", async () => {
      await db.update(emailProspects).set({ signerId: signers[1]!.id }).where(inArray(emailProspects.companyId, ids.slice(1)));
      const b = (await prepare({})).json();
      expect(b.signers).toEqual([{ name: "Rui Exemplo", n: 6 }]);
      expect(b.samples.every((s: { signer: string }) => s.signer === "Rui Exemplo")).toBe(true);
    });

    it("só o Administrador vê, prepara e aprova lotes", async () => {
      expect((await prepare({}, seller)).statusCode).toBe(403);
      expect((await app.inject({ method: "GET", url: "/email-batches", headers: seller })).statusCode).toBe(403);
      const b = (await prepare({})).json();
      expect((await app.inject({ method: "POST", url: `/email-batches/${b.id}/approve`, headers: seller })).statusCode).toBe(403);
      expect((await db.select().from(emailBatches).where(eq(emailBatches.id, b.id)))[0]!.status).toBe("draft");
    });
  });

  describe("acertos de 28/12/2026: nome da empresa e lote fechado", () => {
    it("o email usa o nome curto e normal; a ficha não muda; a lista mostra todas as empresas", async () => {
      await db.update(companies).set({ name: `PADARIA FICTÍCIA ${tag}, LDA` }).where(eq(companies.id, ids[1]!));
      const b = (await prepare({})).json();
      expect(b.items).toHaveLength(6);
      const it1 = b.items.find((x: { companyId: string }) => x.companyId === ids[1]);
      expect(it1).toMatchObject({ company: `Padaria Fictícia ${tag}`, original: `PADARIA FICTÍCIA ${tag}, LDA`, custom: false, blocked: [] });
      const s1 = (await app.inject({ method: "GET", url: `/email-batches/${b.id}/items/${ids[1]}`, headers: admin })).json();
      expect(s1.emails[0].subject).toBe(`Comunicações da Padaria Fictícia ${tag}`);
      expect(s1.emails[0].html).not.toContain("LDA");
      // A resposta já escrita também leva o nome curto.
      expect(s1.emails[0].html).toContain(encodeURIComponent(`comunicações da Padaria Fictícia ${tag}`));
      expect((await db.select().from(companies).where(eq(companies.id, ids[1]!)))[0]!.name).toBe(`PADARIA FICTÍCIA ${tag}, LDA`);
    });

    it("o Administrador corrige um nome antes de aprovar; fica guardado para os emails seguintes; vazio volta ao automático", async () => {
      const b = (await prepare({})).json();
      const r = await rename(b.id, ids[2]!, "  Casa   Exemplo  ");
      expect(r.statusCode).toBe(200);
      expect(r.json().items.find((x: { companyId: string }) => x.companyId === ids[2])).toMatchObject({ company: "Casa Exemplo", custom: true });
      expect((await db.select().from(companies).where(eq(companies.id, ids[2]!)))[0]!.name).toBe(`Fictícia 2 ${tag}`);
      // Num lote novo, a correção continua.
      await app.inject({ method: "POST", url: `/email-batches/${b.id}/reject`, headers: admin });
      const b2 = (await prepare({})).json();
      expect(b2.items.find((x: { companyId: string }) => x.companyId === ids[2]).company).toBe("Casa Exemplo");
      const back = (await rename(b2.id, ids[2]!, "")).json();
      expect(back.items.find((x: { companyId: string }) => x.companyId === ids[2])).toMatchObject({ company: `Fictícia 2 ${tag}`, custom: false });
      // Num lote aprovado já não se corrige.
      await approve(b2);
      expect((await rename(b2.id, ids[2]!, "Outro Nome")).statusCode).toBe(409);
      expect((await rename(b2.id, ids[2]!, "x".repeat(200))).statusCode).toBe(400);
    });

    it("se as Configurações mudarem entre preparar e aprovar, avisa, mostra os emails novos e só aprova depois de os ver", async () => {
      const b = (await prepare({})).json();
      expect(b.configChanged).toBe(false);
      const seq = structuredClone(DEFAULT_EMAIL_CAMPAIGN.sequences);
      seq.prospect[0]!.subject = "Assunto novo da {empresa}";
      await config({ sequences: seq });
      expect((await approve(b)).statusCode).toBe(409);
      const v = await view(b.id);
      expect(v.configChanged).toBe(true);
      expect(v.samples[0].emails[0].subject).toBe(`Assunto novo da ${v.samples[0].company}`);
      expect((await approve(v)).json().status).toBe("approved");
    });

    it("se depois de mudar as Configurações um email ficar bloqueado, o lote não se aprova", async () => {
      const b = (await prepare({})).json();
      await config({ signers: signers.map((x) => ({ ...x, phone: "" })) });
      const v = await view(b.id);
      expect(v.items.every((x: { blocked: string[] }) => x.blocked.includes("o telemóvel de quem assina"))).toBe(true);
      const r = await approve(v);
      expect(r.statusCode).toBe(409);
      expect(r.json().error ?? r.body).toMatch(/bloqueados/);
    });

    it("um lote aprovado fica fechado: mudar as Configurações e os nomes depois não o altera", async () => {
      await db.update(companies).set({ name: `OFICINA FICTÍCIA ${tag} UNIPESSOAL LDA` }).where(eq(companies.id, ids[1]!));
      await db.insert(companyContacts).values({ companyId: ids[1]!, kind: "person", value: "Ana Teste", personName: "Ana Teste", salutation: "Dra.", isPrimary: true });
      const b = (await prepare({})).json();
      const before = (await app.inject({ method: "GET", url: `/email-batches/${b.id}/items/${ids[1]}`, headers: admin })).json();
      const approved = (await approve(b)).json();
      expect(approved).toMatchObject({ status: "approved", frozen: true, settingsChangedSince: false });

      // Depois de aprovar: textos, botões, resposta, linha do cargo, quem assina, nome da empresa e do contacto mudam.
      const seq = structuredClone(DEFAULT_EMAIL_CAMPAIGN.sequences);
      seq.prospect[0]!.subject = "Outro assunto {empresa}";
      await config({ sequences: seq, buttons: { yes: "Falar já", no: "Sair" }, replyText: "Outra resposta {empresa}", signatureRole: "Outra linha",
        signers: signers.map((x) => ({ ...x, name: x.name + " Novo", phone: "999 999 999" })) });
      await db.update(companies).set({ name: "Nome Novo Na Ficha" }).where(eq(companies.id, ids[1]!));
      await db.update(emailProspects).set({ companyNameOverride: "Correção Posterior" }).where(eq(emailProspects.companyId, ids[1]!));
      await db.update(companyContacts).set({ personName: "Outro Contacto" }).where(eq(companyContacts.companyId, ids[1]!));

      const after = (await app.inject({ method: "GET", url: `/email-batches/${b.id}/items/${ids[1]}`, headers: admin })).json();
      // Tudo igual ao que foi aprovado; só a ligação para cancelar é calculada de novo (cifrada de cada vez).
      const noLink = (x: unknown) => JSON.stringify(x).replace(/cancelar-emails\?t=[A-Za-z0-9._-]+/g, "cancelar-emails?t=…");
      expect(noLink(after)).toBe(noLink(before));
      expect(after.company).toBe(`Oficina Fictícia ${tag}`);
      expect(after.emails[0].html).toContain("Olá Dra. Ana Teste,");
      expect(after.emails[0].html).toContain("Gestor de Clientes NOS · Intermediário exclusivo NOS Empresas");
      const v = await view(b.id);
      expect(v).toMatchObject({ frozen: true, settingsChangedSince: true });
      expect(v.signers.map((x: { name: string }) => x.name).sort()).toEqual(["Rita Exemplo", "Rui Exemplo"]);
      // A ligação para cancelar continua a ser calculada na hora e a decisão de envio continua a valer.
      expect(after.emails[0].html).toContain("/cancelar-emails?");
      await db.update(companies).set({ doNotEmail: true }).where(eq(companies.id, ids[1]!));
      expect((await emailDecision(db, ids[1]!)).allowed).toBe(false);
    });
  });
});
