/** Prospeção por email (28/12/2026): importação, cancelamento e decisão de envio. Só dados fictícios. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, inArray, like, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, companyContacts, companyNotes, emailOptOuts, emailProspects, opportunities, users } from "../db/schema.js";
import { buildApp } from "../app.js";
import { hashPassword } from "../auth/service.js";
import { encrypt } from "../auth/crypto.js";
import { currentTotp, newTotpSecret } from "../auth/totp.js";
import { emailDecision } from "./eligibility.js";
import { unsubscribePath } from "./unsubscribe.js";

const url = process.env.DATABASE_URL;
const KEY = Buffer.alloc(32, 9).toString("base64");
const HEAD = "NIF;Nome;Situação;Sequência;Enviar;Email a usar;Email reserva;Empresas com este email;Nota;Email válido";
const NEW = "Captação", NOS = "Clientes NOS – renovação e upgrade";

function nif(base8: string) {
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(base8[i]) * (9 - i);
  const r = sum % 11;
  return base8 + String(r < 2 ? 0 : 11 - r);
}

describe.skipIf(!url)("Prospeção por email", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const app = buildApp({ db, encryptionKey: KEY });
  const tag = String(Date.now()).slice(-6);
  const adminEmail = `mailadm-${tag}@basecom.invalid`, salesEmail = `mailcom-${tag}@basecom.invalid`;
  const secret = newTotpSecret();
  const n = (k: number) => nif(`5${tag}${k}`);
  const mail = (k: number | string) => `empresa${k}-${tag}@exemplo.invalid`;
  const row = (k: number, o: { seq?: string; send?: string; email?: string; reserve?: string; note?: string; valid?: string; nif?: string } = {}) =>
    [o.nif ?? n(k), `"Fictícia ${k}; Lda"`, "", o.seq ?? NEW, o.send ?? "Sim", o.email ?? mail(k), o.reserve ?? "", "1", o.note ?? "", o.valid ?? ""].join(";");
  const csv = (...rows: string[]) => Buffer.from("\uFEFF" + [HEAD, ...rows].join("\r\n"), "utf8");
  const ids: string[] = [];
  let adminId = "", admin = {}, seller = {};

  const post = (body: Buffer, o: { apply?: boolean; auth?: object; code?: string } = {}) => app.inject({
    method: "POST", url: `/imports/email-prospects${o.apply ? "?apply=1" : ""}`, payload: body,
    headers: { "content-type": "application/octet-stream", "x-file-name": "prospecao.csv", ...(o.auth ?? admin), ...(o.apply ? { "x-code": o.code ?? currentTotp(secret, adminEmail) } : {}) },
  });
  const load = async (...rows: string[]) => { const r = await post(csv(...rows), { apply: true }); expect(r.statusCode, r.body).toBe(200); return r.json(); };
  const prospect = async (k: number) => (await db.select().from(emailProspects).where(eq(emailProspects.companyId, ids[k]!)))[0];
  const decide = (k: number) => emailDecision(db, ids[k]!);
  const link = (k: number, email = mail(k)) => unsubscribePath(KEY, { nif: n(k), email });

  beforeAll(async () => {
    const passwordHash = await hashPassword("Correta-123");
    const [a] = await db.insert(users).values({ name: `Admin mail ${tag}`, email: adminEmail, role: "admin", passwordHash, mustChangePassword: false, totpEnabled: true, totpSecretEnc: encrypt(secret, KEY) }).returning();
    await db.insert(users).values({ name: `Comercial mail ${tag}`, email: salesEmail, role: "sales", passwordHash, mustChangePassword: false, totpEnabled: true, totpSecretEnc: encrypt(secret, KEY) });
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
    const rows = await db.insert(companies).values([1, 2, 3, 4].map((k) => ({ nif: n(k), name: `Fictícia ${k} ${tag}`, nameKey: `ficticia ${k} ${tag}`, accountType: "prospect" as const }))).returning({ id: companies.id });
    ids.splice(0, ids.length, "", ...rows.map((r) => r.id));
  });
  async function clean() {
    await db.delete(companies).where(inArray(companies.nif, [1, 2, 3, 4].map(n)));
    await db.delete(emailOptOuts).where(like(emailOptOuts.email, `%-${tag}@exemplo.invalid`));
  }
  afterAll(async () => {
    await clean();
    const who = sql`(select id from users where email in (${adminEmail}, ${salesEmail}))`;
    await db.execute(sql`delete from sessions where user_id in ${who}`);
    await db.execute(sql`delete from auth_challenges where user_id in ${who}`);
    await db.execute(sql`delete from audit_log where user_id in ${who}`);
    await db.execute(sql`delete from audit_log where details like ${`%${tag}%`}`);
    await db.execute(sql`delete from users where email in (${adminEmail}, ${salesEmail})`);
    await app.close(); await pool.end();
  });

  describe("importação", () => {
    it("sem «apply» só mostra; não grava nada", async () => {
      const r = await post(csv(row(1), row(2, { seq: NOS })));
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({ applied: false, summary: { rows: 2, linked: 2, toSend: 2, prospects: 1, nosClients: 1, notFound: 0, rejected: 0 } });
      expect(await prospect(1)).toBeUndefined();
    });

    it("grava o email a usar, a reserva, a origem, a sequência e o estado inicial", async () => {
      await load(row(1, { reserve: mail("reserva1").toUpperCase() }), row(2, { seq: NOS, valid: "Sim" }));
      expect(await prospect(1)).toMatchObject({ email: mail(1), reserveEmail: mail("reserva1"), origin: "email_campaign", sequence: "prospect", state: "not_started", step: 0, send: true, emailValid: null });
      expect(await prospect(2)).toMatchObject({ sequence: "nos_client", emailValid: true });
    });

    it("só o Administrador, e gravar pede o código 2FA", async () => {
      expect((await post(csv(row(1)), { auth: seller })).statusCode).toBe(403);
      expect((await post(csv(row(1)), { apply: true, code: "000000" })).statusCode).toBe(403);
      expect(await prospect(1)).toBeUndefined();
    });

    it("liga pelo ID do CRM quando o ficheiro o traz e recusa se o NIF não bater certo", async () => {
      const file = (id: string, taxId: string) => Buffer.from(`ID CRM;NIF;Sequência;Enviar;Email a usar\n${id};${taxId};${NEW};Sim;${mail(1)}`);
      expect((await post(file(ids[1]!, ""))).json().summary).toMatchObject({ linked: 1, rejected: 0 });
      const bad = (await post(file(ids[1]!, n(2)))).json();
      expect(bad.summary).toMatchObject({ linked: 0, rejected: 1 });
      expect(bad.problems[0]).toMatchObject({ line: 2, problem: expect.stringContaining("NIF") });
    });

    it("não cria empresas: as desconhecidas, sem email ou com sequência desconhecida ficam na lista de problemas", async () => {
      const r = await load(row(9, { nif: nif(`4${tag}9`) }), row(1, { email: "sem-arroba" }), row(2, { seq: "Outra" }), row(3));
      expect(r.summary).toMatchObject({ rows: 4, linked: 1, notFound: 1, rejected: 2 });
      expect(r.problems.map((p: { line: number }) => p.line)).toEqual([2, 3, 4]);
      expect(await db.select().from(companies).where(eq(companies.nif, nif(`4${tag}9`)))).toHaveLength(0);
    });

    it("um email partilhado só é enviado por uma empresa, mesmo que o ficheiro diga «Sim» às duas", async () => {
      const r = await load(row(1, { email: mail("comum") }), row(2, { email: mail("comum") }), row(3, { email: mail("comum"), send: "Não" }));
      expect(r.summary).toMatchObject({ linked: 3, toSend: 1, shared: 2 });
      expect([(await prospect(1))!.send, (await prospect(2))!.send, (await prospect(3))!.send]).toEqual([true, false, false]);
      // Num ficheiro posterior só com a segunda empresa, continua a contar a que já envia.
      await load(row(2, { email: mail("comum") }));
      expect((await prospect(2))!.send).toBe(false);
    });

    it("importar de novo não recomeça a sequência nem apaga a verificação do email", async () => {
      await load(row(1, { valid: "Sim" }));
      await db.update(emailProspects).set({ state: "active", step: 2 }).where(eq(emailProspects.companyId, ids[1]!));
      await load(row(1));
      expect(await prospect(1)).toMatchObject({ state: "active", step: 2, emailValid: true });
      // Endereço novo: a verificação antiga já não serve.
      await load(row(1, { email: mail("novo1") }));
      expect(await prospect(1)).toMatchObject({ email: mail("novo1"), step: 2, emailValid: null });
    });

    it("recusa um ficheiro sem as colunas necessárias", async () => {
      const r = await post(Buffer.from("Nome;Morada\nA;B"));
      expect(r.statusCode).toBe(400);
      expect(r.json().error).toContain("Email a usar");
    });
  });

  describe("cancelamento", () => {
    it("abrir a ligação só mostra a confirmação (os antivírus abrem ligações sozinhos)", async () => {
      const r = await app.inject({ method: "GET", url: link(1) });
      expect(r.statusCode).toBe(200);
      expect(r.headers["content-type"]).toContain("text/html");
      expect(r.headers["cache-control"]).toBe("no-store");
      expect(r.body).toContain("<form");
      expect((await db.select().from(companies).where(eq(companies.id, ids[1]!)))[0]!.doNotEmail).toBe(false);
    });

    it("confirmar marca a empresa, pára a sequência e fica no histórico; repetir não duplica", async () => {
      await load(row(1, { valid: "Sim" }));
      const go = () => app.inject({ method: "POST", url: link(1), payload: "List-Unsubscribe=One-Click", headers: { "content-type": "application/x-www-form-urlencoded" } });
      expect((await go()).statusCode).toBe(200);
      expect((await go()).statusCode).toBe(200);
      const [co] = await db.select().from(companies).where(eq(companies.id, ids[1]!));
      expect(co).toMatchObject({ doNotEmail: true, doNotContact: false });
      expect((await prospect(1))!.state).toBe("opted_out");
      expect(await db.select().from(companyNotes).where(eq(companyNotes.companyId, ids[1]!))).toHaveLength(1);
      expect(await db.select().from(emailOptOuts).where(eq(emailOptOuts.email, mail(1)))).toHaveLength(1);
    });

    it("marca também as outras empresas com o mesmo endereço", async () => {
      await load(row(1, { valid: "Sim" }), row(2, { email: mail(1), send: "Não", valid: "Sim" }));
      expect((await app.inject({ method: "POST", url: link(1) })).statusCode).toBe(200);
      for (const k of [1, 2]) {
        expect((await db.select().from(companies).where(eq(companies.id, ids[k]!)))[0]!.doNotEmail).toBe(true);
        expect((await prospect(k))!.state).toBe("opted_out");
      }
      expect((await db.select().from(companies).where(eq(companies.id, ids[3]!)))[0]!.doNotEmail).toBe(false);
    });

    it("importar de novo não retira o pedido para sair; uma empresa que volta a entrar fica logo marcada", async () => {
      await load(row(1, { valid: "Sim" }));
      await app.inject({ method: "POST", url: link(1) });
      await load(row(1, { valid: "Sim" }));
      expect((await prospect(1))!.state).toBe("opted_out");
      await db.delete(companies).where(eq(companies.id, ids[1]!));
      const [co] = await db.insert(companies).values({ nif: n(1), name: `Fictícia 1 ${tag}`, nameKey: "x", accountType: "prospect" }).returning();
      ids[1] = co!.id;
      await load(row(1, { valid: "Sim" }));
      expect((await db.select().from(companies).where(eq(companies.id, ids[1]!)))[0]!.doNotEmail).toBe(true);
      expect((await prospect(1))!.state).toBe("opted_out");
    });

    it("aceita também o formato multipart do botão de um clique", async () => {
      const r = await app.inject({ method: "POST", url: link(1), payload: "--x\r\nContent-Disposition: form-data; name=\"List-Unsubscribe\"\r\n\r\nOne-Click\r\n--x--", headers: { "content-type": "multipart/form-data; boundary=x" } });
      expect(r.statusCode).toBe(200);
      expect((await decide(1))).toEqual({ allowed: false, reason: "opted_out" });
    });

    it("uma ligação alterada, sem assinatura ou feita com outra chave não faz nada", async () => {
      const good = link(1);
      const flipped = good.slice(0, -4) + (good.endsWith("AAAA") ? "BBBB" : "AAAA");
      const other = unsubscribePath(Buffer.alloc(32, 1).toString("base64"), { nif: n(1), email: mail(1) });
      for (const u of [flipped, other, "/cancelar-emails", "/cancelar-emails?t=abc"]) {
        expect((await app.inject({ method: "GET", url: u })).statusCode).toBe(400);
        expect((await app.inject({ method: "POST", url: u })).statusCode).toBe(400);
      }
      expect((await db.select().from(companies).where(eq(companies.id, ids[1]!)))[0]!.doNotEmail).toBe(false);
    });

    it("continua a valer se a empresa for apagada e voltar a entrar com outro email", async () => {
      await db.delete(companies).where(eq(companies.id, ids[1]!));
      expect((await app.inject({ method: "POST", url: link(1) })).statusCode).toBe(200);
      const [co] = await db.insert(companies).values({ nif: n(1), name: `Fictícia 1 ${tag}`, nameKey: "x", accountType: "prospect" }).returning();
      ids[1] = co!.id;
      await load(row(1, { email: mail("outro"), valid: "Sim" }));
      expect(await decide(1)).toEqual({ allowed: false, reason: "opted_out" });
    });
  });

  describe("decisão de envio", () => {
    const patch = (k: number, v: Partial<typeof companies.$inferInsert>) => db.update(companies).set(v).where(eq(companies.id, ids[k]!));
    beforeEach(async () => { await load(row(1, { valid: "Sim" }), row(2, { seq: NOS, valid: "Sim" })); });

    it("diz que sim, com o email e a sequência certa, também para empresas em carteira", async () => {
      await patch(1, { ownerId: adminId });
      expect(await decide(1)).toEqual({ allowed: true, email: mail(1), sequence: "prospect" });
      expect(await decide(2)).toEqual({ allowed: true, email: mail(2), sequence: "nos_client" });
    });

    it.each([
      ["do_not_contact", { doNotContact: true }],
      ["company_closed", { inactive: true }],
      ["opted_out", { doNotEmail: true }],
      ["waiting_period", { campaignEligibleFrom: "2999-01-01" }],
      ["waiting_period", { dissatisfiedUntil: "2999-01-01" }],
    ] as const)("bloqueia por %s", async (reason, v) => {
      await patch(1, v);
      expect(await decide(1)).toEqual({ allowed: false, reason });
    });

    it("um prazo de recusa que já passou não bloqueia", async () => {
      await patch(1, { campaignEligibleFrom: "2020-01-01", dissatisfiedUntil: "2020-01-01" });
      expect((await decide(1)).allowed).toBe(true);
    });

    it("bloqueia todas as empresas que usam um endereço que pediu para sair", async () => {
      await db.insert(emailOptOuts).values({ nif: n(3), email: mail(1) });
      expect(await decide(1)).toEqual({ allowed: false, reason: "opted_out" });
      expect((await decide(2)).allowed).toBe(true);
    });

    it("bloqueia fora da campanha, email partilhado, por verificar, inválido ou marcado «Incorreto»", async () => {
      expect(await decide(3)).toEqual({ allowed: false, reason: "not_in_campaign" });
      const set = (v: Partial<typeof emailProspects.$inferInsert>) => db.update(emailProspects).set(v).where(eq(emailProspects.companyId, ids[1]!));
      await set({ send: false }); expect(await decide(1)).toEqual({ allowed: false, reason: "shared_email" });
      await set({ send: true, emailValid: null }); expect(await decide(1)).toEqual({ allowed: false, reason: "email_not_verified" });
      await set({ emailValid: false }); expect(await decide(1)).toEqual({ allowed: false, reason: "email_invalid" });
      await set({ emailValid: true });
      await db.insert(companyContacts).values({ companyId: ids[1]!, kind: "email", value: mail(1), status: "incorrect" });
      expect(await decide(1)).toEqual({ allowed: false, reason: "email_invalid" });
    });

    it("bloqueia quando a sequência acabou ou a empresa respondeu", async () => {
      for (const [state, reason] of [["replied", "replied"], ["finished", "sequence_ended"]]) {
        await db.update(emailProspects).set({ state }).where(eq(emailProspects.companyId, ids[1]!));
        expect(await decide(1)).toEqual({ allowed: false, reason });
      }
    });

    it("bloqueia empresas com venda feita, como nas outras campanhas", async () => {
      await db.insert(opportunities).values({ companyId: ids[1]!, ownerId: adminId, stage: "won" });
      expect(await decide(1)).toEqual({ allowed: false, reason: "sold" });
    });

    it("uma empresa que não existe nunca recebe", async () => {
      expect(await emailDecision(db, "00000000-0000-4000-8000-000000000000")).toEqual({ allowed: false, reason: "not_found" });
    });
  });
});
