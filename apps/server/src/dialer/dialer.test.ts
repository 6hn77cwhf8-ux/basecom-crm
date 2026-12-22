import { lisbonDay } from "@basecom/shared";
import { daySummary, endClient } from "../time/service.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companyNotes, notifications, calls, campaignEntries, campaignMembers, campaigns, companies, companyContacts, opportunities, tasks, meetings, users, walletChanges } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createCampaign } from "../campaigns/service.js";
import { scheduleFieldMeeting } from "./meeting.js";
import { createMeetingByNif, listMeetings, lookupNif, meetingLose, meetingOpportunity, meetingProposal, meetingReschedule, updateMeeting } from "../meetings/service.js";
import { endCall, skipEntry, myDialerCampaign, nextEntry, queueFollowUp, saveResult, setDialerCampaign, startCall, type ResultInput } from "./service.js";
import { callFromTask, closeTask, rescheduleTask } from "../agenda/service.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Power Dialer: consequências dos resultados", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  const district = `PD ${tag}`;
  type U = typeof users.$inferSelect;
  let admin: U, ana: U, bia: U;
  const coIds: string[] = [];
  const campIds: string[] = [];
  let campaignId = "";

  async function company(i: number, phones = 1) {
    const [c] = await db.insert(companies).values({ nif: `6${tag}${String(i).padStart(2, "0")}`, name: `Empresa ${tag} ${i}`, nameKey: `empresa ${tag} ${i}`, accountType: "prospect", district }).returning();
    for (let p = 0; p < phones; p++) await db.insert(companyContacts).values({ companyId: c!.id, kind: "phone", value: `9${tag}${i}${p}`, isPrimary: p === 0, personName: p === 0 ? "Maria Silva" : null, salutation: p === 0 ? "Srª" : null });
    coIds.push(c!.id);
    return c!.id;
  }
  /** Simula uma chamada completa a uma empresa da campanha. */
  async function call(u: U, input: ResultInput) {
    const n = await nextEntry(db, toPublic(u), campaignId);
    if (!n) throw new Error("fila vazia");
    const c = await startCall(db, toPublic(u), { companyId: n.company.id, contactId: n.phone?.id, entryId: n.entry.id, source: "new" });
    await endCall(db, toPublic(u), c.id);
    return { n, r: await saveResult(db, toPublic(u), c.id, input) };
  }
  const entryOf = async (companyId: string) => (await db.select().from(campaignEntries).where(and(eq(campaignEntries.companyId, companyId), eq(campaignEntries.campaignId, campaignId))))[0]!;
  const readyNow = (companyId: string) => db.update(campaignEntries).set({ nextAt: null }).where(eq(campaignEntries.companyId, companyId));

  beforeAll(async () => {
    const mk = (n: string, role: "admin" | "sales") => db.insert(users).values({ name: `${n} ${tag}`, email: `${n}-d${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    admin = await mk("adm", "admin"); ana = await mk("ana", "sales"); bia = await mk("bia", "sales");
    for (let i = 0; i < 8; i++) await company(i, i === 1 ? 1 : 2);
    const k = await createCampaign(db, toPublic(admin), { name: `PD ${tag}`, mode: "new", script: "Olá, sou {comercial}. Falo com {decisor1} da {empresa}?", filters: { districts: [district] }, memberIds: [ana.id, bia.id] });
    campaignId = k.id; campIds.push(k.id);
  });
  afterAll(async () => {
    await db.delete(campaigns).where(inArray(campaigns.id, campIds));
    // Campanha automática «Callbacks» criada por um destes utilizadores (base de dados vazia, como na verificação automática).
    await db.delete(campaigns).where(inArray(campaigns.createdBy, [admin.id, ana.id, bia.id]));
    await db.execute(sql`delete from calls where user_id in ${[ana.id, bia.id]}`);
    await db.execute(sql`delete from time_entries where user_id in ${[ana.id, bia.id]}`);
    await db.delete(companies).where(inArray(companies.id, coIds));
    await db.execute(sql`delete from audit_log where user_id in ${[admin.id, ana.id, bia.id]}`);
    await db.delete(users).where(inArray(users.id, [admin.id, ana.id, bia.id]));
    await pool.end();
  });

  it("cada comercial recebe uma empresa diferente e o script vem preenchido", async () => {
    const a = (await nextEntry(db, toPublic(ana), campaignId))!;
    const b = (await nextEntry(db, toPublic(bia), campaignId))!;
    expect(a.company.id).not.toBe(b.company.id);
    expect(a.script).toBe(`Olá, sou ana ${tag}. Falo com Srª Maria Silva da ${a.company.name}?`);
    // Dois passos: abertura e apresentação (NN, por omissão), com o tratamento falado do decisor.
    expect(a.scripts.pitch).toContain("NOS Empresas");
    expect(a.people[0]).toEqual({ salutation: "Srª", name: "Maria Silva" });
    expect(a.vars).toMatchObject({ campanha: `PD ${tag}`, empresa: a.company.name });
    // A mesma pessoa volta a receber a que tem reservada.
    expect((await nextEntry(db, toPublic(ana), campaignId))!.company.id).toBe(a.company.id);
  });

  it("Não atendeu: +2 h; à 3.ª tentativa do dia passa para o dia seguinte; nunca sai da fila (vai para o fim)", async () => {
    const { n } = await call(ana, { outcomeId: "no_answer" });
    let e = await entryOf(n.company.id);
    expect(e.attempts).toBe(1);
    expect(Math.abs(e.nextAt!.getTime() - Date.now() - 2 * 3600_000)).toBeLessThan(72 * 3600_000); // dentro do horário (fora de horas/fim de semana passa para o próximo período de trabalho)
    for (let i = 0; i < 2; i++) { await readyNow(n.company.id); await call(ana, { outcomeId: "no_answer" }); }
    e = await entryOf(n.company.id);
    expect(e.attempts).toBe(3);
    expect(e.nextAt!.getTime()).toBeGreaterThan(Date.now() + 3600_000); // amanhã
    for (let i = 0; i < 3; i++) { await readyNow(n.company.id); await db.update(campaignEntries).set({ attempts: 5 }).where(eq(campaignEntries.id, e.id)); }
    await readyNow(n.company.id);
    await call(ana, { outcomeId: "no_answer" });
    // 18 nov: 4 sem resposta no mesmo número → número em quarentena (passa ao seguinte); sem mais números → fim da fila.
    const last = await entryOf(n.company.id);
    expect(last.status).toBe("pending");
    const parked = await db.select().from(companyContacts).where(and(eq(companyContacts.companyId, n.company.id), eq(companyContacts.statusNote, "Não atende permanentemente")));
    expect(last.quarantined || parked.length > 0).toBe(true);
  });

  it("Número errado sem outro número: «Sem contacto válido»", async () => {
    // Empresa própria deste teste, com um só número. Liberta reservas e põe as outras para amanhã, só para isolar o caso.
    const solo = await company(90, 1);
    await db.insert(campaignEntries).values({ campaignId, companyId: solo });
    // 21/12/2026: a mesma empresa à espera noutra campanha também sai (antes voltava ao Ligar «Sem telefone» e parava).
    const kOther = await createCampaign(db, toPublic(admin), { name: `PDX ${tag}`, mode: "new", script: "", filters: { districts: [`nada ${tag}`] }, memberIds: [bia.id] });
    campIds.push(kOther.id);
    await db.insert(campaignEntries).values({ campaignId: kOther.id, companyId: solo });
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null }).where(eq(campaignEntries.campaignId, campaignId));
    await db.update(campaignEntries).set({ nextAt: new Date(Date.now() + 86400_000) }).where(and(eq(campaignEntries.campaignId, campaignId), sql`company_id <> ${solo}::uuid`, eq(campaignEntries.status, "pending")));
    let n;
    try { ({ n } = await call(bia, { outcomeId: "wrong_number" })); }
    finally { await db.update(campaignEntries).set({ nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending"))); }
    expect(n.company.id).toBe(solo);
    expect((await entryOf(solo)).status).toBe("exhausted");
    expect((await db.select().from(companyContacts).where(eq(companyContacts.companyId, solo)))[0]!.status).toBe("incorrect");
    expect((await db.select().from(campaignEntries).where(and(eq(campaignEntries.campaignId, kOther.id), eq(campaignEntries.companyId, solo))))[0]!.status).toBe("exhausted");
    // E uma entrada que ainda esteja pendente numa empresa sem número válido nunca é servida.
    await db.update(campaignEntries).set({ status: "pending", lockedBy: null, lockedUntil: null, nextAt: null }).where(eq(campaignEntries.companyId, solo));
    await db.update(campaignEntries).set({ nextAt: new Date(Date.now() + 86400_000) }).where(and(inArray(campaignEntries.campaignId, [campaignId, kOther.id]), sql`company_id <> ${solo}::uuid`, eq(campaignEntries.status, "pending")));
    try {
      expect(await nextEntry(db, toPublic(bia), kOther.id)).toBeNull();
      expect(await nextEntry(db, toPublic(bia), campaignId)).toBeNull();
    } finally {
      await db.update(campaignEntries).set({ status: "exhausted" }).where(eq(campaignEntries.companyId, solo));
      await db.update(campaignEntries).set({ nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    }
  });

  it("Recusa com motivo: sai da campanha e só volta depois do prazo", async () => {
    const { n } = await call(ana, { outcomeId: "not_interested", reasonId: "satisfied" });
    expect((await entryOf(n.company.id)).status).toBe("done");
    const co = (await db.query.companies.findFirst({ where: eq(companies.id, n.company.id) }))!;
    const days = (new Date(co.campaignEligibleFrom!).getTime() - Date.now()) / 86400_000;
    expect(Math.round(days)).toBeGreaterThanOrEqual(89);
    await expect(call(ana, { outcomeId: "not_interested" })).rejects.toThrow(/motivo/);
  });

  it("Callback (volta à fila da mesma pessoa), Interessado e Venda (conquista da carteira)", async () => {
    const at = new Date(Date.now() + 3 * 86400_000).toISOString();
    // Callback no máximo a 1 mês (17 nov): mais do que isso é recusa.
    await expect(call(bia, { outcomeId: "call_later", at: new Date(Date.now() + 40 * 86400_000).toISOString(), forMe: true })).rejects.toThrow(/Recusa/);
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null }).where(eq(campaignEntries.campaignId, campaignId));
    const { n: n1 } = await call(bia, { outcomeId: "call_later", at, forMe: true, comment: "Ligar à tarde" });
    const e1 = await entryOf(n1.company.id);
    expect(e1.assignedTo).toBe(bia.id);
    // Callbacks (17 nov): não vão para a Agenda; voltam à fila da mesma pessoa à hora marcada, à frente de tudo.
    expect(await db.select().from(tasks).where(eq(tasks.companyId, n1.company.id))).toHaveLength(0);
    await db.update(campaignEntries).set({ nextAt: new Date(Date.now() - 60_000) }).where(eq(campaignEntries.id, e1.id));
    const back = await nextEntry(db, toPublic(bia), campaignId);
    expect(back!.entry.id).toBe(e1.id);
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: new Date(Date.now() + 86400_000) }).where(eq(campaignEntries.id, e1.id));

    const { n: n2 } = await call(ana, { outcomeId: "interested", at, followUp: "sms", services: "4P" });
    expect((await db.select().from(opportunities).where(eq(opportunities.companyId, n2.company.id)))[0]).toMatchObject({ stage: "interest", ownerId: ana.id });

    await (await nextEntry(db, toPublic(ana), campaignId)); // garante a fila
    await expect(call(ana, { outcomeId: "sale" })).rejects.toThrow(/OP/);
    await (await nextEntry(db, toPublic(ana), campaignId));
    // Venda (17 nov): no resultado só a OP; os tipos e o valor pedem-se ao «Guardar e fechar».
    const { n: n3, r } = await call(ana, { outcomeId: "sale", opCode: "7590457" });
    expect(r.summary).toContain("Empresa conquistada para a sua carteira");
    // Venda: a OP fica na oportunidade e começa o tempo «Em cliente».
    expect((await db.select().from(opportunities).where(eq(opportunities.companyId, n3.company.id)))[0]).toMatchObject({ stage: "won", nosOp: "7590457" });
    expect((await daySummary(db, ana.id)).client).toMatchObject({ kind: "sale", opCode: "7590457" });
    await expect(endClient(db, toPublic(ana))).rejects.toThrow(/dados da proposta/);
    await expect(endClient(db, toPublic(ana), { saleTypes: { XSell: 10, Upsell: 5 } })).rejects.toThrow(/XSell e Upsell/);
    await expect(endClient(db, toPublic(ana), { saleTypes: { NN: 129 } })).rejects.toThrow(/mensalidade/);
    await endClient(db, toPublic(ana), { saleTypes: { NN: 129 }, l2b: { monthly: 149.9, contractMonths: 36 } });
    expect((await db.select().from(opportunities).where(eq(opportunities.companyId, n3.company.id)))[0]).toMatchObject({ proposedValue: "129.00", saleTypes: { NN: 129 } });
    expect((await db.query.companies.findFirst({ where: eq(companies.id, n3.company.id) }))!.ownerId).toBe(ana.id);
    expect((await db.select().from(walletChanges).where(eq(walletChanges.companyId, n3.company.id)))[0]!.kind).toBe("conquest");
  });

  it("Não contactar: bloqueia e tira de todas as campanhas", async () => {
    const { n } = await call(bia, { outcomeId: "do_not_contact", comment: "Pediu por telefone" });
    expect((await db.query.companies.findFirst({ where: eq(companies.id, n.company.id) }))!.doNotContact).toBe(true);
    expect((await entryOf(n.company.id)).status).toBe("removed");
    // 21/12: uma hora depois não volta ao Ligar de ninguém, e nem à mão se consegue ligar (só se regista a recebida).
    await db.update(campaignEntries).set({ status: "pending", lockedBy: null, lockedUntil: null, nextAt: null }).where(eq(campaignEntries.companyId, n.company.id));
    for (const u of [ana, bia, admin]) expect((await nextEntry(db, toPublic(u), campaignId))?.company.id).not.toBe(n.company.id);
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    const e = await entryOf(n.company.id);
    await expect(startCall(db, toPublic(ana), { companyId: n.company.id, contactId: n.phone?.id, entryId: e.id, source: "new" })).rejects.toThrow(/Não contactar/);
    expect((await entryOf(n.company.id)).status).toBe("removed");
    await expect(startCall(db, toPublic(ana), { companyId: n.company.id, contactId: n.phone?.id, source: "agenda" })).rejects.toThrow(/Não contactar/);
  });
  it("o Administrador trabalha qualquer campanha (matriz de permissões); um comercial de fora não", async () => {
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    const [outsider] = await db.insert(users).values({ name: `fora ${tag}`, email: `fora-d${tag}@basecom.pt`, role: "sales", passwordHash: "x", mustChangePassword: false }).returning();
    await expect(nextEntry(db, toPublic(outsider!), campaignId)).rejects.toThrow(/Não está atribuído/);
    const n = await nextEntry(db, toPublic(admin), campaignId);
    expect(n).not.toBeNull();
    await db.delete(users).where(eq(users.id, outsider!.id));
  });

  it("Recusa por outra operadora: operadora e fim de fidelização obrigatórios; contacto 4 meses antes, com nota automática", async () => {
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    await expect(call(ana, { outcomeId: "not_interested", reasonId: "loyal_other", date: "2027-09-30" })).rejects.toThrow(/operadora/);
    const { n } = await call(ana, { outcomeId: "not_interested", reasonId: "loyal_other", date: "2027-09-30", competitor: { operator: "MEO" } });
    const co = (await db.query.companies.findFirst({ where: eq(companies.id, n.company.id) }))!;
    expect(co).toMatchObject({ loyaltyEnd: "2027-09-30", operator: "MEO", campaignEligibleFrom: "2027-05-30" });
    // 10 dez: já não cria tarefa «Ligar» na Agenda — volta pela fila «Recontactos» no dia certo.
    expect(await db.select().from(tasks).where(eq(tasks.companyId, n.company.id))).toEqual([]);
    expect(co.recontactAt).toBe("2027-05-30"); // entra na fila nesse dia (domingo: fica para o 1.º dia de trabalho)
    expect(co.recontactReason).toMatch(/^MEO · fim de fidelização 30\/09\/2027 · recusou a /);
    const notes = await db.select().from(companyNotes).where(eq(companyNotes.companyId, n.company.id));
    // 10 dez: uma só linha no histórico.
    expect(notes.map((x) => x.text)).toEqual(["Sem interesse · Fidelizado a outra operadora · MEO até 30/09/2027 · novo contacto 4 meses antes"]);
  });

  it("14/12/2026: recusa com fim de fidelização já perto — só volta ao Ligar passados 45 dias (configurável)", async () => {
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    const soon = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10); // faltam 20 dias para acabar
    const { n } = await call(ana, { outcomeId: "not_interested", reasonId: "loyal_other", date: soon, competitor: { operator: "MEO" } });
    const co = (await db.query.companies.findFirst({ where: eq(companies.id, n.company.id) }))!;
    const min = lisbonDay(new Date(Date.now() + 45 * 86_400_000));
    expect(co.recontactAt! >= min).toBe(true);
    expect(co.campaignEligibleFrom! >= min).toBe(true);
    expect(co.recontactAt! <= lisbonDay(new Date(Date.now() + 47 * 86_400_000))).toBe(true);
  });

  it("Recusa com NS/NR (cliente não refere a data nem a operadora): contacto daqui a 6 meses, sem apagar o que a ficha já tinha", async () => {
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    const { n } = await call(ana, { outcomeId: "not_interested", reasonId: "loyal_other", date: "NS/NR", competitor: { operator: "NS/NR" } });
    const co = (await db.query.companies.findFirst({ where: eq(companies.id, n.company.id) }))!;
    const six = new Date(); six.setUTCMonth(six.getUTCMonth() + 6);
    expect(co.campaignEligibleFrom).toBe(six.toISOString().slice(0, 10));
    expect(co.loyaltyEnd).toBeNull();
    expect(co.operator).not.toBe("NS/NR");
    const notes = await db.select().from(companyNotes).where(eq(companyNotes.companyId, n.company.id));
    // A empresa pode já ter chamadas «Não atendeu» de testes anteriores (depende da ordem da fila): conta só a desta recusa.
    expect(notes.filter((x) => x.kind === "call" && x.text.startsWith("Sem interesse")).map((x) => x.text)).toEqual(["Sem interesse · Fidelizado a outra operadora · Operadora NS/NR · fim NS/NR · novo contacto daqui a 6 meses"]);
    // Devolve a empresa à fila para os testes seguintes.
    await db.update(companies).set({ campaignEligibleFrom: null }).where(eq(companies.id, n.company.id));
    await db.update(campaignEntries).set({ status: "pending", nextAt: null, lockedBy: null, lockedUntil: null }).where(eq(campaignEntries.companyId, n.company.id));
  });


  it("Cliente NOS sem carteira: o resultado obriga a identificar NC ou FC", async () => {
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    const n = (await nextEntry(db, toPublic(bia), campaignId))!;
    await db.update(companies).set({ accountType: "client", walletKindConfirmed: false, ownerId: null }).where(eq(companies.id, n.company.id));
    expect((await nextEntry(db, toPublic(bia), campaignId))!.company.needsKind).toBe(true);
    const c = await startCall(db, toPublic(bia), { companyId: n.company.id, contactId: n.phone?.id, entryId: n.entry.id, source: "new" });
    await expect(saveResult(db, toPublic(bia), c.id, { outcomeId: "call_later", at: new Date(Date.now() + 86400_000).toISOString() })).rejects.toThrow(/NC ou FC/);
    await saveResult(db, toPublic(bia), c.id, { outcomeId: "call_later", at: new Date(Date.now() + 86400_000).toISOString(), walletKind: "FC" });
    expect((await db.query.companies.findFirst({ where: eq(companies.id, n.company.id) }))).toMatchObject({ walletKind: "FC", walletKindConfirmed: true });
  });

  it("Campanha de cada comercial: decide o Administrador (e passa a ser membro)", async () => {
    expect(await myDialerCampaign(db, toPublic(ana))).toBe(campaignId); // única campanha
    const [cat] = await db.insert(users).values({ name: `cat ${tag}`, email: `cat-d${tag}@basecom.pt`, role: "sales", passwordHash: "x", mustChangePassword: false }).returning();
    expect(await myDialerCampaign(db, toPublic(cat!))).toBeNull();
    await setDialerCampaign(db, toPublic(admin), cat!.id, campaignId);
    expect(await myDialerCampaign(db, toPublic(cat!))).toBe(campaignId);
    await db.delete(campaignMembers).where(eq(campaignMembers.userId, cat!.id));
    await db.execute(sql`delete from audit_log where entity_id = ${cat!.id}`);
    await db.delete(users).where(eq(users.id, cat!.id));
  });

  it("Mudar de decisor: fica nos Contactos como decisor principal e passa a vir primeiro no script", async () => {
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    const { n } = await call(ana, { outcomeId: "call_later", at: new Date(Date.now() + 86400_000).toISOString(), newDecisor: { salutation: "Sr.", name: "Rui Sá" } });
    const person = (await db.select().from(companyContacts).where(and(eq(companyContacts.companyId, n.company.id), eq(companyContacts.kind, "person"))))[0]!;
    expect(person).toMatchObject({ personName: "Rui Sá", salutation: "Sr.", isPrimary: true });
    await db.update(campaignEntries).set({ nextAt: null, assignedTo: null, lockedBy: null, lockedUntil: null }).where(eq(campaignEntries.companyId, n.company.id));
    const again = (await nextEntry(db, toPublic(ana), campaignId))!;
    if (again.company.id === n.company.id) expect(again.people[0]).toEqual({ salutation: "Sr.", name: "Rui Sá" });
  });

  it("Preview: exige «Consultei a NOS» para ligar e permite saltar com motivo", async () => {
    await db.update(campaigns).set({ dialMode: "preview" }).where(eq(campaigns.id, campaignId));
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    const n = (await nextEntry(db, toPublic(bia), campaignId))!;
    await expect(startCall(db, toPublic(bia), { companyId: n.company.id, contactId: n.phone?.id, entryId: n.entry.id, source: "current" })).rejects.toThrow(/Consultei a NOS/);
    const c = await startCall(db, toPublic(bia), { companyId: n.company.id, contactId: n.phone?.id, entryId: n.entry.id, source: "current", consultedNos: true });
    await endCall(db, toPublic(bia), c.id);
    await saveResult(db, toPublic(bia), c.id, { outcomeId: "no_answer", walletKind: "NC" });
    expect(((await db.query.calls.findFirst({ where: eq(calls.id, c.id) }))!.details as Record<string, unknown>).consultedNos).toBe(true);
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    const m = (await nextEntry(db, toPublic(bia), campaignId))!;
    await expect(skipEntry(db, toPublic(bia), m.entry.id, "")).rejects.toThrow(/motivo/);
    await skipEntry(db, toPublic(bia), m.entry.id, "Cliente em processo de reclamação");
    expect((await entryOf(m.company.id)).nextAt!.getTime()).toBeGreaterThan(Date.now());
    await db.update(campaigns).set({ dialMode: "power" }).where(eq(campaigns.id, campaignId));
  });

  it("Resultado registado depois dos 100 s: aviso ao Chefe de Equipa / Administrador (abaixo disso, sem aviso)", async () => {
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(and(eq(campaignEntries.campaignId, campaignId), eq(campaignEntries.status, "pending")));
    const n = (await nextEntry(db, toPublic(ana), campaignId))!;
    const c = await startCall(db, toPublic(ana), { companyId: n.company.id, contactId: n.phone?.id, entryId: n.entry.id, source: "new" });
    await db.update(calls).set({ endedAt: new Date(Date.now() - 140_000) }).where(eq(calls.id, c.id));
    await saveResult(db, toPublic(ana), c.id, { outcomeId: "no_answer", walletKind: "NC" });
    const got = await db.select().from(notifications).where(and(eq(notifications.userId, admin.id), eq(notifications.kind, "result_late")));
    expect(got.length).toBe(1);
    expect(got[0]!.text).toContain(`ana ${tag}`);
  });

  it("22/12/2026: Follow-up chamada vai para a Agenda e para o Ligar; uma conversa nova pergunta; fechar um lado fecha o outro", async () => {
    const fu = await company(91, 1);
    const ana_ = toPublic(ana);
    const fuTasks = () => db.select().from(tasks).where(and(eq(tasks.companyId, fu), eq(tasks.origin, "followup_call")));
    const fuEntries = () => db.select().from(campaignEntries).where(and(eq(campaignEntries.companyId, fu), eq(campaignEntries.lastOutcome, "followup_call"), eq(campaignEntries.status, "pending")));
    const talk = async (extra: { entryId?: string | null; taskId?: string } = {}) => {
      const c = extra.taskId ? { id: (await callFromTask(db, ana_, extra.taskId)).callId } : await startCall(db, ana_, { companyId: fu, source: "current", entryId: extra.entryId ?? null });
      await endCall(db, ana_, c.id);
      return saveResult(db, ana_, c.id, { outcomeId: "decisor_absent" });
    };
    const at = new Date(Date.now() + 2 * 86400_000);
    await queueFollowUp(db, fu, ana.id, at);
    let t = (await fuTasks()).filter((x) => x.status === "open");
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ type: "Follow-up chamada", assignedTo: ana.id });
    expect(await fuEntries()).toHaveLength(1);
    // Conversa nova antes da hora: o follow-up fica nos dois lados e o resultado pergunta por ele.
    const r = await talk();
    expect(r.openTasks.map((x) => x.id)).toContain(t[0]!.id);
    expect(await fuEntries()).toHaveLength(1);
    // Cancelado na pergunta (Agenda): sai também do Ligar.
    await closeTask(db, ana_, t[0]!.id, "cancelled", "Cliente já respondeu");
    expect(await fuEntries()).toHaveLength(0);
    // Novo follow-up: reagendar na Agenda muda a hora no Ligar; ligar pela tarefa fecha a tarefa sem perguntar.
    await queueFollowUp(db, fu, ana.id, at);
    t = (await fuTasks()).filter((x) => x.status === "open");
    const later = new Date(Date.now() + 3 * 86400_000);
    await rescheduleTask(db, ana_, t[0]!.id, later.toISOString(), "Cliente pediu mais tarde");
    expect((await fuEntries())[0]!.nextAt!.getTime()).toBe(later.getTime());
    const r2 = await talk({ taskId: t[0]!.id });
    expect(r2.openTasks.map((x) => x.id)).not.toContain(t[0]!.id);
    expect((await fuTasks()).filter((x) => x.status === "open")).toHaveLength(0);
    // Pelo Ligar à hora marcada: a tarefa da Agenda fecha-se sozinha.
    await queueFollowUp(db, fu, ana.id, new Date(Date.now() + 60_000));
    const e = (await fuEntries())[0]!;
    await talk({ entryId: e.id });
    expect((await fuTasks()).filter((x) => x.status === "open")).toHaveLength(0);
    await db.update(campaignEntries).set({ status: "removed" }).where(and(eq(campaignEntries.companyId, fu), eq(campaignEntries.status, "pending")));
  });

  it("Empresa partilhada por duas campanhas: nunca vai a duas pessoas ao mesmo tempo; atendida, sai da outra campanha", async () => {
    await db.update(campaignEntries).set({ lockedBy: null, lockedUntil: null, nextAt: null }).where(eq(campaignEntries.campaignId, campaignId));
    const shared = await company(77, 1);
    const k2 = await createCampaign(db, toPublic(admin), { name: `PD2 ${tag}`, mode: "new", script: "", filters: { districts: [district] }, memberIds: [bia.id] });
    campIds.push(k2.id);
    await db.insert(campaignEntries).values({ campaignId, companyId: shared }).onConflictDoNothing();
    // Só a empresa partilhada fica pronta nas duas campanhas.
    await db.update(campaignEntries).set({ nextAt: new Date(Date.now() + 86400_000) }).where(and(inArray(campaignEntries.campaignId, [campaignId, k2.id]), sql`company_id <> ${shared}::uuid`));
    try {
      const a = (await nextEntry(db, toPublic(ana), campaignId))!;
      expect(a.company.id).toBe(shared);
      expect(await nextEntry(db, toPublic(bia), k2.id)).toBeNull(); // a Ana já a tem no ecrã
      const c = await startCall(db, toPublic(ana), { companyId: shared, contactId: a.phone?.id, entryId: a.entry.id, source: "new" });
      await endCall(db, toPublic(ana), c.id);
      await saveResult(db, toPublic(ana), c.id, { outcomeId: "call_later", at: new Date(Date.now() + 86400_000).toISOString() });
      const other = (await db.select().from(campaignEntries).where(and(eq(campaignEntries.campaignId, k2.id), eq(campaignEntries.companyId, shared))))[0]!;
      expect(other.status).toBe("removed");
    } finally {
      await db.update(campaignEntries).set({ nextAt: null }).where(inArray(campaignEntries.campaignId, [campaignId, k2.id]));
    }
  });
  it("Empresa na carteira de um colega não aparece no Ligar; na carteira própria aparece", async () => {
    const mine = await company(66, 1); const theirs = await company(67, 1);
    const k = await createCampaign(db, toPublic(admin), { name: `Carteiras ${tag}`, mode: "new", filters: { districts: [district] }, memberIds: [ana.id] });
    campIds.push(k.id);
    await db.update(campaignEntries).set({ status: "removed" }).where(and(eq(campaignEntries.campaignId, k.id), sql`${campaignEntries.companyId} not in (${mine}::uuid, ${theirs}::uuid)`));
    await db.update(companies).set({ ownerId: ana.id }).where(eq(companies.id, mine));
    await db.update(companies).set({ ownerId: bia.id }).where(eq(companies.id, theirs));
    const n = await nextEntry(db, toPublic(ana), k.id);
    expect(n!.company.id).toBe(mine);
    await skipEntry(db, toPublic(ana), n!.entry.id, "teste carteiras");
    expect(await nextEntry(db, toPublic(ana), k.id)).toBeNull();
    await db.update(campaignEntries).set({ status: "removed" }).where(eq(campaignEntries.campaignId, k.id));
  });

  it("Reunião por zona: com dois Gestores Comerciais vai para o da zona da empresa; sem zona, pede a escolha", async () => {
    const mk = (n: string, zones: string[]) => db.insert(users).values({ name: `${n} ${tag}`, email: `${n}-z${tag}@basecom.pt`, role: "sales", fieldSales: true, zones, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    const norte = await mk("Norte", [district.toUpperCase()]); const sul = await mk("Sul", ["Faro"]);
    try {
      const coId = await company(68);
      const m = { mode: "meeting" as const, at: new Date(Date.now() + 86400_000).toISOString(), address: "Rua Inventada 2", decisor: "Sr. Teste", phone: "910000001", kind: "NN" as const };
      expect((await scheduleFieldMeeting(db, toPublic(ana), coId, m)).summary).toContain(norte.name);
      expect((await scheduleFieldMeeting(db, toPublic(ana), coId, { ...m, userId: sul.id })).summary).toContain(sul.name);
      await db.update(users).set({ zones: [] }).where(eq(users.id, norte.id));
      await expect(scheduleFieldMeeting(db, toPublic(ana), coId, m)).rejects.toThrow(/escolha/);

      // 10/12/2026 — painel de marcações: estado (o 1.º da lista por omissão), cada um vê as suas, editar mexe na Agenda.
      const from = new Date(Date.now() - 3600_000).toISOString(), to = new Date(Date.now() + 3 * 86400_000).toISOString();
      const mine = (await listMeetings(db, toPublic(ana), from, to)) as { id: string; status: string; assignedTo: string; companyId: string }[];
      const two = mine.filter((x) => x.companyId === coId);
      expect(two.length).toBe(2);
      expect(two[0]!.status).toBe("Pré-Agendado");
      expect(((await listMeetings(db, toPublic(bia), from, to)) as { companyId: string }[]).some((x) => x.companyId === coId)).toBe(false);
      await expect(updateMeeting(db, toPublic(bia), two[0]!.id, { ...m, status: "Agendado", userId: sul.id })).rejects.toThrow(/não encontrada/);
      await expect(updateMeeting(db, toPublic(ana), two[0]!.id, { ...m, status: "Inventado", userId: sul.id })).rejects.toThrow(/estado/);
      await updateMeeting(db, toPublic(ana), two[0]!.id, { ...m, status: "Cancelada", userId: sul.id, postalCode: "4000-000", municipality: "Porto" });
      const [row] = await db.select().from(meetings).where(eq(meetings.id, two[0]!.id));
      expect(row).toMatchObject({ status: "Cancelada", assignedTo: sul.id, municipality: "Porto" });
      const [t] = await db.select().from(tasks).where(eq(tasks.id, row!.taskId!));
      expect(t).toMatchObject({ status: "cancelled", assignedTo: sul.id });
      expect(t!.description).toContain("Rua Inventada 2, 4000-000 Porto");
      const look = await lookupNif(db, (await db.query.companies.findFirst({ where: eq(companies.id, coId) }))!.nif);
      expect(look).toMatchObject({ found: true, company: { id: coId, kind: "NN" } });

      // 14/12/2026 — NIF que não está no CRM: a marcação cria a empresa (sem carteira) e marca.
      const base = `5${String(Date.now()).slice(-7)}`;
      const sum = [...base].reduce((a, d, i) => a + Number(d) * (9 - i), 0);
      const nif = base + String(sum % 11 < 2 ? 0 : 11 - (sum % 11));
      const none = await lookupNif(db, nif);
      expect(none).toMatchObject({ found: false, nifValid: true });
      await expect(createMeetingByNif(db, toPublic(ana), nif, { ...m, userId: sul.id })).rejects.toThrow(/nome da empresa/);
      await expect(createMeetingByNif(db, toPublic(ana), nif, { ...m, userId: sul.id, companyName: "Nova Inventada Lda", at: new Date(Date.now() - 60_000).toISOString() })).rejects.toThrow(/futuro/);
      expect(await db.query.companies.findFirst({ where: eq(companies.nif, nif) })).toBeUndefined();
      const made = await createMeetingByNif(db, toPublic(ana), nif, { ...m, userId: sul.id, companyName: "Nova Inventada Lda", postalCode: "8000-001", municipality: "Faro" });
      coIds.push(made.companyId);
      expect(made.created).toBe(true);
      expect(made.summary).toContain(sul.name);
      const nova = (await db.query.companies.findFirst({ where: eq(companies.id, made.companyId) }))!;
      expect(nova).toMatchObject({ nif, name: "Nova Inventada Lda", accountType: "prospect", ownerId: null, address: "Rua Inventada 2", postalCode: "8000-001", municipality: "Faro" });
      const ph = await db.select().from(companyContacts).where(eq(companyContacts.companyId, made.companyId));
      expect(ph.map((x) => [x.kind, x.value, x.personName])).toEqual([["phone", "910000001", "Teste"]]);
      // Segunda marcação com o mesmo NIF: usa a empresa que já existe.
      expect((await createMeetingByNif(db, toPublic(ana), nif, { ...m, userId: sul.id })).created).toBe(false);

      // 14/12/2026 — seguimento da reunião: Reagendar (feedback), Proposta (OP + valores), Perdida (motivo).
      const mid = two[1]!.id;
      const later = new Date(Date.now() + 5 * 86400_000).toISOString();
      await expect(meetingReschedule(db, toPublic(bia), mid, { at: later, note: "Cliente pediu outro dia" })).rejects.toThrow(/não encontrada/);
      await expect(meetingReschedule(db, toPublic(ana), mid, { at: new Date(Date.now() - 86400_000).toISOString(), note: "Cliente pediu outro dia" })).rejects.toThrow(/futura/);
      await expect(meetingReschedule(db, toPublic(ana), mid, { at: later, note: "ok" })).rejects.toThrow(/feedback/);
      await meetingReschedule(db, toPublic(ana), mid, { at: later, note: "Cliente pediu outro dia" });
      const [rs] = await db.select().from(meetings).where(eq(meetings.id, mid));
      expect(rs!.status).toBe("Reagendada");
      expect(rs!.at.toISOString()).toBe(later);
      expect((await db.select().from(tasks).where(eq(tasks.id, rs!.taskId!)))[0]!.dueAt.toISOString()).toBe(later);
      expect((await meetingOpportunity(db, toPublic(ana), mid) as { id: string }).id).toBe("");
      await expect(meetingProposal(db, toPublic(ana), mid, { nosOp: "12", saleTypes: { NN: 50 } })).rejects.toThrow(/7 algarismos/);
      await meetingProposal(db, toPublic(ana), mid, { nosOp: "1234567", saleTypes: { NN: 50 }, note: "Enviada por email" });
      const [op] = await db.select().from(opportunities).where(eq(opportunities.companyId, coId));
      expect(op).toMatchObject({ stage: "proposal", nosOp: "1234567", proposedValue: "50.00" });
      const [pm] = await db.select().from(meetings).where(eq(meetings.id, mid));
      expect(pm).toMatchObject({ outcome: "proposal", outcomeNote: "OP 1234567 · Enviada por email" });
      expect((await db.select().from(tasks).where(eq(tasks.id, pm!.taskId!)))[0]!.status).toBe("done");
      expect((await meetingOpportunity(db, toPublic(ana), mid) as { id: string }).id).toBe(op!.id);
      await meetingLose(db, toPublic(ana), mid, { reasonId: "price", comment: "Achou caro" });
      expect((await db.select().from(opportunities).where(eq(opportunities.id, op!.id)))[0]!.stage).toBe("lost");
      expect((await db.select().from(meetings).where(eq(meetings.id, mid)))[0]).toMatchObject({ outcome: "lost", outcomeNote: "Achou caro" });
    } finally {
      await db.execute(sql`delete from meetings where assigned_to in (${norte.id}::uuid, ${sul.id}::uuid)`);
      await db.execute(sql`delete from tasks where assigned_to in (${norte.id}::uuid, ${sul.id}::uuid)`);
      await db.execute(sql`delete from opportunities where owner_id in (${norte.id}::uuid, ${sul.id}::uuid)`);
      await db.delete(users).where(inArray(users.id, [norte.id, sul.id]));
    }
  });

  it("Agendar reunião (Gestor Comercial): campos obrigatórios; só a reunião na Agenda dele, sem mexer na oportunidade nem na carteira", async () => {
    const [rua] = await db.insert(users).values({ name: `0 Rua ${tag}`, email: `rua-d${tag}@basecom.pt`, role: "sales", fieldSales: true, passwordHash: "x", mustChangePassword: false }).returning();
    try {
      const coId = await company(55);
      const start = async () => { const c = await startCall(db, toPublic(ana), { companyId: coId, source: "new" }); await endCall(db, toPublic(ana), c.id); return c.id; };
      const at = new Date(Date.now() + 3 * 86400_000).toISOString();
      const ok = { mode: "meeting" as const, at, address: "Rua Inventada 1, Lisboa", decisor: "Sr. Exemplo", phone: "910000000", kind: "NC" as const, note: "Levar proposta" };
      const c1 = await start();
      await expect(saveResult(db, toPublic(ana), c1, { outcomeId: "field_meeting", meeting: { ...ok, address: " " } })).rejects.toThrow(/morada/i);
      await expect(saveResult(db, toPublic(ana), c1, { outcomeId: "field_meeting", meeting: { ...ok, decisor: "" } })).rejects.toThrow(/decisor/i);
      await expect(saveResult(db, toPublic(ana), c1, { outcomeId: "field_meeting", meeting: { ...ok, phone: "" } })).rejects.toThrow(/contacto/i);
      const r = await saveResult(db, toPublic(ana), c1, { outcomeId: "field_meeting", meeting: ok });
      expect(r.summary.join()).toContain(`Reunião na Agenda de 0 Rua ${tag}`);
      const [tk] = await db.select().from(tasks).where(eq(tasks.companyId, coId));
      expect(tk).toMatchObject({ type: "Reunião", assignedTo: rua!.id, status: "open" });
      expect(tk!.dueAt.toISOString()).toBe(at);
      expect(tk!.description).toContain("Tipologia: NC · Morada: Rua Inventada 1, Lisboa · Decisor: Sr. Exemplo · Contacto direto: 910000000 · Nota: Levar proposta");
      expect(await db.select().from(opportunities).where(eq(opportunities.companyId, coId))).toHaveLength(0);
      expect((await db.query.companies.findFirst({ where: eq(companies.id, coId) }))!.ownerId).toBeNull();
      // Pedido para ligar: tarefa «Ligar».
      await saveResult(db, toPublic(ana), await start(), { outcomeId: "field_meeting", meeting: { ...ok, mode: "call" } });
      expect((await db.select().from(tasks).where(eq(tasks.companyId, coId))).map((x) => x.type).sort()).toEqual(["Ligar", "Reunião"]);
      // Em qualquer fase (ficha, durante a chamada, oportunidade, Em cliente): sem resultado de chamada.
      const live = await startCall(db, toPublic(ana), { companyId: coId, source: "new" });
      expect((await scheduleFieldMeeting(db, toPublic(ana), coId, ok, live.id)).summary).toBe(`Reunião na Agenda de 0 Rua ${tag}`);
      expect((await db.query.calls.findFirst({ where: eq(calls.id, live.id) }))!.savedAt).toBeNull(); // a chamada continua por registar
      await expect(scheduleFieldMeeting(db, toPublic(ana), coId, { ...ok, at: new Date(Date.now() - 60_000).toISOString() })).rejects.toThrow(/futuro/);
    } finally {
      await db.execute(sql`delete from meetings where assigned_to = ${rua!.id}::uuid`);
      await db.execute(sql`delete from tasks where assigned_to = ${rua!.id}::uuid`);
      await db.delete(users).where(eq(users.id, rua!.id));
    }
  });

  it("14 dez: depois de um resultado, devolve os agendamentos abertos; a venda fechada fecha todas as tarefas", async () => {
    const coId = await company(57);
    const due = new Date(Date.now() + 5 * 86400_000);
    await db.insert(tasks).values([{ companyId: coId, type: "Ligar", assignedTo: ana.id, dueAt: due, origin: "manual" }, { companyId: coId, type: "Reunião", assignedTo: bia.id, dueAt: due, origin: "manual" }]);
    const c1 = await startCall(db, toPublic(ana), { companyId: coId, source: "new" }); await endCall(db, toPublic(ana), c1.id);
    const r1 = await saveResult(db, toPublic(ana), c1.id, { outcomeId: "decisor_absent" });
    expect(r1.openTasks.map((t) => t.type)).toEqual(["Ligar"]); // só as dela
    const c2 = await startCall(db, toPublic(ana), { companyId: coId, source: "new" }); await endCall(db, toPublic(ana), c2.id);
    await saveResult(db, toPublic(ana), c2.id, { outcomeId: "sale", opCode: "1234567" });
    expect((await db.select().from(tasks).where(and(eq(tasks.companyId, coId), eq(tasks.status, "open"))))).toHaveLength(0);
  });

  it("14 dez: Marcações pelo NIF não abrem a carteira de uma colega", async () => {
    const base = `5${String(Date.now()).slice(-7)}`;
    const sum = [...base].reduce((a, d, i) => a + Number(d) * (9 - i), 0) % 11;
    const nif = base + (sum < 2 ? 0 : 11 - sum);
    const [c] = await db.insert(companies).values({ nif, name: `Carteira Bia ${tag}`, nameKey: `carteira bia ${tag}`, accountType: "client", ownerId: bia.id }).returning();
    coIds.push(c!.id);
    const m = { mode: "meeting" as const, at: new Date(Date.now() + 2 * 86400_000).toISOString(), address: "Rua Inventada 2", decisor: "Sr. Exemplo", phone: "910000001", kind: "NC" as const };
    await expect(createMeetingByNif(db, toPublic(ana), nif, m)).rejects.toThrow(/carteira de outro comercial/);
    expect(await db.select().from(meetings).where(eq(meetings.companyId, c!.id))).toHaveLength(0);
  });

  it("14 dez: o Gestor Comercial tem a Recusa e, à parte, a «Data futura» (data e motivo dele, tarefa «Ligar» na Agenda dele)", async () => {
    const [rua] = await db.insert(users).values({ name: `0 Rua F ${tag}`, email: `rua-f${tag}@basecom.pt`, role: "sales", fieldSales: true, passwordHash: "x", mustChangePassword: false }).returning();
    const me = toPublic(rua!);
    try {
      const coId = await company(56);
      const c = await startCall(db, me, { companyId: coId, source: "new" }); await endCall(db, me, c.id);
      const at = new Date(Date.now() + 40 * 86400_000).toISOString();
      // Só o Gestor Comercial; data no futuro e motivo obrigatórios.
      await expect(saveResult(db, toPublic(ana), c.id, { outcomeId: "not_interested", futureDate: true, at, comment: "x" })).rejects.toThrow();
      await expect(saveResult(db, me, c.id, { outcomeId: "not_interested", futureDate: true, comment: "Ver em janeiro" })).rejects.toThrow(/data futura/i);
      await expect(saveResult(db, me, c.id, { outcomeId: "not_interested", futureDate: true, at })).rejects.toThrow(/motivo/i);
      // A Recusa continua com as regras de sempre (motivo do catálogo).
      await expect(saveResult(db, me, c.id, { outcomeId: "not_interested" })).rejects.toThrow(/motivo da recusa/i);
      const r = await saveResult(db, me, c.id, { outcomeId: "not_interested", futureDate: true, at, comment: "Ver em janeiro, depois das obras" });
      expect(r.summary.join()).toContain("Data futura");
      const [tk] = await db.select().from(tasks).where(eq(tasks.companyId, coId));
      expect(tk).toMatchObject({ type: "Ligar", assignedTo: rua!.id, status: "open", description: "Data futura · Ver em janeiro, depois das obras" });
      expect((await db.query.calls.findFirst({ where: eq(calls.id, c.id) }))!.effect).toBe("future_date");
      const co = (await db.query.companies.findFirst({ where: eq(companies.id, coId) }))!;
      expect(co.recontactAt).toBeNull();
      expect(co.campaignEligibleFrom).not.toBeNull();
      expect(await db.select().from(opportunities).where(eq(opportunities.companyId, coId))).toHaveLength(0);
    } finally {
      await db.execute(sql`delete from tasks where assigned_to = ${rua!.id}::uuid`);
      await db.execute(sql`delete from calls where user_id = ${rua!.id}::uuid`);
      await db.execute(sql`delete from company_notes where user_id = ${rua!.id}::uuid`);
      await db.execute(sql`delete from audit_log where user_id = ${rua!.id}::uuid`);
      await db.delete(users).where(eq(users.id, rua!.id));
    }
  });
});
