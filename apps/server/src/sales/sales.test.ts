import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { companies, companyNotes, notifications, opportunities, pendencies, saleLines, users } from "../db/schema.js";
import { toPublic } from "../auth/service.js";
import { createOpportunity, winOpportunity } from "../opportunities/service.js";
import { changeLineState, deleteSaleLine, registerFromWin, setSaleServices, listPendencies, saleForOpportunity, listSaleLines, openPendency, openPendencyCount, pendencyDeadlineAlerts, registerSale, resolvePendency } from "./service.js";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Vendas (Arranque B)", () => {
  const { db, pool } = createDb(url ?? "postgres://x@localhost/x");
  const tag = String(Date.now()).slice(-6);
  type U = typeof users.$inferSelect;
  let ana: U, bia: U, adm: U;
  const ids: string[] = [];
  let n = 0;
  async function wonOpp(owner: U) {
    const [c] = await db.insert(companies).values({ nif: `3${tag}${String(++n).padStart(2, "0")}`, name: `Venda ${tag} ${n}`, nameKey: `venda ${tag} ${n}`, accountType: "prospect" }).returning();
    ids.push(c!.id);
    const o = await createOpportunity(db, toPublic(owner), { companyId: c!.id });
    await winOpportunity(db, toPublic(owner), o.id, { soldTypes: { NN: 145 }, nosOp: `71${tag}`.slice(0, 7), l2b: { monthly: 145, contractMonths: 24 } });
    return { companyId: c!.id, oppId: o.id };
  }

  beforeAll(async () => {
    const mk = (nm: string, role: "sales" | "admin") => db.insert(users).values({ name: `${nm} ${tag}`, email: `${nm}-v${tag}@basecom.pt`, role, passwordHash: "x", mustChangePassword: false }).returning().then((r) => r[0]!);
    ana = await mk("ana", "sales"); bia = await mk("bia", "sales"); adm = await mk("adm", "admin");
  });
  afterAll(async () => {
    await db.delete(companies).where(inArray(companies.id, ids));
    await db.execute(sql`delete from audit_log where user_id in ${[ana.id, bia.id, adm.id]}`);
    await db.delete(users).where(inArray(users.id, [ana.id, bia.id, adm.id]));
    await pool.end();
  });

  it("regista a venda com linhas produto × quantidade; só quem pode ver; corrige enquanto tudo «Vendida»", async () => {
    const { oppId, companyId } = await wonOpp(ana);
    // 14/12: o Ganha já deixou a venda registada (uma linha por tipo, com o valor do Ganha).
    const auto = await saleForOpportunity(db, toPublic(ana), oppId);
    expect(auto!.lines.map((l) => [l.kind, l.productName, l.value, l.state])).toEqual([["NN", "Valor global", "145.00", "sold"]]);
    await expect(registerSale(db, toPublic(bia), oppId, [{ kind: "NN", productId: "4p", option: "1 Gbps", quantity: 1, monthly: 100, contractMonths: 24 }])).rejects.toThrow(/não encontrada/);
    await expect(registerSale(db, toPublic(ana), oppId, [{ kind: "NN", productId: "4p", quantity: 1, monthly: 100, contractMonths: 24 }])).rejects.toThrow(/velocidade/);
    await registerSale(db, toPublic(ana), oppId, [
      { kind: "NN", productId: "4p", option: "1 Gbps", quantity: 1, monthly: 100, contractMonths: 24 },
      { kind: "NN", productId: "movel", quantity: 3, monthly: 45, contractMonths: 24 },
    ]);
    const { lines, toRegister } = await listSaleLines(db, toPublic(ana));
    const mine = (lines as { companyId: string; productName: string; quantity: number; value: string; state: string }[]).filter((l) => l.companyId === companyId);
    expect(mine.map((l) => [l.productName, l.quantity, l.value, l.state]).sort()).toEqual([["4P Pro", 1, "100.00", "sold"], ["Móvel", 3, "45.00", "sold"]]);
    expect(toRegister.some((o) => (o as { id: string }).id === oppId)).toBe(false);
    expect((await listSaleLines(db, toPublic(bia))).lines.some((l) => (l as { companyId: string }).companyId === companyId)).toBe(false);
    // Correção: substitui as linhas.
    await registerSale(db, toPublic(ana), oppId, [{ kind: "NN", productId: "4p", option: "2,5 Gbps", quantity: 1, monthly: 120, contractMonths: 36 }]);
    const after = (await listSaleLines(db, toPublic(ana))).lines.filter((l) => (l as { companyId: string }).companyId === companyId);
    expect(after).toHaveLength(1);
    const notes = await db.select().from(companyNotes).where(eq(companyNotes.companyId, companyId));
    expect(notes.some((x) => x.text.startsWith("Venda registada · OP"))).toBe(true);
    expect(notes.some((x) => x.text.startsWith("Venda corrigida"))).toBe(true);
  });

  it("estados: comercial submete; pendência bloqueia Ativa; Administrador ativa e a linha conta no ciclo da ativação", async () => {
    const { oppId } = await wonOpp(ana);
    await registerSale(db, toPublic(ana), oppId, [{ kind: "FID", productId: "3p", option: "1 Gbps", quantity: 1, monthly: 100, contractMonths: 36, monthsLeft: 25 }]);
    const [line] = await db.execute(sql`select l.id, l.value from sale_lines l join sales s on s.id = l.sale_id where s.opportunity_id = ${oppId}::uuid`).then((r) => r.rows as { id: string; value: string }[]);
    expect(line!.value).toBe("73.33"); // FID incompleta (exemplo aprovado)
    await changeLineState(db, toPublic(ana), line!.id, "activating");
    await expect(changeLineState(db, toPublic(ana), line!.id, "active", { activatedOn: "2026-12-07" })).rejects.toThrow(/Administrador/);
    const p = await openPendency(db, toPublic(ana), line!.id, { typeId: "exteriors", extState: "C", extNetwork: "DST" });
    expect(p.dueOn).not.toBeNull();
    expect((await listPendencies(db, toPublic(ana), { status: "open" })).some((x) => (x as unknown as { id: string }).id === p.id)).toBe(true);
    await expect(changeLineState(db, toPublic(adm), line!.id, "active", { activatedOn: "2026-12-07" })).rejects.toThrow(/pendência/);
    await expect(resolvePendency(db, toPublic(ana), p.id, " ")).rejects.toThrow(/resolvida/);
    await resolvePendency(db, toPublic(ana), p.id, "Técnico instalou a 07/12");
    await changeLineState(db, toPublic(adm), line!.id, "active", { activatedOn: "2026-12-07" });
    expect(await db.query.saleLines.findFirst({ where: eq(saleLines.id, line!.id) })).toMatchObject({ state: "active", activatedOn: "2026-12-07", cycle: "C13/2026" });
    await expect(changeLineState(db, toPublic(adm), line!.id, "deactivated")).rejects.toThrow(/motivo/);
    await expect(changeLineState(db, toPublic(adm), line!.id, "deactivated", { reason: "Não existe" })).rejects.toThrow(/lista/);
    await changeLineState(db, toPublic(adm), line!.id, "deactivated", { reason: "Falta de pagamento" });
  });

  it("se nenhuma linha ativar, a conquista da carteira é anulada", async () => {
    const { oppId, companyId } = await wonOpp(bia);
    expect((await db.query.companies.findFirst({ where: eq(companies.id, companyId) }))!.ownerId).toBe(bia.id);
    await registerSale(db, toPublic(bia), oppId, [{ kind: "NN", productId: "1p", option: "1 Gbps", quantity: 1, monthly: 40, contractMonths: 24 }]);
    const [line] = (await listSaleLines(db, toPublic(bia))).lines.filter((l) => (l as { companyId: string }).companyId === companyId) as { id: string }[];
    await changeLineState(db, toPublic(bia), line!.id, "activating");
    await changeLineState(db, toPublic(adm), line!.id, "not_activated", { reason: "Portabilidade recusada" });
    expect((await db.query.companies.findFirst({ where: eq(companies.id, companyId) }))!.ownerId).toBeNull();
  });

  it("12 dez: o Administrador apaga linhas (qualquer estado, com motivo); venda vazia volta a «Registar venda» e a conquista é anulada", async () => {
    const { oppId, companyId } = await wonOpp(ana);
    await registerSale(db, toPublic(ana), oppId, [
      { kind: "NN", productId: "1p", option: "1 Gbps", quantity: 1, monthly: 40, contractMonths: 24 },
      { kind: "NN", productId: "movel", quantity: 1, monthly: 20, contractMonths: 24 },
    ]);
    const lines = (await listSaleLines(db, toPublic(adm))).lines.filter((l) => (l as { companyId: string }).companyId === companyId) as { id: string }[];
    expect(lines.length).toBe(2);
    await changeLineState(db, toPublic(ana), lines[0]!.id, "activating");
    await changeLineState(db, toPublic(adm), lines[0]!.id, "active", { activatedOn: new Date().toISOString().slice(0, 10) });
    await expect(deleteSaleLine(db, toPublic(ana), lines[1]!.id, "erro")).rejects.toThrow(/Só o Administrador/);
    await expect(deleteSaleLine(db, toPublic(adm), lines[1]!.id, "  ")).rejects.toThrow(/motivo/);
    expect(await deleteSaleLine(db, toPublic(adm), lines[0]!.id, "Registada em duplicado")).toMatchObject({ saleDeleted: false }); // até uma Ativa
    expect((await db.query.companies.findFirst({ where: eq(companies.id, companyId) }))!.ownerId).toBe(ana.id); // ainda há uma linha viva
    expect(await deleteSaleLine(db, toPublic(adm), lines[1]!.id, "Cliente errado")).toMatchObject({ saleDeleted: true });
    // 15/12/2026: venda toda apagada = «não existiu» — a oportunidade ganha é anulada e não volta a «Por registar».
    expect(await db.select().from(opportunities).where(eq(opportunities.id, oppId))).toEqual([]);
    expect((await listSaleLines(db, toPublic(adm))).toRegister.some((x) => (x as { id: string }).id === oppId)).toBe(false);
    expect((await db.query.companies.findFirst({ where: eq(companies.id, companyId) }))!.ownerId).toBeNull();
    const notes = await db.select().from(companyNotes).where(eq(companyNotes.companyId, companyId));
    expect(notes.some((x) => x.text.startsWith("Linha de venda apagada") && x.text.includes("Motivo: Registada em duplicado"))).toBe(true);
  });

  it("14 dez: sem nenhum serviço marcado, o Ganha não fecha", async () => {
    const [c] = await db.insert(companies).values({ nif: `3${tag}${String(++n).padStart(2, "0")}`, name: `Venda ${tag} ${n}`, nameKey: `venda ${tag} ${n}`, accountType: "prospect" }).returning();
    ids.push(c!.id);
    const o = await createOpportunity(db, toPublic(ana), { companyId: c!.id });
    await expect(winOpportunity(db, toPublic(ana), o.id, { soldTypes: { NN: 50 }, nosOp: `73${tag}`.slice(0, 7), l2b: { monthly: 50, contractMonths: 24 }, services: {} })).rejects.toThrow(/pelo menos um serviço/);
    expect(await saleForOpportunity(db, toPublic(ana), o.id)).toBeNull();
  });

  it("14 dez: o Ganha regista logo a venda com os serviços; na ativação os serviços substituem o RGU", async () => {
    const [c] = await db.insert(companies).values({ nif: `3${tag}${String(++n).padStart(2, "0")}`, name: `Venda ${tag} ${n}`, nameKey: `venda ${tag} ${n}`, accountType: "client", rgu: { VM: 2, IF: 1 } }).returning();
    ids.push(c!.id);
    const o = await createOpportunity(db, toPublic(ana), { companyId: c!.id });
    await winOpportunity(db, toPublic(ana), o.id, { soldTypes: { FID: 60, XSell: 12.5 }, nosOp: `72${tag}`.slice(0, 7), l2b: { monthly: 80, contractMonths: 36 }, services: { VM: 3, TV: 1, XX: 4, IF: 0 } });
    const sale = (await saleForOpportunity(db, toPublic(ana), o.id))!;
    expect(sale.services).toEqual({ VM: 3, TV: 1 });
    expect(sale.lines.map((l) => [l.kind, l.value, l.contractMonths]).sort()).toEqual([["FID", "60.00", 36], ["XSell", "12.50", 36]]);
    // Ainda Vendida: o RGU não mexe.
    expect((await db.query.companies.findFirst({ where: eq(companies.id, c!.id) }))!.rgu).toEqual({ VM: 2, IF: 1 });
    // Corrigir os serviços: só o comercial da venda ou o Administrador.
    await expect(setSaleServices(db, toPublic(bia), sale.id, { VM: 1 })).rejects.toThrow(/não encontrada/);
    await setSaleServices(db, toPublic(ana), sale.id, { VM: 4, TV: 1 });
    const fid = sale.lines.find((l) => l.kind === "FID")!, xs = sale.lines.find((l) => l.kind === "XSell")!;
    await changeLineState(db, toPublic(ana), fid.id, "activating");
    await changeLineState(db, toPublic(adm), fid.id, "active", { activatedOn: "2026-12-10" });
    expect((await db.query.companies.findFirst({ where: eq(companies.id, c!.id) }))!.rgu).toEqual({ VM: 4, TV: 1 });
    // A segunda linha a ativar já não volta a mexer no RGU (o Administrador pode tê-lo acertado entretanto).
    await db.update(companies).set({ rgu: { VM: 5 } }).where(eq(companies.id, c!.id));
    await changeLineState(db, toPublic(ana), xs.id, "activating");
    await changeLineState(db, toPublic(adm), xs.id, "active", { activatedOn: "2026-12-10" });
    expect((await db.query.companies.findFirst({ where: eq(companies.id, c!.id) }))!.rgu).toEqual({ VM: 5 });
    // Mudar os serviços depois de ativa: o RGU acompanha.
    await setSaleServices(db, toPublic(adm), sale.id, { VM: 6 });
    expect((await db.query.companies.findFirst({ where: eq(companies.id, c!.id) }))!.rgu).toEqual({ VM: 6 });
    // CB Total de uma linha com outra ainda Ativa: o RGU não volta atrás.
    await changeLineState(db, toPublic(adm), xs.id, "deactivated", { reason: "Falta de pagamento" });
    expect((await db.query.companies.findFirst({ where: eq(companies.id, c!.id) }))!.rgu).toEqual({ VM: 6 });
    // CB Total da última linha Ativa: o RGU volta ao que era antes da venda.
    await changeLineState(db, toPublic(adm), fid.id, "deactivated", { reason: "Falta de pagamento" });
    expect((await db.query.companies.findFirst({ where: eq(companies.id, c!.id) }))!.rgu).toEqual({ VM: 2, IF: 1 });
    // Serviços obrigatórios para quem fecha o negócio.
    await expect(setSaleServices(db, toPublic(ana), sale.id, {})).rejects.toThrow(/pelo menos um serviço/);
    // Sem linhas mexidas, voltar a registar não duplica (ativa: só os serviços mudam).
    await registerFromWin(db, ana.id, o.id, { VM: 7 });
    expect((await saleForOpportunity(db, toPublic(ana), o.id))!.lines).toHaveLength(2);
    const notes = (await db.select().from(companyNotes).where(eq(companyNotes.companyId, c!.id))).map((x) => x.text);
    expect(notes.some((t) => /^Venda registada · OP .*FID 60,00 €\/mês \+ XSell 12,50 €\/mês · Serviços: Voz Móvel × 3 · TV$/.test(t))).toBe(true);
    expect(notes.some((t) => t.startsWith("RGU atualizado pela venda"))).toBe(true);
    expect(notes.some((t) => t === `RGU reposto (CB Total da venda OP ${`72${tag}`.slice(0, 7)}): Voz Móvel × 2 · Internet Fixa`)).toBe(true);
  });

  it("avisos de prazo: véspera e dia ao comercial; fora de prazo ao Administrador; cada um uma só vez", async () => {
    const { oppId } = await wonOpp(ana);
    await registerSale(db, toPublic(ana), oppId, [{ kind: "NN", productId: "movel", quantity: 1, monthly: 20, contractMonths: 24 }]);
    const [line] = await db.execute(sql`select l.id from sale_lines l join sales s on s.id = l.sale_id where s.opportunity_id = ${oppId}::uuid`).then((r) => r.rows as { id: string }[]);
    const p = await openPendency(db, toPublic(ana), line!.id, { typeId: "docs" });
    const before = await openPendencyCount(db, toPublic(ana));
    expect(before).toBeGreaterThanOrEqual(1);
    const mine = async (u: U) => (await db.select().from(notifications).where(eq(notifications.userId, u.id))).filter((x) => x.dedupeKey?.endsWith(p.id)).map((x) => x.dedupeKey!.split(":")[0]).sort();
    // Prazo na segunda 14/12: na sexta 11/12 é a véspera (dia útil anterior).
    await db.update(pendencies).set({ dueOn: "2026-12-14" }).where(eq(pendencies.id, p.id));
    await pendencyDeadlineAlerts(db, new Date("2026-12-10T10:00:00Z"));
    expect(await mine(ana)).toEqual([]);
    await pendencyDeadlineAlerts(db, new Date("2026-12-11T10:00:00Z"));
    await pendencyDeadlineAlerts(db, new Date("2026-12-11T15:00:00Z"));
    expect(await mine(ana)).toEqual(["pend_soon"]);
    await pendencyDeadlineAlerts(db, new Date("2026-12-14T10:00:00Z"));
    expect(await mine(ana)).toEqual(["pend_soon", "pend_today"]);
    expect(await mine(adm)).toEqual([]);
    await pendencyDeadlineAlerts(db, new Date("2026-12-15T10:00:00Z"));
    expect(await mine(adm)).toEqual(["pend_late"]);
    expect(await mine(ana)).toEqual(["pend_late", "pend_soon", "pend_today"]);
    await resolvePendency(db, toPublic(ana), p.id, "Documento entregue");
    expect(await openPendencyCount(db, toPublic(ana))).toBe(before - 1);
  });
});
