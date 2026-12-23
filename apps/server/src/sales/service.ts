import { and, eq, inArray, sql } from "drizzle-orm";
import { addWorkingDays, cleanServices, cycleForDate, cycleIndexOf, servicesText, isIncompleteFid, LINE_STATE_LABEL, lineTransitionError, lineValue, lisbonDay, pendencyDueDate, saleLineError, type LineState, type SaleLineInput } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { auditLog, commissionSnapshots, companies, companyNotes, notifications, opportunities, pendencies, saleLineEvents, saleLines, sales, walletChanges } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { canSee, visibleUserIds } from "../teams/service.js";
import { notify } from "../notifications/service.js";

const eur = (n: number) => `${n.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const lineText = (l: { productName: string; option?: string | null; quantity: number }) => `${l.productName}${l.option ? ` ${l.option}` : ""}${l.quantity > 1 ? ` × ${l.quantity}` : ""}`;

/**
 * Registar a venda (07/12): logo a seguir ao «Ganha», o comercial indica as linhas «produto × quantidade».
 * Enquanto todas as linhas estiverem «Vendida», pode voltar a gravar (corrige o registo).
 */
export async function registerSale(db: Db, user: PublicUser, opportunityId: string, lines: SaleLineInput[]) {
  const o = await db.query.opportunities.findFirst({ where: eq(opportunities.id, opportunityId) });
  if (!o || !(o.ownerId === user.id || o.closedBy === user.id || (user.role !== "sales" && (await canSee(db, user, o.ownerId))))) throw new AuthError(404, "Oportunidade não encontrada.");
  if (o.stage !== "won") throw new AuthError(409, "A venda só se regista numa oportunidade ganha.");
  if (!lines.length) throw new AuthError(400, "Acrescente pelo menos uma linha.");
  const cfg = await getSetting(db, "sales");
  for (const l of lines) {
    const err = saleLineError(l, cfg.products);
    if (err) throw new AuthError(400, err);
  }
  const co = (await db.query.companies.findFirst({ where: eq(companies.id, o.companyId), columns: { walletKind: true } }))!;
  const old = await db.query.sales.findFirst({ where: eq(sales.opportunityId, o.id) });
  return db.transaction(async (tx) => {
    if (old) {
      const ls = await tx.select({ state: saleLines.state }).from(saleLines).where(eq(saleLines.saleId, old.id));
      if (ls.some((l) => l.state !== "sold")) throw new AuthError(409, "Esta venda já foi submetida: as linhas mudam-se uma a uma.");
      await tx.delete(sales).where(eq(sales.id, old.id));
    }
    const [s] = await tx.insert(sales).values({ opportunityId: o.id, companyId: o.companyId, ownerId: o.ownerId, walletKind: co.walletKind, nosOp: o.nosOp, createdBy: user.id }).returning();
    const rows = lines.map((l) => {
      const p = cfg.products.find((x) => x.id === l.productId)!;
      return {
        saleId: s!.id, kind: l.kind, productId: p.id, productName: p.name, option: p.options?.length ? l.option ?? null : null, quantity: l.quantity,
        monthly: String(l.monthly), previousMonthly: l.kind === "XSell" || l.kind === "Upsell" ? String(l.previousMonthly) : null,
        contractMonths: l.contractMonths, monthsLeft: l.kind === "FID" ? l.monthsLeft ?? null : null, value: String(lineValue(l, { fidDivisor: cfg.fidDivisor })),
      };
    });
    const inserted = await tx.insert(saleLines).values(rows).returning();
    await tx.insert(saleLineEvents).values(inserted.map((l) => ({ lineId: l.id, toState: "sold", userId: user.id, note: old ? "Registo corrigido" : null })));
    const desc = inserted.map((l, i) => `${lineText(l)} (${l.kind}, ${eur(Number(l.monthly))}/mês${isIncompleteFid(lines[i]!, { fidDivisor: cfg.fidDivisor }) ? ", FID incompleta" : ""})`).join(" · ");
    await tx.insert(companyNotes).values({ companyId: o.companyId, kind: "note", userId: user.id, text: `${old ? "Venda corrigida" : "Venda registada"}${o.nosOp ? ` · OP ${o.nosOp}` : ""}: ${desc}` });
    await tx.insert(auditLog).values({ userId: user.id, action: old ? "venda_corrigida" : "venda_registada", entity: "company", entityId: o.companyId, details: desc });
    return { id: s!.id, lines: inserted.length };
  });
}

/**
 * 14/12/2026: o Ganha passa logo a venda registada, sem voltar a pedir valores. Uma linha por tipo (NN, XSell, FID, Upsell)
 * com o valor ponderado indicado no Ganha; os serviços incluídos (categorias do RGU × quantidade) ficam na venda.
 * Se a venda já existir e estiver toda «Vendida», é refeita com os valores novos; senão só os serviços mudam.
 */
export async function registerFromWin(db: Db, userId: string, opportunityId: string, services: Record<string, unknown> | null | undefined, contractMonths?: number | null) {
  const o = await db.query.opportunities.findFirst({ where: eq(opportunities.id, opportunityId) });
  if (!o || o.stage !== "won" || !o.soldTypes) return null;
  const svc = cleanServices(services);
  // 14/12: quem fecha o negócio indica os serviços (as chamadas antigas da app, sem este campo, continuam a passar).
  if (services !== undefined && services !== null && !Object.keys(svc).length) throw new AuthError(400, "Marque pelo menos um serviço incluído.");
  const svcValue = Object.keys(svc).length ? svc : null;
  const old = await db.query.sales.findFirst({ where: eq(sales.opportunityId, o.id) });
  if (old) {
    const ls = await db.select({ state: saleLines.state }).from(saleLines).where(eq(saleLines.saleId, old.id));
    if (ls.some((l) => l.state !== "sold")) {
      if (services !== undefined) await db.update(sales).set({ services: svcValue }).where(eq(sales.id, old.id));
      return old.id;
    }
    await db.delete(sales).where(eq(sales.id, old.id));
  }
  const types = Object.entries(o.soldTypes).filter(([, v]) => Number(v) > 0);
  if (!types.length) return null;
  const co = (await db.query.companies.findFirst({ where: eq(companies.id, o.companyId), columns: { walletKind: true, loyaltyMonths: true } }))!;
  const months = contractMonths === 36 || (!contractMonths && co.loyaltyMonths === 36) ? 36 : 24;
  const [s] = await db.insert(sales).values({ opportunityId: o.id, companyId: o.companyId, ownerId: o.ownerId, walletKind: co.walletKind, nosOp: o.nosOp, services: svcValue ?? (old?.services ?? null), createdBy: userId }).returning();
  const inserted = await db.insert(saleLines).values(types.map(([kind, v]) => ({ saleId: s!.id, kind, productId: "global", productName: "Valor global", quantity: 1, monthly: String(v), contractMonths: months, value: String(v) }))).returning();
  await db.insert(saleLineEvents).values(inserted.map((l) => ({ lineId: l.id, toState: "sold", userId, note: old ? "Registo corrigido" : "Registada a partir do Ganha" })));
  const desc = `${types.map(([k, v]) => `${k} ${eur(Number(v))}/mês`).join(" + ")}${servicesText(s!.services) ? ` · Serviços: ${servicesText(s!.services)}` : ""}`;
  await db.insert(companyNotes).values({ companyId: o.companyId, kind: "note", userId, text: `${old ? "Venda corrigida" : "Venda registada"}${o.nosOp ? ` · OP ${o.nosOp}` : ""}: ${desc}` });
  await db.insert(auditLog).values({ userId, action: old ? "venda_corrigida" : "venda_registada", entity: "company", entityId: o.companyId, details: desc });
  return s!.id;
}

/** Corrigir os serviços incluídos (comercial da venda ou Administrador). Se a venda já ativou, o RGU da empresa acompanha. */
export async function setSaleServices(db: Db, user: PublicUser, saleId: string, services: Record<string, unknown>) {
  const s = await db.query.sales.findFirst({ where: eq(sales.id, saleId) });
  if (!s || (s.ownerId !== user.id && !(await canSee(db, user, s.ownerId)))) throw new AuthError(404, "Venda não encontrada.");
  if (user.role !== "admin" && s.ownerId !== user.id) throw new AuthError(403, "Só o comercial da venda ou o Administrador mudam os serviços.");
  const svc = cleanServices(services);
  if (!Object.keys(svc).length) throw new AuthError(400, "Marque pelo menos um serviço incluído.");
  const value: Record<string, number> | null = svc;
  const activated = !!s.rguAppliedAt;
  await db.transaction(async (tx) => {
    await tx.update(sales).set({ services: value }).where(eq(sales.id, s.id));
    const text = servicesText(value) ?? "sem serviços";
    await tx.insert(companyNotes).values({ companyId: s.companyId, kind: "note", userId: user.id, text: `Serviços da venda${s.nosOp ? ` OP ${s.nosOp}` : ""}: ${text}${activated && value ? " · RGU atualizado" : ""}` });
    await tx.insert(auditLog).values({ userId: user.id, action: "venda_servicos", entity: "company", entityId: s.companyId, details: text });
    if (activated && value) await tx.update(companies).set({ rgu: value, updatedAt: new Date() }).where(eq(companies.id, s.companyId));
  });
  return { ok: true };
}

type ListFilter ={ state?: string; ownerId?: string; q?: string; companyId?: string };

/** Vendas e ativações: as linhas que a pessoa pode ver (comercial: as suas; Chefe de Equipa: a equipa; Administrador: todas). */
export async function listSaleLines(db: Db, user: PublicUser, f: ListFilter = {}) {
  const visible = await visibleUserIds(db, user);
  if (f.ownerId && visible && !visible.includes(f.ownerId)) throw new AuthError(403, "Só vê as vendas da sua equipa.");
  const owners = f.ownerId ? [f.ownerId] : visible;
  const q = f.q?.trim();
  const r = await db.execute(sql`select l.id, l.kind, l.product_name as "productName", l.option, l.quantity, l.monthly, l.previous_monthly as "previousMonthly",
      l.contract_months as "contractMonths", l.months_left as "monthsLeft", l.value, l.state, l.state_reason as "stateReason", l.activated_on as "activatedOn", l.cycle, l.commission_cycle as "commissionCycle",
      exists (select 1 from nos_run_lines rl join nos_run_imports ri on ri.id = rl.import_id where rl.sale_line_id = l.id and ri.status = 'committed') as "fromRun",
      l.submitted_at as "submittedAt", l.created_at as "createdAt", l.nos_process as "nosProcess", l.nos_site as "nosSite", l.nos_sites as "nosSites", s.id as "saleId", s.wallet_kind as "walletKind", s.nos_op as "nosOp", s.owner_id as "ownerId", s.services, l.product_id as "productId", u.name as owner,
      c.id as "companyId", c.name as company, c.nif,
      (select count(*)::int from pendencies p where p.line_id = l.id and p.status = 'open') as "openPendencies"
    from sale_lines l join sales s on s.id = l.sale_id join companies c on c.id = s.company_id join users u on u.id = s.owner_id
    where true ${f.state ? sql`and l.state = ${f.state}` : sql``}
      ${owners ? sql`and s.owner_id in (${sql.join(owners.map((w) => sql`${w}::uuid`), sql`, `)})` : sql``}
      ${q ? sql`and (c.nif like ${`%${q}%`} or c.name ilike ${`%${q}%`} or s.nos_op like ${`%${q}%`})` : sql``}
      ${f.companyId ? sql`and s.company_id = ${f.companyId}::uuid` : sql``}
    order by l.created_at desc limit 1000`);
  // Oportunidades ganhas sem venda registada (para não se perder nenhuma).
  const missing = await db.execute(sql`select o.id, o.nos_op as "nosOp", o.closed_at as "closedAt", o.sold_types as "soldTypes", o.sold_value as "soldValue", c.id as "companyId", c.name as company, c.nif, u.name as owner, o.owner_id as "ownerId"
    from opportunities o join companies c on c.id = o.company_id join users u on u.id = o.owner_id
    where o.stage = 'won' and not exists (select 1 from sales s where s.opportunity_id = o.id) and o.closed_at > now() - interval '120 days'
      -- 18/12/2026: registo repetido da mesma OP (já registada noutra oportunidade do mesmo cliente) não aparece.
      and not (o.nos_op is not null and exists (select 1 from sales s2 join opportunities o2 on o2.id = s2.opportunity_id where o2.company_id = o.company_id and o2.nos_op = o.nos_op))
      ${owners ? sql`and o.owner_id in (${sql.join(owners.map((w) => sql`${w}::uuid`), sql`, `)})` : sql``}
      ${f.companyId ? sql`and o.company_id = ${f.companyId}::uuid` : sql``}
    order by o.closed_at desc limit 200`);
  return { lines: r.rows, toRegister: missing.rows };
}

/** Linhas de uma venda (para corrigir o registo enquanto estão todas «Vendida»). */
export async function saleForOpportunity(db: Db, user: PublicUser, opportunityId: string) {
  const s = await db.query.sales.findFirst({ where: eq(sales.opportunityId, opportunityId) });
  if (!s) return null;
  if (s.ownerId !== user.id && !(await canSee(db, user, s.ownerId))) throw new AuthError(404, "Venda não encontrada.");
  return { ...s, lines: await db.select().from(saleLines).where(eq(saleLines.saleId, s.id)) };
}

async function loadLine(db: Db, user: PublicUser, lineId: string) {
  const [row] = await db.select({ line: saleLines, sale: sales }).from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).where(eq(saleLines.id, lineId));
  if (!row || (row.sale.ownerId !== user.id && !(await canSee(db, user, row.sale.ownerId)))) throw new AuthError(404, "Linha não encontrada.");
  return row;
}

/**
 * Mudar o estado de uma linha (fluxo 3). O comercial submete (Vendida → Em ativação) ou cancela antes de submeter;
 * o resto é do Administrador. Ativa pede a data de ativação: a linha conta no ciclo dessa data.
 * Se nenhuma linha da empresa chegar a ativar, a conquista da carteira é anulada (Fluxos 5.1).
 */
export async function changeLineState(db: Db, user: PublicUser, lineId: string, to: LineState, input: { reason?: string | null; note?: string | null; activatedOn?: string | null } = {}) {
  const { line, sale } = await loadLine(db, user, lineId);
  const from = line.state as LineState;
  const isAdmin = user.role === "admin";
  if (!isAdmin && sale.ownerId !== user.id) throw new AuthError(403, "Só o comercial da venda ou o Administrador mudam o estado.");
  const open = (await db.select({ id: pendencies.id }).from(pendencies).where(and(eq(pendencies.lineId, lineId), eq(pendencies.status, "open")))).length;
  const err = lineTransitionError(from, to, { isAdmin, openPendencies: open, reasonId: input.reason, activatedOn: input.activatedOn, note: input.note });
  if (err) throw new AuthError(400, err);
  const cfg = await getSetting(db, "sales");
  if (input.reason && to !== "activating" && to !== "active" && !(cfg.reasons[to as "cancelled" | "not_activated" | "deactivated"] ?? []).includes(input.reason)) throw new AuthError(400, "Escolha um motivo da lista.");
  if (input.reason === "Outro" && !input.note?.trim()) throw new AuthError(400, "No motivo «Outro», escreva a descrição.");
  const now = new Date();
  const undo = from === "active" && to === "activating";
  // Desfazer uma ativação: não se mexe num ciclo já apurado (congelado) — aí entra como chargeback.
  // «Até ao RUN manda o CRM; depois do RUN manda o RUN»: uma linha com valor do RUN já não volta atrás (corrige-se com o RUN/CB).
  if (undo && (await db.execute(sql`select 1 from nos_run_lines rl join nos_run_imports ri on ri.id = rl.import_id where rl.sale_line_id = ${lineId}::uuid and ri.status = 'committed' limit 1`)).rows.length)
    throw new AuthError(409, "Esta linha já tem o valor do RUN da NOS: não se pode desfazer a ativação (anule o RUN ou use Chargeback).");
  if (undo && (line.commissionCycle ?? line.cycle) && (await db.select({ c: commissionSnapshots.cycle }).from(commissionSnapshots).where(eq(commissionSnapshots.cycle, (line.commissionCycle ?? line.cycle)!))).length)
    throw new AuthError(409, `O ciclo ${line.commissionCycle ?? line.cycle} já está apurado nas comissões: não se pode desfazer esta ativação (use Chargeback).`);
  if (to === "active" && input.activatedOn! > lisbonDay(now)) throw new AuthError(400, "A data de ativação não pode ser no futuro.");
  await db.transaction(async (tx) => {
    await tx.update(saleLines).set({
      state: to, updatedAt: now,
      ...(to === "activating" && !undo ? { submittedAt: now } : {}),
      ...(undo ? { activatedOn: null, cycle: null, commissionCycle: null } : {}),
      ...(to === "active" ? { activatedOn: input.activatedOn!, cycle: cycleForDate(new Date(`${input.activatedOn}T12:00:00Z`)).label, commissionCycle: null } : {}),
      ...(input.reason ? { stateReason: input.reason } : {}),
    }).where(eq(saleLines.id, lineId));
    await tx.insert(saleLineEvents).values({ lineId, fromState: from, toState: to, reason: input.reason ?? null, note: input.note?.trim() || null, userId: user.id });
    await tx.insert(companyNotes).values({ companyId: sale.companyId, kind: "note", userId: user.id,
      text: `Linha ${lineText(line)} (${line.kind}): ${LINE_STATE_LABEL[from]} → ${LINE_STATE_LABEL[to]}${to === "active" ? ` a ${input.activatedOn!.split("-").reverse().join("/")}` : ""}${input.reason ? ` · ${input.reason}` : ""}${input.note?.trim() ? ` · ${input.note.trim()}` : ""}` });
    await tx.insert(auditLog).values({ userId: user.id, action: "linha_estado", entity: "company", entityId: sale.companyId, details: `${lineText(line)}: ${from} → ${to}${input.reason ? ` (${input.reason})` : ""}` });
    // 14/12: a primeira linha da venda a ficar Ativa leva os serviços incluídos para o RGU da empresa (substitui o anterior,
    // que fica guardado na venda para um CB Total).
    if (to === "active" && sale.services && Object.keys(sale.services).length && !sale.rguAppliedAt) {
      const co = await tx.query.companies.findFirst({ where: eq(companies.id, sale.companyId), columns: { rgu: true } });
      await tx.update(sales).set({ rguBefore: co?.rgu ?? null, rguAppliedAt: now }).where(eq(sales.id, sale.id));
      await tx.update(companies).set({ rgu: sale.services, updatedAt: now }).where(eq(companies.id, sale.companyId));
      await tx.insert(companyNotes).values({ companyId: sale.companyId, kind: "note", userId: user.id, text: `RGU atualizado pela venda${sale.nosOp ? ` OP ${sale.nosOp}` : ""} ativa: ${servicesText(sale.services)}` });
    }
    // 14/12: CB Total — quando já não resta nenhuma linha Ativa da venda, o RGU volta ao que era antes da venda.
    // (CB Parcial: o RGU não mexe aqui; fica para uma atualização posterior.)
    if (to === "deactivated" && sale.rguAppliedAt) {
      const still = await tx.select({ id: saleLines.id }).from(saleLines).where(and(eq(saleLines.saleId, sale.id), eq(saleLines.state, "active")));
      if (!still.length) {
        await tx.update(companies).set({ rgu: sale.rguBefore ?? null, updatedAt: now }).where(eq(companies.id, sale.companyId));
        await tx.update(sales).set({ rguAppliedAt: null }).where(eq(sales.id, sale.id));
        await tx.insert(companyNotes).values({ companyId: sale.companyId, kind: "note", userId: user.id, text: `RGU reposto (CB Total da venda${sale.nosOp ? ` OP ${sale.nosOp}` : ""}): ${servicesText(sale.rguBefore) ?? "sem RGU"}` });
      }
    }
    if (to === "cancelled" || to === "not_activated") await revertConquestIfNothingActivated(tx as unknown as Db, user.id, sale.companyId, sale.ownerId);
  });
  return { ok: true };
}

/**
 * 12/12/2026 (decisão do Leonardo): o Administrador apaga uma linha registada por erro, em qualquer estado, com motivo.
 * A comissão do ciclo recalcula sozinha. Se a venda ficar sem linhas, desaparece; se a carteira foi conquistada só com
 * esta venda, a empresa volta a ficar sem carteira.
 * 15/12/2026 (o Leonardo: apagar a venda toda = «a venda não existiu», sempre): a oportunidade Ganha também é anulada —
 * não volta a «Por registar» e deixa de contar como Ganha. Fica a nota no histórico da empresa e na auditoria.
 */
export async function deleteSaleLine(db: Db, user: PublicUser, lineId: string, reason: string) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador apaga linhas de venda.");
  if (!reason.trim()) throw new AuthError(400, "Escreva o motivo.");
  const { line, sale } = await loadLine(db, user, lineId);
  const desc = `${lineText(line)} (${line.kind}, ${eur(Number(line.monthly))}/mês, ${LINE_STATE_LABEL[line.state as LineState]}${line.cycle ? `, ${line.cycle}` : ""})`;
  return db.transaction(async (tx) => {
    await tx.delete(saleLines).where(eq(saleLines.id, lineId));
    const left = await tx.select({ id: saleLines.id }).from(saleLines).where(eq(saleLines.saleId, sale.id));
    if (!left.length) {
      await tx.delete(sales).where(eq(sales.id, sale.id));
      await tx.delete(opportunities).where(and(eq(opportunities.id, sale.opportunityId), eq(opportunities.stage, "won")));
    }
    await tx.insert(companyNotes).values({ companyId: sale.companyId, kind: "note", userId: user.id, text: `Linha de venda apagada: ${desc} · Motivo: ${reason.trim()}${left.length ? "" : `${sale.nosOp ? ` · OP ${sale.nosOp}` : ""} · a venda não existiu: a oportunidade ganha foi anulada`}` });
    await tx.insert(auditLog).values({ userId: user.id, action: "linha_apagada", entity: "company", entityId: sale.companyId, details: `${desc} · ${reason.trim()}` });
    await revertConquestIfNothingActivated(tx as unknown as Db, user.id, sale.companyId, sale.ownerId);
    return { ok: true, saleDeleted: !left.length };
  });
}

/** Fluxos 5.1: a carteira conquistada volta à distribuição geral se nenhuma linha da empresa ativar. */
async function revertConquestIfNothingActivated(db: Db, userId: string, companyId: string, ownerId: string) {
  const alive = await db.execute(sql`select 1 from sale_lines l join sales s on s.id = l.sale_id where s.company_id = ${companyId}::uuid and l.state not in ('cancelled', 'not_activated') limit 1`);
  if (alive.rows.length) return;
  const [last] = await db.select().from(walletChanges).where(and(eq(walletChanges.companyId, companyId), eq(walletChanges.status, "applied"))).orderBy(sql`${walletChanges.createdAt} desc`).limit(1);
  const co = await db.query.companies.findFirst({ where: eq(companies.id, companyId), columns: { ownerId: true } });
  if (!last || last.kind !== "conquest" || last.toOwnerId !== ownerId || co?.ownerId !== ownerId) return;
  const now = new Date();
  await db.update(companies).set({ ownerId: null, updatedAt: now }).where(eq(companies.id, companyId));
  await db.insert(walletChanges).values({ companyId, fromOwnerId: ownerId, toOwnerId: null, kind: "release", effectiveFrom: lisbonDay(now), status: "applied", reason: "Conquista anulada: nenhuma linha ativou", createdBy: userId, appliedAt: now });
  await db.insert(companyNotes).values({ companyId, kind: "note", userId, text: "Nenhuma linha ativou: a empresa volta a ficar sem carteira" });
}

/** Abrir uma pendência numa linha (Catálogos, secção 5): bloqueia a passagem a Ativa até ser resolvida. */
export async function openPendency(db: Db, user: PublicUser, lineId: string, input: { typeId: string; detail?: string | null; extState?: string | null; extNetwork?: string | null }) {
  const { line, sale } = await loadLine(db, user, lineId);
  if (!["sold", "activating"].includes(line.state)) throw new AuthError(409, "Só se abrem pendências em linhas por ativar.");
  const cfg = await getSetting(db, "sales");
  const type = cfg.pendencyTypes.find((t) => t.id === input.typeId && t.active);
  if (!type) throw new AuthError(400, "Escolha o tipo de pendência.");
  if (type.id === "other" && !input.detail?.trim()) throw new AuthError(400, "No tipo «Outro», escreva o detalhe.");
  const ext = type.exteriors ? { state: input.extState ?? "", network: input.extNetwork ?? "" } : undefined;
  if (ext && (!cfg.exteriors.states.some((s) => s.id === ext.state) || !cfg.exteriors.networks.includes(ext.network))) throw new AuthError(400, "Indique o estado de elegibilidade e a rede.");
  const openedOn = lisbonDay(new Date());
  const dueOn = pendencyDueDate(type, openedOn, cfg.exteriors, ext, await getSetting(db, "holidays"));
  const [p] = await db.insert(pendencies).values({ lineId, companyId: sale.companyId, ownerId: sale.ownerId, typeId: type.id, typeLabel: type.label, detail: input.detail?.trim() || null, extState: ext?.state ?? null, extNetwork: ext?.network ?? null, openedOn, dueOn, createdBy: user.id }).returning();
  await db.insert(companyNotes).values({ companyId: sale.companyId, kind: "note", userId: user.id, text: `Pendência aberta na linha ${lineText(line)}: ${type.label}${ext ? ` (estado ${ext.state} · ${ext.network})` : ""}${input.detail?.trim() ? ` · ${input.detail.trim()}` : ""}` });
  return p!;
}

export async function resolvePendency(db: Db, user: PublicUser, id: string, resolution: string) {
  const p = await db.query.pendencies.findFirst({ where: eq(pendencies.id, id) });
  if (!p || (p.ownerId !== user.id && !(await canSee(db, user, p.ownerId)))) throw new AuthError(404, "Pendência não encontrada.");
  if (p.status !== "open") throw new AuthError(409, "Esta pendência já está resolvida.");
  if (!resolution.trim()) throw new AuthError(400, "Escreva como ficou resolvida.");
  const now = new Date();
  await db.update(pendencies).set({ status: "resolved", resolution: resolution.trim(), resolvedAt: now, resolvedBy: user.id }).where(eq(pendencies.id, id));
  await db.insert(companyNotes).values({ companyId: p.companyId, kind: "note", userId: user.id, text: `Pendência resolvida: ${p.typeLabel} · ${resolution.trim()}` });
  return { ok: true };
}

/** Pendências visíveis, com o estado do prazo (Dentro do prazo / Prazo amanhã / Fora de prazo). */
export async function listPendencies(db: Db, user: PublicUser, f: { status?: "open" | "resolved"; companyId?: string } = {}) {
  const visible = await visibleUserIds(db, user);
  const r = await db.execute(sql`select p.id, p.type_id as "typeId", p.type_label as "typeLabel", p.detail, p.ext_state as "extState", p.ext_network as "extNetwork", p.opened_on as "openedOn", p.due_on as "dueOn",
      p.status, p.resolution, p.resolved_at as "resolvedAt", p.owner_id as "ownerId", u.name as owner, c.id as "companyId", c.name as company, c.nif,
      l.id as "lineId", l.kind, l.product_name as "productName", l.option, l.quantity
    from pendencies p join sale_lines l on l.id = p.line_id join companies c on c.id = p.company_id join users u on u.id = p.owner_id
    where true ${f.status ? sql`and p.status = ${f.status}` : sql``} ${f.companyId ? sql`and p.company_id = ${f.companyId}::uuid` : sql``}
      ${visible ? sql`and p.owner_id in (${sql.join(visible.map((w) => sql`${w}::uuid`), sql`, `)})` : sql``}
    order by (p.status = 'open') desc, p.due_on nulls last, p.created_at desc limit 1000`);
  const today = lisbonDay(new Date());
  const { pendencyWarnDays } = await getSetting(db, "sales");
  const tomorrow = addWorkingDays(today, pendencyWarnDays, await getSetting(db, "holidays"));
  return (r.rows as { status: string; dueOn: string | null }[]).map((p) => ({
    ...p,
    deadline: p.status !== "open" ? "resolved" : !p.dueOn ? "slot" : p.dueOn < today ? "late" : p.dueOn <= tomorrow ? "soon" : "ok",
  }));
}

/** Histórico de uma linha. */
export async function lineHistory(db: Db, user: PublicUser, lineId: string) {
  await loadLine(db, user, lineId);
  const ev = await db.execute(sql`select e.from_state as "fromState", e.to_state as "toState", e.reason, e.note, e.at, u.name as "user" from sale_line_events e left join users u on u.id = e.user_id where e.line_id = ${lineId}::uuid order by e.at`);
  const ps = await db.select().from(pendencies).where(inArray(pendencies.lineId, [lineId]));
  return { events: ev.rows, pendencies: ps };
}

/** Número de pendências abertas que a pessoa vê (fica no menu, como notificação). */
export async function openPendencyCount(db: Db, user: PublicUser) {
  const visible = await visibleUserIds(db, user);
  const r = await db.execute(sql`select count(*)::int as n from pendencies where status = 'open'
    ${visible ? sql`and owner_id in (${sql.join(visible.map((w) => sql`${w}::uuid`), sql`, `)})` : sql``}`);
  return (r.rows[0] as { n: number }).n;
}

/**
 * Avisos de prazo das pendências (decisão de 07/12/2026), no sino:
 * - comercial: na véspera (N dias úteis antes, configurável) e no próprio dia;
 * - Administrador: quando passa do prazo.
 * Cada aviso sai uma só vez (dedupeKey). «Próximo slot» não tem prazo e não avisa.
 */
export async function pendencyDeadlineAlerts(db: Db, now = new Date()) {
  const today = lisbonDay(now);
  const { pendencyWarnDays } = await getSetting(db, "sales");
  const warnOn = addWorkingDays(today, pendencyWarnDays, await getSetting(db, "holidays"));
  const r = await db.execute(sql`select p.id, p.due_on as "dueOn", p.owner_id as "ownerId", p.company_id as "companyId", p.type_label as "typeLabel", c.name as company, u.name as owner
    from pendencies p join companies c on c.id = p.company_id join users u on u.id = p.owner_id
    where p.status = 'open' and p.due_on is not null and p.due_on <= ${warnOn}`);
  let sent = 0;
  const fmt = (d: string) => d.split("-").reverse().join("/");
  for (const p of r.rows as { id: string; dueOn: string; ownerId: string; companyId: string; typeLabel: string; company: string; owner: string }[]) {
    const base = { userId: p.ownerId, aboutUserId: null, companyId: p.companyId };
    if (p.dueOn < today) {
      await notify(db, ["admin"], { kind: "pendency_late", text: `Pendência fora de prazo (${fmt(p.dueOn)}): ${p.company} · ${p.typeLabel} · ${p.owner}`, aboutUserId: p.ownerId, companyId: p.companyId, dedupeKey: `pend_late:${p.id}` });
      await db.insert(notifications).values({ ...base, kind: "pendency_late", text: `Pendência fora de prazo: ${p.company} · ${p.typeLabel}`, dedupeKey: `pend_late:${p.id}` }).onConflictDoNothing();
    } else if (p.dueOn === today) {
      await db.insert(notifications).values({ ...base, kind: "pendency_due", text: `Pendência com prazo hoje: ${p.company} · ${p.typeLabel}`, dedupeKey: `pend_today:${p.id}` }).onConflictDoNothing();
    } else {
      await db.insert(notifications).values({ ...base, kind: "pendency_due", text: `Pendência com prazo a ${fmt(p.dueOn)}: ${p.company} · ${p.typeLabel}`, dedupeKey: `pend_soon:${p.id}` }).onConflictDoNothing();
    }
    sent++;
  }
  return sent;
}

/**
 * Feedback do backoffice (15/12/2026): o que a importação dos processos NOS trouxe — comentários, pendências e estados.
 * scope «sales»: linhas Vendidas e Em ativação; «pendencies»: linhas com pendências; lineId: só essa linha.
 * Cada pessoa vê o das vendas que pode ver.
 */
export async function listBackofficeFeedback(db: Db, user: PublicUser, f: { scope?: "sales" | "pendencies"; lineId?: string; companyId?: string } = {}) {
  const visible = await visibleUserIds(db, user);
  // 21/12/2026 (Leonardo): sem histórico — na lista fica só o feedback atual de cada linha (o mais recente; na mesma
  // importação, a pendência aberta antes do comentário da NOS, e este antes da instalação agendada e dos estados).
  // Ao abrir uma linha (lineId) vê-se tudo dessa linha.
  const latest = !f.lineId;
  const r = await db.execute(sql`select * from (select ${latest ? sql`distinct on (coalesce(b.line_id::text, b.id::text))` : sql``}
      b.id, b.kind, b.text, b.process, b.at, b.line_id as "lineId", l.kind as "lineKind", l.product_name as "productName", l.option, l.quantity, l.state,
      c.id as "companyId", c.name as company, c.nif, u.name as owner
    from backoffice_feedback b left join sale_lines l on l.id = b.line_id left join sales s on s.id = l.sale_id join companies c on c.id = b.company_id left join users u on u.id = s.owner_id
    where true
      -- 18/12/2026 (Leonardo): linha com pendência da NOS aberta — só se vê a pendência (sem os comentários repetidos).
      and not (b.kind = 'comment' and exists (select 1 from pendencies p where p.line_id = b.line_id and p.status = 'open' and p.type_id like 'nos_%'))
      ${f.scope === "sales" ? sql`and l.state in ('sold', 'activating')` : sql``}
      ${f.scope === "pendencies" ? sql`and exists (select 1 from pendencies p where p.line_id = l.id)` : sql``}
      ${f.lineId ? sql`and b.line_id = ${f.lineId}::uuid` : sql``}
      ${f.companyId ? sql`and b.company_id = ${f.companyId}::uuid` : sql``}
      ${visible ? sql`and s.owner_id in (${sql.join(visible.map((w) => sql`${w}::uuid`), sql`, `)})` : sql``}
    ${latest ? sql`order by coalesce(b.line_id::text, b.id::text), b.at desc,
      case when b.kind = 'pendency_open' then 0 when b.kind = 'comment' and b.text not like 'Instala%' and b.text not like 'Processo com%' then 1 when b.kind = 'comment' then 2 when b.kind = 'state' then 3 else 4 end, b.at desc` : sql``}
    ) x order by x.at desc limit 500`);
  return r.rows;
}

/**
 * 23/12/2026 (Leonardo): por exceção, o Administrador põe uma linha Ativa a contar noutro ciclo das comissões, com justificação.
 * O ciclo da NOS (data de ativação) fica igual: é por ele que o RUN e os chargebacks continuam a ligar-se.
 * Não mexe em ciclos já apurados (congelados) nem passa para ciclos futuros. cycle = null volta ao ciclo da ativação.
 */
export async function setCommissionCycle(db: Db, user: PublicUser, lineId: string, cycle: string | null, note: string) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador muda o ciclo de uma linha.");
  if (note.trim().length < 5) throw new AuthError(400, "Escreva a justificação.");
  const { line, sale } = await loadLine(db, user, lineId);
  if (line.state !== "active" || !line.cycle) throw new AuthError(400, "Só se muda o ciclo de uma linha Ativa.");
  const from = line.commissionCycle ?? line.cycle;
  const target = cycle && cycle !== line.cycle ? cycle : null;
  const to = target ?? line.cycle;
  if (to === from) throw new AuthError(400, "A linha já conta nesse ciclo.");
  const ti = cycleIndexOf(to);
  if (ti === null) throw new AuthError(400, "Ciclo inválido (ex.: C13/2026).");
  if (ti > cycleIndexOf(cycleForDate(new Date()).label)!) throw new AuthError(400, "Não pode pôr a linha num ciclo futuro.");
  const frozen = (await db.select({ c: commissionSnapshots.cycle }).from(commissionSnapshots).where(inArray(commissionSnapshots.cycle, [from, to]))).map((x) => x.c);
  if (frozen.length) throw new AuthError(409, `O ciclo ${frozen.join(" e ")} já está apurado nas comissões: não se pode mudar.`);
  const text = `Ciclo das comissões: ${from} → ${to}${target ? " (exceção)" : " (ciclo da ativação)"} · ${note.trim()}`;
  await db.transaction(async (tx) => {
    await tx.update(saleLines).set({ commissionCycle: target, updatedAt: new Date() }).where(eq(saleLines.id, lineId));
    await tx.insert(saleLineEvents).values({ lineId, fromState: "active", toState: "active", reason: "Mudança de ciclo", note: text, userId: user.id });
    await tx.insert(companyNotes).values({ companyId: sale.companyId, kind: "note", userId: user.id, text: `Linha ${lineText(line)} (${line.kind}): ${text}` });
    await tx.insert(auditLog).values({ userId: user.id, action: "linha_ciclo", entity: "company", entityId: sale.companyId, details: `${lineText(line)}: ${from} → ${to} · ${note.trim()}` });
  });
  return { ok: true, cycle: to };
}
