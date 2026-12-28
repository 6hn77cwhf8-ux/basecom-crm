import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { atLisbon, cycleForDate, DEFAULT_PENDENCY_TYPES, nosInstallSlot, nosSiteProcess, splitEqually, LINE_STATE_LABEL, lisbonDay, parseNosProcesses, pendencyDueDate, planNosProcess, type LineState, type NosProcess, type PlanLine, type PlanStep } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { auditLog, backofficeFeedback, companies, pendencies, tasks, saleLineEvents, saleLines, sales } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { readWorkbook } from "../imports/excel.js";
import { saveProcessRecords } from "./nos-process-records.js";

/** Resultado por processo, para o ecrã de importação (pré-visualização e gravação). */
export interface NosProcessReport {
  process: string;
  nif: string;
  name: string;
  stateText: string;
  kindText: string;
  /** linked = ligado a linhas do CRM; ignored = sem venda no CRM; unknown = estado ou tipo desconhecido. */
  status: "linked" | "ignored" | "unknown";
  changes: string[];
  warnings: string[];
}

const lineText = (l: { productName: string; option?: string | null; quantity: number }) => `${l.productName}${l.option ? ` ${l.option}` : ""}${l.quantity > 1 ? ` × ${l.quantity}` : ""}`;
const pt = (d: string) => d.split("-").reverse().join("/");

/**
 * Linhas do CRM de um processo: primeiro as que já têm este Nº Processo;
 * senão, as linhas por ativar da empresa (pelo NIF), do mesmo tipo e ainda sem processo.
 */
async function linesFor(db: Db, p: NosProcess) {
  const cols = { id: saleLines.id, state: saleLines.state, nosComment: saleLines.nosComment, nosSite: saleLines.nosSite, nosSites: saleLines.nosSites, kind: saleLines.kind, productName: saleLines.productName, option: saleLines.option, quantity: saleLines.quantity, nosProcess: saleLines.nosProcess, companyId: sales.companyId, ownerId: sales.ownerId };
  const linked = await db.select(cols).from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).where(eq(saleLines.nosProcess, p.process));
  if (linked.length || !p.kind || !p.nif) return linked;
  return db.select(cols).from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).innerJoin(companies, eq(companies.id, sales.companyId))
    .where(and(eq(companies.nif, p.nif), eq(saleLines.kind, p.kind), isNull(saleLines.nosProcess), inArray(saleLines.state, ["sold", "activating"])));
}

/**
 * Importa o ficheiro de processos da NOS. Com apply=false só mostra o que mudaria.
 * Só o Administrador; cada mudança fica no histórico da linha, na ficha da empresa e na auditoria.
 */
export async function importNosProcesses(db: Db, user: PublicUser, data: Buffer, apply: boolean) {
  if (user.role !== "admin") throw new AuthError(403, "Só o Administrador importa ficheiros.");
  let sheets;
  try { sheets = await readWorkbook(data); } catch { throw new AuthError(400, "Não foi possível ler o ficheiro. Use o Excel exportado da NOS (.xlsx)."); }
  const sheet = sheets.find((s) => parseNosProcesses(s.headers, []).missing.length === 0);
  if (!sheet) throw new AuthError(400, `Este ficheiro não é o export de processos da NOS. Faltam as colunas: ${parseNosProcesses(sheets[0]?.headers ?? [], []).missing.join(", ")}.`);
  // 16/12/2026: estados e tipos configuráveis em Configurações › Processos NOS.
  const { processes } = parseNosProcesses(sheet.headers, sheet.rows, await getSetting(db, "nosProcessRules"));
  const cfg = await getSetting(db, "sales");
  const holidays = await getSetting(db, "holidays");
  const today = lisbonDay(new Date());
  const reports: NosProcessReport[] = [];

  for (const p of processes) {
    const rep: NosProcessReport = { process: p.process, nif: p.nif, name: p.name, stateText: p.stateText, kindText: p.kindText, status: "linked", changes: [], warnings: [] };
    reports.push(rep);
    if (!p.state || !p.kind) { rep.status = "unknown"; rep.warnings.push(!p.state ? `Estado «${p.stateText}» desconhecido.` : `Tipo «${p.kindText}» desconhecido.`); continue; }
    const lines = await linesFor(db, p);
    if (!lines.length) { rep.status = "ignored"; continue; }
    // 28/12/2026 (Leonardo): o tipo de venda é o do CRM; se a NOS disser outro, avisa e não muda.
    for (const l of lines.filter((x) => p.kind && x.kind !== p.kind))
      rep.warnings.push(`${lineText(l)}: na NOS o tipo é «${p.kindText}» (${p.kind}), no CRM está ${l.kind}. Fica o do CRM; mude à mão se for o caso.`);
    const open = await db.select({ id: pendencies.id, lineId: pendencies.lineId, typeId: pendencies.typeId, detail: pendencies.detail }).from(pendencies)
      .where(and(inArray(pendencies.lineId, lines.map((l) => l.id)), eq(pendencies.status, "open"))).orderBy(desc(pendencies.openedOn), desc(pendencies.createdAt));
    const planOf = (id: string, state: string): PlanLine => ({
      id, state: state as LineState,
      openNos: open.filter((o) => o.lineId === id && o.typeId.startsWith("nos_")),
      openOther: open.filter((o) => o.lineId === id && !o.typeId.startsWith("nos_")).length,
    });
    type L = (typeof lines)[number];
    const byId = new Map<string, L>(lines.map((l) => [l.id, l]));
    // 16/12/2026 (Leonardo): processo com várias moradas — uma linha do CRM por morada, valor em partes iguais,
    // cada parte ativa na data da sua morada. No ecrã continua a ser uma linha, com o contador (0/2, 1/2, 2/2).
    const n = p.sites.length;
    // 28/12/2026 (Leonardo): só se divide a venda quando o processo está PARCIAL (parte dos negócios concluída e parte não,
    // ex.: «1 de 2»). Enquanto nenhum estiver concluído — ou quando estão todos — a venda fica numa linha só, com UMA
    // pendência por processo (o texto junta os negócios). Ativa na data do último negócio concluído.
    const partial = n > 1 && p.sites.some((s) => s.state === "concluded") && p.sites.some((s) => s.state !== "concluded");
    const dealText = p.sites.map((s) => [s.tariff, [s.substate, s.notes].filter(Boolean).join(" · ")].filter(Boolean).join(": ")).filter((t) => t.includes(":") || !p.sites.some((x) => x.tariff));
    const whole: NosProcess = n > 1 ? {
      ...p, sites: [],
      concludedOn: p.sites.map((s) => s.concludedOn).filter((d): d is string => !!d).sort().pop() ?? p.concludedOn,
      ...(dealText.length ? { substate: "", notes: [...new Set(dealText)].join(" | ") } : {}),
    } : p;
    let units: { lineId: string; proc: NosProcess }[] = lines.map((l) => ({ lineId: l.id, proc: whole }));
    let split: { line: L; n: number } | null = null;
    let assign: { lineId: string; site: number; n: number }[] = [];
    // Vendas divididas antes desta regra, sem nenhuma parte ativa e sem processo parcial: juntam-se de novo numa linha.
    const parts = lines.filter((l) => (l.nosSites ?? 0) > 1).sort((a, b) => (a.nosSite ?? 0) - (b.nosSite ?? 0));
    let merge: { keep: L; others: L[] } | null = null;
    if (!partial && parts.length > 1 && parts.every((l) => l.state === "sold" || l.state === "activating")) {
      merge = { keep: parts[0]!, others: parts.slice(1) };
      const gone = new Set(merge.others.map((l) => l.id));
      for (const o of open) if (gone.has(o.lineId)) o.lineId = merge.keep.id;
      units = lines.filter((l) => !gone.has(l.id)).map((l) => ({ lineId: l.id, proc: whole }));
      rep.changes.push(`${lineText(merge.keep)} (${merge.keep.kind}): as ${parts.length} partes voltam a ser uma linha (nenhum negócio concluído ainda)`);
    } else if (n > 1 && (partial || parts.length)) {
      const site = (i: number) => nosSiteProcess(p, p.sites[i]!);
      const mark = (l: L, i: number): L => ({ ...l, productName: `${l.productName} (morada ${i + 1}/${n})` });
      const done = lines.filter((l) => l.nosSites === n && l.nosSite && l.nosSite <= n);
      if (done.length) {
        units = done.map((l) => ({ lineId: l.id, proc: site(l.nosSite! - 1) }));
        for (const l of done) byId.set(l.id, mark(l, l.nosSite! - 1));
      } else if (lines.length === 1 && (lines[0]!.state === "sold" || lines[0]!.state === "activating")) {
        const l = lines[0]!;
        split = { line: l, n };
        units = p.sites.map((_, i) => ({ lineId: i === 0 ? l.id : `${l.id}#${i + 1}`, proc: site(i) }));
        for (let i = 0; i < n; i++) byId.set(i === 0 ? l.id : `${l.id}#${i + 1}`, { ...mark(l, i), id: i === 0 ? l.id : `${l.id}#${i + 1}` });
        rep.changes.push(`${lineText(l)} (${l.kind}): dividida em ${n} moradas, com o valor em partes iguais`);
      } else if (lines.length === n && lines.every((l) => !l.nosSite)) {
        assign = lines.map((l, i) => ({ lineId: l.id, site: i + 1, n }));
        units = lines.map((l, i) => ({ lineId: l.id, proc: site(i) }));
        lines.forEach((l, i) => byId.set(l.id, mark(l, i)));
      } else {
        rep.warnings.push(`O processo tem ${n} moradas, mas as linhas do CRM não se dividem sozinhas: veja à mão.`);
      }
    }
    const steps = units.flatMap((u) => planNosProcess(u.proc, [planOf(u.lineId, byId.get(u.lineId)!.state)]));
    // 28/12/2026: pendências da NOS repetidas na mesma linha — fica a mais recente, as outras fecham.
    for (const u of units) {
      const seen = new Set<string>();
      for (const o of open.filter((x) => x.lineId === u.lineId && x.typeId.startsWith("nos_"))) {
        if (!seen.has(o.typeId)) { seen.add(o.typeId); continue; }
        if (!steps.some((s) => s.do === "resolvePendency" && s.pendencyId === o.id)) steps.push({ do: "resolvePendency", pendencyId: o.id, resolution: "Pendência repetida da NOS: fica a mais recente" });
      }
    }
    const pendLine = new Map(open.map((o) => [o.id, byId.get(o.lineId)!]));
    const describe = (s: PlanStep) => {
      if (s.do === "state") { const l = byId.get(s.lineId)!; return `${lineText(l)} (${l.kind}): → ${LINE_STATE_LABEL[s.to]}${s.activatedOn ? ` a ${pt(s.activatedOn)}` : ""}`; }
      if (s.do === "openPendency") return `${lineText(byId.get(s.lineId)!)}: abre a pendência «${cfg.pendencyTypes.find((t) => t.id === s.typeId)?.label ?? DEFAULT_PENDENCY_TYPES.find((t) => t.id === s.typeId)!.label}»`;
      if (s.do === "updatePendency") return `${lineText(pendLine.get(s.pendencyId)!)}: atualiza o texto da pendência da NOS`;
      if (s.do === "resolvePendency") return `${lineText(pendLine.get(s.pendencyId)!)}: fecha a pendência da NOS`;
      return "";
    };
    for (const s of steps) (s.do === "warn" ? rep.warnings.push(`${lineText(byId.get(s.lineId)!)}: ${s.message}`) : rep.changes.push(describe(s)));
    // 15/12/2026 (Leonardo): os comentários novos da NOS entram sempre, mesmo sem mudança de estado.
    const comment = [p.substate, p.notes].filter(Boolean).join(" · ").slice(0, 1000);
    // As partes que se juntam deixam de existir: só contam as linhas que ficam.
    const gone = new Set(merge?.others.map((l) => l.id) ?? []);
    const live = lines.filter((l) => !gone.has(l.id));
    const newComment = comment ? live.filter((l) => (l.nosComment ?? "") !== comment) : [];
    if (newComment.length) rep.changes.push(`Comentário novo da NOS: ${comment}`);
    // 15/12/2026 (Leonardo): o agendamento da instalação vai para a Agenda do comercial (cor própria), uma tarefa por processo.
    const slot = comment ? nosInstallSlot(comment, today) : null;
    const slotLine = live.find((l) => l.state === "sold" || l.state === "activating");
    const slotAt = slot ? atLisbon(Number(slot.date.slice(0, 4)), Number(slot.date.slice(5, 7)), Number(slot.date.slice(8, 10)), slot.from) : null;
    const slotText = slot ? `Instalação NOS ${pt(slot.date)} ${slot.from.replace(":00", "h")}-${slot.to.replace(":00", "h")} · processo ${p.process}` : "";
    const oldSlot = slot && slotLine ? (await db.select().from(tasks).where(and(eq(tasks.companyId, slotLine.companyId), eq(tasks.origin, "nos_install"), eq(tasks.status, "open")))).find((t) => t.description?.includes(`processo ${p.process}`)) : undefined;
    const slotChange = slot && slotLine && (!oldSlot || oldSlot.dueAt.getTime() !== slotAt!.getTime());
    if (slotChange) rep.changes.push(`${oldSlot ? "Instalação reagendada na Agenda" : "Instalação na Agenda"}: ${slotText.split(" · ")[0]!.replace("Instalação NOS ", "")}`);
    if (!apply) continue;

    await db.transaction(async (tx) => {
      const now = new Date();
      // Liga as linhas ao processo (as importações seguintes já as encontram pelo número).
      await tx.update(saleLines).set({ nosProcess: p.process }).where(and(inArray(saleLines.id, live.map((l) => l.id)), isNull(saleLines.nosProcess)));
      // Moradas: divide a linha (valor em partes iguais) ou marca a morada de cada linha.
      const idMap = new Map<string, string>();
      if (merge) {
        const ids = [merge.keep.id, ...merge.others.map((l) => l.id)];
        const rows = await tx.select().from(saleLines).where(inArray(saleLines.id, ids));
        const sum = (f: (r: (typeof rows)[number]) => string | null) => rows.some((r) => f(r) != null) ? String(Math.round(rows.reduce((a, r) => a + Number(f(r) ?? 0), 0) * 100) / 100) : null;
        const others = merge.others.map((l) => l.id);
        await tx.update(saleLines).set({ monthly: sum((r) => r.monthly)!, value: sum((r) => r.value)!, previousMonthly: sum((r) => r.previousMonthly), nosSite: null, nosSites: null, updatedAt: now }).where(eq(saleLines.id, merge.keep.id));
        await tx.update(pendencies).set({ lineId: merge.keep.id }).where(inArray(pendencies.lineId, others));
        await tx.update(backofficeFeedback).set({ lineId: merge.keep.id }).where(inArray(backofficeFeedback.lineId, others));
        await tx.delete(saleLines).where(inArray(saleLines.id, others));
        await tx.insert(saleLineEvents).values({ lineId: merge.keep.id, fromState: merge.keep.state, toState: merge.keep.state, note: `Processo ${p.process}: as ${ids.length} partes voltam a ser uma linha (nenhum negócio concluído)`, userId: user.id });
        await tx.insert(auditLog).values({ userId: user.id, action: "linha_juntar_partes", entity: "company", entityId: merge.keep.companyId, details: `Processo ${p.process}: ${ids.length} partes juntas numa linha` });
      }
      if (split) {
        const [full] = await tx.select().from(saleLines).where(eq(saleLines.id, split.line.id));
        const parts = (v: string | null) => (v == null ? null : splitEqually(Number(v), split!.n).map(String));
        const monthly = parts(full!.monthly)!, value = parts(full!.value)!, prev = parts(full!.previousMonthly);
        await tx.update(saleLines).set({ monthly: monthly[0]!, value: value[0]!, previousMonthly: prev?.[0] ?? null, nosSite: 1, nosSites: split.n, updatedAt: now }).where(eq(saleLines.id, full!.id));
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = full!;
        for (let i = 2; i <= split.n; i++) {
          const [nl] = await tx.insert(saleLines).values({ ...rest, nosProcess: p.process, nosComment: comment || rest.nosComment, monthly: monthly[i - 1]!, value: value[i - 1]!, previousMonthly: prev?.[i - 1] ?? null, nosSite: i, nosSites: split.n }).returning({ id: saleLines.id });
          idMap.set(`${full!.id}#${i}`, nl!.id);
        }
        for (const id of [full!.id, ...idMap.values()]) {
          await tx.insert(saleLineEvents).values({ lineId: id, fromState: full!.state, toState: full!.state, note: `Processo ${p.process} com ${split.n} moradas: linha dividida, valor em partes iguais`, userId: user.id });
          await tx.insert(backofficeFeedback).values({ lineId: id, companyId: split.line.companyId, process: p.process, kind: "comment", userId: user.id, text: `Processo com ${split.n} moradas: cada morada ativa na sua data (valor em partes iguais).` });
        }
      }
      for (const a of assign) await tx.update(saleLines).set({ nosSite: a.site, nosSites: a.n }).where(eq(saleLines.id, a.lineId));
      const rid = (id: string) => idMap.get(id) ?? id;
      if (newComment.length) {
        await tx.update(saleLines).set({ nosComment: comment }).where(inArray(saleLines.id, newComment.map((l) => l.id)));
        // 18/12/2026 (Leonardo): linha com pendência da NOS (aberta ou a abrir agora) — o comentário vai para a pendência,
        // sem linha «Comentário» repetida no feedback.
        const pendLines = new Set([
          ...open.filter((o) => o.typeId.startsWith("nos_") && !steps.some((s) => s.do === "resolvePendency" && s.pendencyId === o.id)).map((o) => o.lineId),
          ...steps.flatMap((s) => (s.do === "openPendency" ? [s.lineId] : [])),
        ]);
        for (const l of newComment.filter((x) => !pendLines.has(x.id)))
          await tx.insert(backofficeFeedback).values({ lineId: l.id, companyId: l.companyId, process: p.process, kind: "comment", userId: user.id, text: `${p.stateText}: ${comment}` });
      }
      if (slotChange) {
        if (oldSlot) await tx.update(tasks).set({ dueAt: slotAt!, description: slotText }).where(eq(tasks.id, oldSlot.id));
        else await tx.insert(tasks).values({ companyId: slotLine!.companyId, type: "Instalação NOS", assignedTo: slotLine!.ownerId, dueAt: slotAt!, description: slotText, origin: "nos_install", createdBy: user.id });
        await tx.insert(backofficeFeedback).values({ lineId: slotLine!.id, companyId: slotLine!.companyId, process: p.process, kind: "comment", userId: user.id, text: `${oldSlot ? "Instalação reagendada" : "Instalação agendada"} na Agenda: ${slotText.split(" · ")[0]!.replace("Instalação NOS ", "")}` });
      }
      const state = new Map([...byId.values()].map((l) => [l.id, l.state]));
      for (const s of steps) {
        if (s.do === "state") {
          const l = byId.get(s.lineId)!;
          const from = state.get(l.id)!;
          if (s.to === "active" && s.activatedOn! > today) { rep.warnings.push(`${lineText(l)}: data de conclusão no futuro, não ativada.`); continue; }
          await tx.update(saleLines).set({
            state: s.to, updatedAt: now,
            ...(s.to === "activating" ? { submittedAt: now } : {}),
            ...(s.to === "active" ? { activatedOn: s.activatedOn!, cycle: cycleForDate(new Date(`${s.activatedOn}T12:00:00Z`)).label } : {}),
          }).where(eq(saleLines.id, rid(l.id)));
          state.set(l.id, s.to);
          await tx.insert(saleLineEvents).values({ lineId: rid(l.id), fromState: from, toState: s.to, note: `Importação NOS · processo ${p.process}`, userId: user.id });
          await tx.insert(backofficeFeedback).values({ lineId: rid(l.id), companyId: l.companyId, process: p.process, kind: "state", userId: user.id, text: `${LINE_STATE_LABEL[from as LineState]} → ${LINE_STATE_LABEL[s.to]}${s.activatedOn ? ` a ${pt(s.activatedOn)}` : ""}` });
        } else if (s.do === "openPendency") {
          const l = byId.get(s.lineId)!;
          const type = cfg.pendencyTypes.find((t) => t.id === s.typeId) ?? DEFAULT_PENDENCY_TYPES.find((t) => t.id === s.typeId)!;
          await tx.insert(pendencies).values({ lineId: rid(l.id), companyId: l.companyId, ownerId: l.ownerId, typeId: type.id, typeLabel: type.label, detail: s.detail, openedOn: today, dueOn: pendencyDueDate(type, today, cfg.exteriors, undefined, holidays), createdBy: user.id });
          await tx.insert(backofficeFeedback).values({ lineId: rid(l.id), companyId: l.companyId, process: p.process, kind: "pendency_open", userId: user.id, text: `Pendência aberta: ${type.label} · ${s.detail}` });
        } else if (s.do === "updatePendency") {
          await tx.update(pendencies).set({ detail: s.detail }).where(eq(pendencies.id, s.pendencyId));
          // 18/12/2026 (Leonardo): atualiza a pendência no feedback (a mesma linha, sem histórico de alterações).
          const [pd] = await tx.select({ lineId: pendencies.lineId, typeLabel: pendencies.typeLabel }).from(pendencies).where(eq(pendencies.id, s.pendencyId));
          const fb = (await tx.select({ id: backofficeFeedback.id }).from(backofficeFeedback)
            .where(and(eq(backofficeFeedback.lineId, pd!.lineId), eq(backofficeFeedback.kind, "pendency_open"))).orderBy(desc(backofficeFeedback.at)))[0];
          const text = `Pendência aberta: ${pd!.typeLabel} · ${s.detail}`;
          if (fb) await tx.update(backofficeFeedback).set({ text, at: now }).where(eq(backofficeFeedback.id, fb.id));
          else await tx.insert(backofficeFeedback).values({ lineId: pd!.lineId, companyId: pendLine.get(s.pendencyId)!.companyId, process: p.process, kind: "pendency_open", userId: user.id, text });
        } else if (s.do === "resolvePendency") {
          const l = pendLine.get(s.pendencyId)!;
          await tx.update(pendencies).set({ status: "resolved", resolution: s.resolution, resolvedAt: now, resolvedBy: user.id }).where(eq(pendencies.id, s.pendencyId));
          await tx.insert(backofficeFeedback).values({ lineId: l.id, companyId: l.companyId, process: p.process, kind: "pendency_resolved", userId: user.id, text: `Pendência resolvida · ${s.resolution}` });
        }
      }
    });
  }

  // 23/12/2026: a ficha de cada processo (o que o ficheiro trouxe), com histórico das mudanças.
  const records = apply ? await saveProcessRecords(db, user.id, sheet.headers, sheet.rows, (pr) => processes.find((x) => x.process === pr)?.nif ?? null) : 0;
  const summary = {
    processes: processes.length,
    records,
    linked: reports.filter((r) => r.status === "linked").length,
    ignored: reports.filter((r) => r.status === "ignored").length,
    unknown: reports.filter((r) => r.status === "unknown").length,
    changes: reports.reduce((a, r) => a + r.changes.length, 0),
    warnings: reports.reduce((a, r) => a + r.warnings.length, 0),
  };
  if (apply) await db.insert(auditLog).values({ userId: user.id, action: "importacao_processos_nos", details: `${summary.processes} processos · ${summary.linked} ligados · ${summary.changes} mudanças · ${summary.ignored} sem venda no CRM` });
  // Só os processos ligados (ou com problema) aparecem em detalhe; os ignorados contam-se.
  return { applied: apply, summary, processes: reports.filter((r) => r.status !== "ignored") };
}

