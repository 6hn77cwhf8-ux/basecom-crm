import { and, eq, inArray, isNull } from "drizzle-orm";
import { atLisbon, cycleForDate, DEFAULT_PENDENCY_TYPES, nosInstallSlot, LINE_STATE_LABEL, lisbonDay, parseNosProcesses, pendencyDueDate, planNosProcess, type LineState, type NosProcess, type PlanLine, type PlanStep } from "@basecom/shared";
import type { Db } from "../db/client.js";
import { auditLog, backofficeFeedback, companies, pendencies, tasks, saleLineEvents, saleLines, sales } from "../db/schema.js";
import { AuthError, type PublicUser } from "../auth/service.js";
import { getSetting } from "../settings.js";
import { readWorkbook } from "../imports/excel.js";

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
  const cols = { id: saleLines.id, state: saleLines.state, nosComment: saleLines.nosComment, kind: saleLines.kind, productName: saleLines.productName, option: saleLines.option, quantity: saleLines.quantity, nosProcess: saleLines.nosProcess, companyId: sales.companyId, ownerId: sales.ownerId };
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
  const { processes } = parseNosProcesses(sheet.headers, sheet.rows);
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
    const open = await db.select({ id: pendencies.id, lineId: pendencies.lineId, typeId: pendencies.typeId, detail: pendencies.detail }).from(pendencies)
      .where(and(inArray(pendencies.lineId, lines.map((l) => l.id)), eq(pendencies.status, "open")));
    const plan: PlanLine[] = lines.map((l) => ({
      id: l.id, state: l.state as LineState,
      openNos: open.filter((o) => o.lineId === l.id && o.typeId.startsWith("nos_")),
      openOther: open.filter((o) => o.lineId === l.id && !o.typeId.startsWith("nos_")).length,
    }));
    const steps = planNosProcess(p, plan);
    const byId = new Map(lines.map((l) => [l.id, l]));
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
    const newComment = comment ? lines.filter((l) => (l.nosComment ?? "") !== comment) : [];
    if (newComment.length) rep.changes.push(`Comentário novo da NOS: ${comment}`);
    // 15/12/2026 (Leonardo): o agendamento da instalação vai para a Agenda do comercial (cor própria), uma tarefa por processo.
    const slot = comment ? nosInstallSlot(comment, today) : null;
    const slotLine = lines.find((l) => l.state === "sold" || l.state === "activating");
    const slotAt = slot ? atLisbon(Number(slot.date.slice(0, 4)), Number(slot.date.slice(5, 7)), Number(slot.date.slice(8, 10)), slot.from) : null;
    const slotText = slot ? `Instalação NOS ${pt(slot.date)} ${slot.from.replace(":00", "h")}-${slot.to.replace(":00", "h")} · processo ${p.process}` : "";
    const oldSlot = slot && slotLine ? (await db.select().from(tasks).where(and(eq(tasks.companyId, slotLine.companyId), eq(tasks.origin, "nos_install"), eq(tasks.status, "open")))).find((t) => t.description?.includes(`processo ${p.process}`)) : undefined;
    const slotChange = slot && slotLine && (!oldSlot || oldSlot.dueAt.getTime() !== slotAt!.getTime());
    if (slotChange) rep.changes.push(`${oldSlot ? "Instalação reagendada na Agenda" : "Instalação na Agenda"}: ${slotText.split(" · ")[0]!.replace("Instalação NOS ", "")}`);
    if (!apply) continue;

    await db.transaction(async (tx) => {
      const now = new Date();
      // Liga as linhas ao processo (as importações seguintes já as encontram pelo número).
      await tx.update(saleLines).set({ nosProcess: p.process }).where(and(inArray(saleLines.id, lines.map((l) => l.id)), isNull(saleLines.nosProcess)));
      if (newComment.length) {
        await tx.update(saleLines).set({ nosComment: comment }).where(inArray(saleLines.id, newComment.map((l) => l.id)));
        for (const l of newComment)
          await tx.insert(backofficeFeedback).values({ lineId: l.id, companyId: l.companyId, process: p.process, kind: "comment", userId: user.id, text: `${p.stateText}: ${comment}` });
      }
      if (slotChange) {
        if (oldSlot) await tx.update(tasks).set({ dueAt: slotAt!, description: slotText }).where(eq(tasks.id, oldSlot.id));
        else await tx.insert(tasks).values({ companyId: slotLine!.companyId, type: "Instalação NOS", assignedTo: slotLine!.ownerId, dueAt: slotAt!, description: slotText, origin: "nos_install", createdBy: user.id });
        await tx.insert(backofficeFeedback).values({ lineId: slotLine!.id, companyId: slotLine!.companyId, process: p.process, kind: "comment", userId: user.id, text: `${oldSlot ? "Instalação reagendada" : "Instalação agendada"} na Agenda: ${slotText.split(" · ")[0]!.replace("Instalação NOS ", "")}` });
      }
      const state = new Map(lines.map((l) => [l.id, l.state]));
      for (const s of steps) {
        if (s.do === "state") {
          const l = byId.get(s.lineId)!;
          const from = state.get(l.id)!;
          if (s.to === "active" && s.activatedOn! > today) { rep.warnings.push(`${lineText(l)}: data de conclusão no futuro, não ativada.`); continue; }
          await tx.update(saleLines).set({
            state: s.to, updatedAt: now,
            ...(s.to === "activating" ? { submittedAt: now } : {}),
            ...(s.to === "active" ? { activatedOn: s.activatedOn!, cycle: cycleForDate(new Date(`${s.activatedOn}T12:00:00Z`)).label } : {}),
          }).where(eq(saleLines.id, l.id));
          state.set(l.id, s.to);
          await tx.insert(saleLineEvents).values({ lineId: l.id, fromState: from, toState: s.to, note: `Importação NOS · processo ${p.process}`, userId: user.id });
          await tx.insert(backofficeFeedback).values({ lineId: l.id, companyId: l.companyId, process: p.process, kind: "state", userId: user.id, text: `${LINE_STATE_LABEL[from as LineState]} → ${LINE_STATE_LABEL[s.to]}${s.activatedOn ? ` a ${pt(s.activatedOn)}` : ""}` });
        } else if (s.do === "openPendency") {
          const l = byId.get(s.lineId)!;
          const type = cfg.pendencyTypes.find((t) => t.id === s.typeId) ?? DEFAULT_PENDENCY_TYPES.find((t) => t.id === s.typeId)!;
          await tx.insert(pendencies).values({ lineId: l.id, companyId: l.companyId, ownerId: l.ownerId, typeId: type.id, typeLabel: type.label, detail: s.detail, openedOn: today, dueOn: pendencyDueDate(type, today, cfg.exteriors, undefined, holidays), createdBy: user.id });
          await tx.insert(backofficeFeedback).values({ lineId: l.id, companyId: l.companyId, process: p.process, kind: "pendency_open", userId: user.id, text: `Pendência aberta: ${type.label} · ${s.detail}` });
        } else if (s.do === "updatePendency") {
          await tx.update(pendencies).set({ detail: s.detail }).where(eq(pendencies.id, s.pendencyId));
        } else if (s.do === "resolvePendency") {
          const l = pendLine.get(s.pendencyId)!;
          await tx.update(pendencies).set({ status: "resolved", resolution: s.resolution, resolvedAt: now, resolvedBy: user.id }).where(eq(pendencies.id, s.pendencyId));
          await tx.insert(backofficeFeedback).values({ lineId: l.id, companyId: l.companyId, process: p.process, kind: "pendency_resolved", userId: user.id, text: `Pendência resolvida · ${s.resolution}` });
        }
      }
    });
  }

  const summary = {
    processes: processes.length,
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

