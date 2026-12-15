import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { formatPhone } from "@basecom/shared";
import { saleTypesError } from "@basecom/shared";
import { api, type Catalogs, type FieldMeeting, type FieldSalesList, type MeetingRow, type NifLookup, type Opportunity, type User } from "../api";
import { Modal } from "./Wallet";
import { OpField, SaleTypesPicker, typesToNumbers, type TypesDraft } from "./ClientWork";
import { Lose, Win } from "./Opportunities";
import { FollowUpDialog } from "./FollowUp";
import { btn, btnDark, c, ErrorText, Field, input, nameCase, PageHeader, segItem, segWrap } from "../ui";
import { DatePicker } from "./DatePicker";

/**
 * Marcações (10/12/2026, parecido com o calendário de marcações da NOS): calendário Mês / Semana / Dia / Lista com
 * as reuniões, cor por estado; «Nova marcação» abre o formulário: escreve-se o NIF e vêm os dados da empresa (tudo
 * pode ser mudado); duplo clique num número ou num decisor da empresa põe-no no campo.
 * Cada um vê as suas (as que marcou e as que são dele); o Chefe de Equipa a equipa; o Administrador todas.
 */
type View = "month" | "week" | "day" | "list";
const DAY = 86400_000;
const WEEKDAYS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const startOfWeek = (d: Date) => { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const hm = (iso: string) => new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
const pad = (n: number) => String(n).padStart(2, "0");
const localInput = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** Cor por estado (pela palavra; os estados novos das Configurações ficam em cinzento-azulado). */
export function statusTone(s: string) {
  const k = s.toLowerCase();
  if (k.startsWith("pré") || k.startsWith("pre")) return { bar: "#64748B", bg: "rgba(100,116,139,0.16)" };
  if (k.startsWith("agendad")) return { bar: "#2563EB", bg: "rgba(37,99,235,0.14)" };
  if (k.startsWith("não") || k.startsWith("nao")) return { bar: "#DC2626", bg: "rgba(220,38,38,0.13)" };
  if (k.startsWith("reagend")) return { bar: "#EA580C", bg: "rgba(234,88,12,0.14)" };
  if (k.startsWith("cancel")) return { bar: "#9CA3AF", bg: "rgba(156,163,175,0.16)", strike: true };
  if (k.startsWith("realiz")) return { bar: "#16A34A", bg: "rgba(22,163,74,0.14)" };
  return { bar: "#7C3AED", bg: "rgba(124,58,237,0.13)" };
}

export function Meetings({ onOpenCompany }: { me?: User; onOpenCompany: (id: string) => void }) {
  const [view, setView] = useState<View>(() => { try { return (localStorage.getItem("bc_meet_view") as View) || "week"; } catch { return "week"; } });
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [rows, setRows] = useState<MeetingRow[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [form, setForm] = useState<{ row?: MeetingRow; at?: string } | null>(null);
  const [card, setCard] = useState<MeetingRow | null>(null);
  // 14/12/2026: arrastar uma reunião para outro dia/hora = reagendar (pede o feedback, como no cartão).
  const [move, setMove] = useState<{ row: MeetingRow; at: Date } | null>(null);
  const onMove = (id: string, at: Date) => { const row = rows.find((r) => r.id === id); if (row && at.getTime() !== new Date(row.at).getTime()) setMove({ row, at }); };
  const [reload, setReload] = useState(0);
  useEffect(() => { try { localStorage.setItem("bc_meet_view", view); } catch { /* sem armazenamento */ } }, [view]);

  const range = useMemo(() => {
    if (view === "day") return [anchor, addDays(anchor, 1)] as const;
    if (view === "week") { const s = startOfWeek(anchor); return [s, addDays(s, 7)] as const; }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const s = startOfWeek(first);
    return [s, addDays(s, 42)] as const;
  }, [view, anchor]);
  useEffect(() => {
    api.meetings(range[0].toISOString(), range[1].toISOString()).then((r) => { setRows(r.meetings); setStatuses(r.statuses); }).catch((e) => setError(e.message));
  }, [range[0].getTime(), range[1].getTime(), reload]);

  const step = (n: number) => setAnchor((a) => (view === "day" ? addDays(a, n) : view === "week" ? addDays(a, 7 * n) : new Date(a.getFullYear(), a.getMonth() + n, 1)));
  const title = view === "day" ? anchor.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : view === "week" ? `${range[0].toLocaleDateString("pt-PT", { day: "numeric" })} – ${addDays(range[1], -1).toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" })}`
    : anchor.toLocaleDateString("pt-PT", { month: "long", year: "numeric" });
  const shown = view === "list" || view === "month" ? rows.filter((r) => new Date(r.at).getMonth() === anchor.getMonth()) : rows;
  // 14/12/2026: clicar numa marcação abre o cartão do seguimento (Proposta · Ganha · Perdida · Reagendar); «Editar dados» abre o formulário.
  const open = (row: MeetingRow) => setCard(row);

  return (
    <>
      <PageHeader eyebrow="Reuniões" title="Marcações" actions={<button style={btnDark} onClick={() => setForm({})}>+ Nova marcação</button>} />
      <ErrorText>{error}</ErrorText>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button style={{ ...btn, height: 34, width: 36, padding: 0 }} aria-label="Anterior" onClick={() => step(-1)}>‹</button>
        <button style={{ ...btn, height: 34, width: 36, padding: 0 }} aria-label="Seguinte" onClick={() => step(1)}>›</button>
        <button style={{ ...btn, height: 34 }} onClick={() => setAnchor(startOfDay(new Date()))}>Hoje</button>
        <b style={{ fontSize: 19, textTransform: "capitalize", marginLeft: 6 }}>{title}</b>
        <span style={{ flex: 1 }} />
        <div style={segWrap} role="radiogroup" aria-label="Vista">
          {([["month", "Mês"], ["week", "Semana"], ["day", "Dia"], ["list", "Lista"]] as const).map(([k, l]) => <button key={k} role="radio" aria-checked={view === k} style={segItem(view === k)} onClick={() => setView(k)}>{l}</button>)}
        </div>
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12.5, color: c.muted }}>
        {statuses.map((s) => { const t = statusTone(s); return <span key={s} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: t.bar }} />{s} <b style={{ color: c.ink }}>{shown.filter((r) => r.status === s).length}</b></span>; })}
      </div>
      {view === "month" && <MonthGrid anchor={anchor} start={range[0]} rows={rows} onOpen={open} onNew={(d) => setForm({ at: localInput(new Date(d.getTime() + 10 * 3600_000).toISOString()) })} onDay={(d) => { setAnchor(d); setView("day"); }} onMove={onMove} />}
      {(view === "week" || view === "day") && <TimeGrid days={view === "day" ? [anchor] : Array.from({ length: 6 }, (_, i) => addDays(range[0], i))} rows={rows} onOpen={open} onNew={(d) => setForm({ at: localInput(d.toISOString()) })} onMove={onMove} />}
      {view === "list" && <List rows={shown} onOpen={open} onOpenCompany={onOpenCompany} />}
      {card && <MeetingCard row={card} onClose={() => setCard(null)} onEdit={() => { setForm({ row: card }); setCard(null); }} onChanged={() => { setCard(null); setReload((x) => x + 1); }} onOpenCompany={onOpenCompany} />}
      {move && <RescheduleDialog row={move.row} initialAt={localInput(move.at.toISOString())} onClose={() => setMove(null)} onDone={() => { setMove(null); setReload((x) => x + 1); }} />}
      {form && <MeetingForm row={form.row} at={form.at} statuses={statuses} onClose={() => setForm(null)} onSaved={() => { setForm(null); setReload((x) => x + 1); }} onOpenCompany={onOpenCompany} />}
    </>
  );
}

const OUTCOME = { proposal: { label: "Proposta", color: "#2563EB" }, won: { label: "Ganha", color: "#16A34A" }, lost: { label: "Perdida", color: "#DC2626" } } as const;

/**
 * Cartão da reunião (14/12/2026 — o Leonardo: «o cartão do agendamento tem de ser o seguimento da reunião»; «o normal de uma
 * chamada: Proposta, Ganha, Perdida, Reagendar»). As reuniões ficam aqui; as tarefas na Agenda.
 */
function MeetingCard({ row, onClose, onEdit, onChanged, onOpenCompany }: { row: MeetingRow; onClose: () => void; onEdit: () => void; onChanged: () => void; onOpenCompany: (id: string) => void }) {
  const [step, setStep] = useState<null | "proposal" | "won" | "lost" | "reschedule" | "follow">(null);
  const [opp, setOpp] = useState<Opportunity | null>(null);
  const [cat, setCat] = useState<Catalogs | null>(null);
  const [err, setErr] = useState("");
  const t = statusTone(row.status);
  const cancelled = /^cancel/i.test(row.status);
  const closed = row.outcome === "won" || row.outcome === "lost";
  const go = (s: "won" | "lost") => {
    setErr("");
    Promise.all([api.meetingOpportunity(row.id), s === "lost" ? api.catalogs() : Promise.resolve(null)])
      .then(([o, k]) => { setOpp(o); setCat(k); setStep(s); }).catch((e) => setErr(e.message));
  };
  const line = (k: string, v: React.ReactNode) => v ? <div style={{ display: "grid", gridTemplateColumns: "130px 1fr", gap: 10, fontSize: 14, padding: "6px 0", borderTop: `1px solid ${c.line}` }}><span style={{ color: c.muted }}>{k}</span><span>{v}</span></div> : null;
  const when = new Date(row.at).toLocaleString("pt-PT", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  if (step === "won" && opp) return <Win o={opp} onClose={() => setStep(null)} onDone={onChanged} submit={(st, op, l2b, sv) => api.meetingWin(row.id, st, op, l2b, sv)} />;
  if (step === "lost" && opp && cat) return <Lose o={opp} reasons={cat.catalogs.reasons.filter((r) => r.active)} nn={opp.nn} title={`Perdida · ${nameCase(row.companyName)}`} onClose={() => setStep(null)} onDone={onChanged}
    submit={(r, cm, x, l) => api.meetingLose(row.id, r, cm, x, l)} />;
  if (step === "proposal") return <ProposalDialog row={row} onClose={() => setStep(null)} onDone={onChanged} />;
  if (step === "follow") return <FollowUpDialog companyId={row.companyId} company={nameCase(row.companyName)} opportunityId={opp?.id || undefined} onClose={() => setStep(null)} onDone={onChanged} />;
  if (step === "reschedule") return <RescheduleDialog row={row} onClose={() => setStep(null)} onDone={onChanged} />;
  return (
    <Modal title={nameCase(row.companyName)} onClose={onClose} width={620}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ padding: "3px 10px", borderRadius: 999, background: t.bg, borderLeft: `3px solid ${t.bar}`, fontWeight: 700, fontSize: 12.5 }}>{row.status}</span>
          <span style={{ fontSize: 13, color: c.muted }}>{row.mode === "meeting" ? "Reunião" : "Pedido para ligar"} · {row.kind} · NIF {row.nif}</span>
          {row.outcome && <span style={{ marginLeft: "auto", padding: "3px 10px", borderRadius: 999, fontWeight: 700, fontSize: 12.5, color: "#fff", background: OUTCOME[row.outcome].color }}>{OUTCOME[row.outcome].label}</span>}
        </div>
        <div>
          {line("Data", <b style={{ textTransform: "capitalize" }}>{when}</b>)}
          {line("Decisor", row.decisor)}
          {line("Contacto", formatPhone(row.phone))}
          {line("Morada", [row.address, [row.postalCode, row.municipality].filter(Boolean).join(" ")].filter(Boolean).join(", "))}
          {line("Gestor Comercial", row.assignedName)}
          {line("Marcada por", `${row.bookedName} a ${new Date(row.createdAt).toLocaleDateString("pt-PT")}`)}
          {line("Observações", row.notes)}
          {row.outcome && line("Seguimento", <span><b>{OUTCOME[row.outcome].label}</b>{row.outcomeNote ? ` · ${row.outcomeNote}` : ""}{row.outcomeAt ? <span style={{ color: c.muted }}> · {new Date(row.outcomeAt).toLocaleDateString("pt-PT")}</span> : null}</span>)}
        </div>
        {!cancelled && !closed && (
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 }}>Seguimento da reunião</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0,1fr))", gap: 8 }}>
              <button style={{ ...btn, height: 44, fontWeight: 700 }} onClick={() => setStep("proposal")}>Proposta</button>
              <button style={{ ...btn, height: 44, fontWeight: 700, color: c.ok }} onClick={() => go("won")}>Ganha</button>
              <button style={{ ...btn, height: 44, fontWeight: 700, color: c.danger }} onClick={() => go("lost")}>Perdida</button>
              <button style={{ ...btn, height: 44, fontWeight: 700 }} onClick={() => setStep("reschedule")}>Reagendar</button>
              <button style={{ ...btn, height: 44, fontWeight: 700 }} onClick={() => { setErr(""); api.meetingOpportunity(row.id).then((o) => { setOpp(o); setStep("follow"); }).catch((e) => setErr(e.message)); }}>Follow-up</button>
            </div>
          </div>
        )}
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button style={btn} onClick={() => onOpenCompany(row.companyId)}>Ver ficha</button>
          <button style={btn} onClick={onEdit}>Editar dados</button>
          <button style={btnDark} onClick={onClose}>Fechar</button>
        </div>
      </div>
    </Modal>
  );
}

/** Proposta: OP (7 algarismos) e valores ponderados por tipo, como no resultado de uma chamada. */
function ProposalDialog({ row, onClose, onDone }: { row: MeetingRow; onClose: () => void; onDone: () => void }) {
  const [op, setOp] = useState("");
  const [types, setTypes] = useState<TypesDraft>({} as TypesDraft);
  const [note, setNote] = useState("");
  // 15/12/2026: se a empresa já tem oportunidade com OP e valores, a proposta vem preenchida (pode corrigir-se).
  useEffect(() => {
    api.meetingOpportunity(row.id).then((o) => {
      if (o.nosOp) setOp((x) => x || o.nosOp!);
      if (o.saleTypes) setTypes((t) => (Object.keys(t).length ? t : Object.fromEntries(Object.entries(o.saleTypes!).map(([k, v]) => [k, Number(v).toFixed(2).replace(".", ",")])) as TypesDraft));
    }).catch(() => undefined);
  }, [row.id]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const nums = typesToNumbers(types);
  const typesErr = saleTypesError(nums);
  const ready = op.length === 7 && !typesErr;
  return (
    <Modal title={`Proposta · ${nameCase(row.companyName)}`} onClose={onClose} width={600}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <OpField value={op} onChange={setOp} autoFocus />
        <SaleTypesPicker types={types} setTypes={setTypes} walletKind={row.kind === "FC" ? "FC" : "NC"} weighted />
        <Field label="Nota"><input style={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: enviada por email ao decisor" /></Field>
        <span style={{ fontSize: 12.5, color: c.muted }}>A oportunidade da empresa passa a «Proposta enviada» (é criada se ainda não houver) e a reunião fica com o seguimento «Proposta».</span>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={!ready || busy} onClick={() => { setBusy(true); setErr(""); api.meetingProposal(row.id, { nosOp: op, saleTypes: nums, note: note.trim() || undefined }).then(onDone).catch((e) => setErr(e.message)).finally(() => setBusy(false)); }}>Guardar proposta</button>
        </div>
      </div>
    </Modal>
  );
}

/** Reagendar: nova data e hora e feedback obrigatório (fica no histórico da empresa). */
function RescheduleDialog({ row, initialAt, onClose, onDone }: { row: MeetingRow; initialAt?: string; onClose: () => void; onDone: () => void }) {
  const [at, setAt] = useState(initialAt ?? localInput(row.at));
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = !!at && new Date(at) > new Date() && note.trim().length >= 5;
  return (
    <Modal title={`Reagendar · ${nameCase(row.companyName)}`} onClose={onClose} width={520}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="Nova data e hora"><DatePicker withTime value={at} onChange={setAt} width={250} ariaLabel="Nova data e hora" /></Field>
        <Field label="Feedback (obrigatório)"><textarea style={{ ...input, height: 72, padding: 10, resize: "vertical", fontFamily: "inherit" }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: o decisor pediu para passar para a semana seguinte" /></Field>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={!ready || busy} onClick={() => { setBusy(true); setErr(""); api.meetingReschedule(row.id, new Date(at).toISOString(), note.trim()).then(onDone).catch((e) => setErr(e.message)).finally(() => setBusy(false)); }}>Reagendar</button>
        </div>
      </div>
    </Modal>
  );
}

function Chip({ r, onOpen, compact }: { r: MeetingRow; onOpen: (r: MeetingRow) => void; compact?: boolean }) {
  const t = statusTone(r.status);
  return (
    <button draggable={!/^cancel/i.test(r.status) && r.outcome !== "won" && r.outcome !== "lost"} onDragStart={(e) => { e.dataTransfer.setData("text/meeting", r.id); e.dataTransfer.effectAllowed = "move"; }}
      onClick={(e) => { e.stopPropagation(); onOpen(r); }} title={`${hm(r.at)} · ${r.companyName} · ${r.status}${r.outcome ? ` · ${OUTCOME[r.outcome].label}` : ""} · ${r.assignedName}`}
      style={{ display: "block", width: "100%", textAlign: "left", border: 0, borderLeft: `3px solid ${t.bar}`, background: t.bg, borderRadius: 6, padding: compact ? "2px 6px" : "4px 7px", cursor: "pointer", fontFamily: "inherit", color: c.ink, fontSize: 12, lineHeight: "16px", overflow: "hidden", whiteSpace: compact ? "nowrap" : "normal", textOverflow: "ellipsis", textDecoration: t.strike ? "line-through" : undefined }}>
      <b>{hm(r.at)}</b> {r.mode === "call" ? "☎ " : ""}{nameCase(r.companyName)}{r.outcome && <b style={{ color: OUTCOME[r.outcome].color }}> · {OUTCOME[r.outcome].label}</b>}{!compact && <span style={{ color: c.muted }}> · {r.decisor} · {r.assignedName}</span>}
    </button>
  );
}

function MonthGrid({ anchor, start, rows, onOpen, onNew, onDay, onMove }: { anchor: Date; start: Date; rows: MeetingRow[]; onOpen: (r: MeetingRow) => void; onNew: (d: Date) => void; onDay: (d: Date) => void; onMove: (id: string, at: Date) => void }) {
  const today = new Date();
  return (
    <div style={{ border: `1px solid ${c.line}`, borderRadius: 14, overflow: "hidden", background: c.card }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0,1fr))", background: c.sunken }}>
        {WEEKDAYS.map((w) => <div key={w} style={{ padding: "6px 8px", fontSize: 12, fontWeight: 700, color: c.muted }}>{w}</div>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0,1fr))", gridAutoRows: "minmax(108px, auto)" }}>
        {Array.from({ length: 42 }, (_, i) => addDays(start, i)).map((d) => {
          const list = rows.filter((r) => sameDay(new Date(r.at), d));
          const other = d.getMonth() !== anchor.getMonth();
          return (
            <div key={d.toISOString()} onClick={() => onNew(d)}
              onDragOver={(e) => { if (e.dataTransfer.types.includes("text/meeting")) e.preventDefault(); }}
              onDrop={(e) => { const id = e.dataTransfer.getData("text/meeting"); const r = rows.find((x) => x.id === id); if (!r) return; e.preventDefault(); const t = new Date(r.at); const at = new Date(d); at.setHours(t.getHours(), t.getMinutes(), 0, 0); onMove(id, at); }}
              style={{ borderTop: `1px solid ${c.line}`, borderLeft: `1px solid ${c.line}`, padding: 5, display: "flex", flexDirection: "column", gap: 3, cursor: "pointer", background: sameDay(d, today) ? c.brandSoft : undefined, opacity: other ? 0.45 : 1, minWidth: 0 }}>
              <button onClick={(e) => { e.stopPropagation(); onDay(d); }} style={{ alignSelf: "flex-end", border: 0, background: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, color: c.ink, padding: 0 }}>{d.getDate()}</button>
              {list.slice(0, 4).map((r) => <Chip key={r.id} r={r} onOpen={onOpen} compact />)}
              {list.length > 4 && <button onClick={(e) => { e.stopPropagation(); onDay(d); }} style={{ border: 0, background: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 12, color: c.accent, fontWeight: 700, textAlign: "left", padding: 0 }}>+{list.length - 4} mais</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const FIRST = 8, LAST = 21, HOUR = 56;
function TimeGrid({ days, rows, onOpen, onNew, onMove }: { days: Date[]; rows: MeetingRow[]; onOpen: (r: MeetingRow) => void; onNew: (d: Date) => void; onMove: (id: string, at: Date) => void }) {
  const slot = (d: Date, el: HTMLElement, clientY: number) => { const mins = Math.max(0, Math.floor(((clientY - el.getBoundingClientRect().top) / HOUR) * 2) * 30); const at = new Date(d); at.setHours(FIRST, mins, 0, 0); return at; };
  const today = new Date();
  return (
    <div style={{ border: `1px solid ${c.line}`, borderRadius: 14, overflow: "auto", background: c.card, maxHeight: "calc(100dvh - 300px)" }}>
      <div style={{ display: "grid", gridTemplateColumns: `52px repeat(${days.length}, minmax(0,1fr))`, position: "sticky", top: 0, background: c.sunken, zIndex: 2 }}>
        <span />
        {days.map((d) => <div key={d.toISOString()} style={{ padding: "6px 8px", fontSize: 12.5, fontWeight: 700, color: sameDay(d, today) ? c.accent : c.muted, borderLeft: `1px solid ${c.line}` }}>{d.toLocaleDateString("pt-PT", { weekday: "short", day: "2-digit", month: "2-digit" })}</div>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `52px repeat(${days.length}, minmax(0,1fr))`, position: "relative" }}>
        <div>{Array.from({ length: LAST - FIRST }, (_, i) => <div key={i} style={{ height: HOUR, fontSize: 11.5, color: c.muted, textAlign: "right", paddingRight: 6, boxSizing: "border-box", borderTop: `1px solid ${c.line}` }}>{pad(FIRST + i)}:00</div>)}</div>
        {days.map((d) => (
          <div key={d.toISOString()} style={{ position: "relative", borderLeft: `1px solid ${c.line}`, background: sameDay(d, today) ? c.brandSoft : undefined }}
            onClick={(e) => onNew(slot(d, e.currentTarget, e.clientY))}
            onDragOver={(e) => { if (e.dataTransfer.types.includes("text/meeting")) e.preventDefault(); }}
            onDrop={(e) => { const id = e.dataTransfer.getData("text/meeting"); if (!id) return; e.preventDefault(); onMove(id, slot(d, e.currentTarget, e.clientY)); }}>
            {Array.from({ length: LAST - FIRST }, (_, i) => <div key={i} style={{ height: HOUR, borderTop: `1px solid ${c.line}`, boxSizing: "border-box" }} />)}
            {rows.filter((r) => sameDay(new Date(r.at), d)).map((r, i, all) => {
              const t = new Date(r.at); const top = ((t.getHours() - FIRST) * 60 + t.getMinutes()) / 60 * HOUR;
              const clash = all.filter((x) => Math.abs(new Date(x.at).getTime() - t.getTime()) < 50 * 60_000);
              const k = clash.indexOf(r);
              return <div key={r.id} style={{ position: "absolute", top: Math.max(0, top), left: `${(k / clash.length) * 100}%`, width: `${100 / clash.length}%`, padding: "0 2px", boxSizing: "border-box", height: HOUR * 50 / 60 }}><Chip r={r} onOpen={onOpen} /></div>;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function List({ rows, onOpen, onOpenCompany }: { rows: MeetingRow[]; onOpen: (r: MeetingRow) => void; onOpenCompany: (id: string) => void }) {
  const th = { textAlign: "left" as const, padding: "8px 10px", fontSize: 12, color: c.muted, fontWeight: 600 };
  const td = { padding: "8px 10px", borderTop: `1px solid ${c.line}`, fontSize: 13 };
  if (!rows.length) return <p style={{ margin: 0, padding: 24, textAlign: "center", color: c.muted, background: c.card, borderRadius: 14 }}>Sem marcações neste mês.</p>;
  return (
    <div style={{ background: c.card, border: `1px solid ${c.line}`, borderRadius: 14, overflow: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr style={{ background: c.sunken }}>{["Data", "Empresa", "Decisor", "Contacto", "Concelho", "Estado", "Comercial", "Marcada por"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => { const t = statusTone(r.status); return (
          <tr key={r.id} onClick={() => onOpen(r)} style={{ cursor: "pointer" }}>
            <td style={{ ...td, whiteSpace: "nowrap" }}>{new Date(r.at).toLocaleDateString("pt-PT", { weekday: "short", day: "2-digit", month: "2-digit" })} {hm(r.at)}</td>
            <td style={td}><button onClick={(e) => { e.stopPropagation(); onOpenCompany(r.companyId); }} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontWeight: 600, fontSize: 13, color: c.ink, textAlign: "left" }}>{nameCase(r.companyName)}</button></td>
            <td style={td}>{r.decisor}</td><td style={{ ...td, whiteSpace: "nowrap" }}>{formatPhone(r.phone)}</td><td style={td}>{r.municipality ?? "—"}</td>
            <td style={td}><span style={{ padding: "2px 8px", borderRadius: 999, background: t.bg, color: c.ink, fontWeight: 600, fontSize: 12, borderLeft: `3px solid ${t.bar}` }}>{r.status}</span></td>
            <td style={td}>{r.assignedName}</td><td style={td}>{r.bookedName}</td>
          </tr>); })}</tbody>
      </table>
    </div>
  );
}

type Draft = { nif: string; companyId: string; companyName: string; decisor: string; phone: string; address: string; postalCode: string; municipality: string; at: string; mode: "meeting" | "call"; kind: "NC" | "NN" | "FC" | ""; status: string; userId: string; note: string };
const blank = (at = ""): Draft => ({ nif: "", companyId: "", companyName: "", decisor: "", phone: "", address: "", postalCode: "", municipality: "", at, mode: "meeting", kind: "", status: "", userId: "", note: "" });
const fromRow = (r: MeetingRow): Draft => ({ nif: r.nif, companyId: r.companyId, companyName: r.companyName, decisor: r.decisor, phone: r.phone, address: r.address, postalCode: r.postalCode ?? "", municipality: r.municipality ?? "", at: localInput(r.at), mode: r.mode, kind: r.kind, status: r.status, userId: r.assignedTo, note: r.notes ?? "" });
export const draftToMeeting = (d: Draft): FieldMeeting => ({ mode: d.mode, at: new Date(d.at).toISOString(), status: d.status || undefined, kind: (d.kind || "NN") as "NC" | "NN" | "FC", companyName: d.companyName.trim() || undefined,
  decisor: d.decisor.trim(), phone: d.phone.trim(), address: d.address.trim(), postalCode: d.postalCode.trim() || undefined, municipality: d.municipality.trim() || undefined, note: d.note.trim() || undefined, userId: d.userId || undefined });

/**
 * Formulário da marcação (nova ou editar). Com «onDraft» (resultado da chamada), não grava: devolve os dados para o
 * resultado ser guardado como sempre.
 */
export function MeetingForm({ row, at, companyId, phone, decisor, callId, statuses: given, title, onClose, onSaved, onDraft, onOpenCompany }: {
  row?: MeetingRow; at?: string; companyId?: string; phone?: string; decisor?: string; callId?: string; statuses?: string[]; title?: string;
  onClose: () => void; onSaved?: (summary: string) => void; onDraft?: (m: FieldMeeting) => void; onOpenCompany?: (id: string) => void;
}) {
  const [d, setD] = useState<Draft>(row ? fromRow(row) : { ...blank(at), phone: phone ?? "", decisor: decisor ?? "" });
  const [info, setInfo] = useState<NifLookup | null>(null);
  const [field, setField] = useState<FieldSalesList | null>(null);
  const [statuses, setStatuses] = useState<string[]>(given ?? []);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((o) => ({ ...o, [k]: v }));
  useEffect(() => { if (!given?.length) api.meetings(new Date().toISOString(), new Date().toISOString()).then((r) => setStatuses(r.statuses)).catch(() => undefined); }, []);
  useEffect(() => { setD((o) => (o.status || !statuses.length ? o : { ...o, status: statuses[0]! })); }, [statuses]);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }; window.addEventListener("keydown", esc, true); return () => window.removeEventListener("keydown", esc, true); }, [onClose]);

  /** NIF com 9 algarismos: vêm os dados da empresa (só preenche o que estiver vazio, exceto ao mudar de empresa). */
  const lookup = (nif: string, fresh: boolean) => api.meetingNif(nif).then((r) => {
    setInfo(r);
    if (!r.found) { if (r.field) setField(r.field); setD((o) => ({ ...o, companyId: "", userId: o.userId || r.field?.suggestedId || "" })); return; }
    setField(r.field);
    const co = r.company;
    const keep = (cur: string, v: string | null | undefined) => (fresh ? v ?? "" : cur || v || "");
    setD((o) => ({ ...o, companyId: co.id, companyName: keep(o.companyName, co.name), address: keep(o.address, co.address), postalCode: keep(o.postalCode, co.postalCode), municipality: keep(o.municipality, co.municipality),
      decisor: keep(o.decisor, r.decisors[0]), phone: keep(o.phone, r.phones[0] ? formatPhone(r.phones[0].value) : ""), kind: (fresh || !o.kind ? co.kind : o.kind), userId: o.userId || r.field.suggestedId || "" }));
  }).catch((e) => setErr(e.message));
  useEffect(() => {
    if (row) { lookup(row.nif, false); return; }
    if (companyId) api.company(companyId).then((x) => { setD((o) => ({ ...o, nif: x.company.nif })); lookup(x.company.nif, false); }).catch((e) => setErr(e.message));
  }, []);
  const onNif = (v: string) => { const n = v.replace(/\D/g, "").slice(0, 9); set("nif", n); setInfo(null); if (n.length === 9) lookup(n, true); };

  // 14/12/2026: NIF válido que ainda não está no CRM — ao guardar, a empresa é criada com os dados do formulário.
  const isNew = !!info && !info.found && !!info.nifValid && !row;
  const ready = (!!d.companyId || (isNew && d.companyName.trim().length >= 2)) && !!d.at && !!d.decisor.trim() && !!d.phone.trim() && !!d.address.trim() && !!d.kind && !!d.status && (!!d.userId || !!field?.suggestedId);
  async function save() {
    setBusy(true); setErr("");
    try {
      const m = draftToMeeting(d);
      if (onDraft) { if (new Date(d.at) <= new Date()) throw new Error("A data e a hora têm de ser no futuro."); onDraft(m); return; }
      if (row) { await api.updateMeeting(row.id, m); onSaved?.("Marcação guardada."); }
      else { const r = await api.createMeeting(d.companyId ? { ...m, companyId: d.companyId } : { ...m, nif: d.nif }, callId); onSaved?.(r.summary); }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const box = input;
  const pick = (label: string, items: string[], onPick: (v: string) => void) => items.length > 0 && (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 4 }}>
      <span style={{ fontSize: 11.5, color: c.muted }}>{label} (duplo clique):</span>
      {items.map((v) => <button key={v} type="button" onDoubleClick={() => onPick(v)} title="Duplo clique para usar" style={{ border: `1px solid ${c.line}`, background: c.fill, borderRadius: 999, padding: "2px 10px", fontSize: 12.5, cursor: "pointer", fontFamily: "inherit", color: c.ink, userSelect: "none" }}>{v}</button>)}
    </div>
  );
  const phones = info?.found ? info.phones.map((p) => formatPhone(p.value) + (p.person ? ` · ${p.person}` : "")) : [];

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title ?? "Marcação"} onClick={onClose} onMouseDown={(e) => e.stopPropagation()} style={{ position: "fixed", inset: 0, zIndex: 95, display: "grid", placeItems: "center", background: "rgba(0,0,0,0.28)" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: c.card, borderRadius: 22, width: 760, maxWidth: "94vw", maxHeight: "92vh", overflow: "auto", padding: "22px 24px", display: "flex", flexDirection: "column", gap: 12, boxShadow: c.shadow, boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 21, fontWeight: 800, letterSpacing: "-0.3px", flex: 1 }}>{title ?? (row ? "Editar marcação" : "Nova marcação")}</h2>
          {row && <span style={{ fontSize: 13, color: c.muted }}>Marcada por <b style={{ color: c.ink }}>{row.bookedName}</b> a {new Date(row.createdAt).toLocaleDateString("pt-PT")}</span>}
        </div>
        <div className="bc-stack" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="NIF"><input style={box} inputMode="numeric" value={d.nif} onChange={(e) => onNif(e.target.value)} placeholder="9 algarismos" disabled={!!row || !!companyId} autoFocus={!row && !companyId} /></Field>
          <Field label="Nome da empresa"><input style={box} value={d.companyName} onChange={(e) => set("companyName", e.target.value)} /></Field>
        </div>
        {info && !info.found && (info.nifValid
          ? <p role="status" style={{ margin: 0, fontSize: 13, color: c.ink, background: c.brandSoft, borderRadius: 10, padding: "8px 12px" }}><b>Empresa nova no CRM.</b> Escreva o nome e os dados: ao guardar, a empresa é criada (sem carteira) e a marcação fica feita.</p>
          : <p role="alert" style={{ margin: 0, fontSize: 13, color: c.danger }}>Este NIF não é válido (o último algarismo não confere). Verifique-o.</p>)}
        {info?.found && !row && onOpenCompany && <button type="button" onClick={() => onOpenCompany(d.companyId)} style={{ alignSelf: "flex-start", border: 0, background: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: c.accent }}>Ver ficha da empresa</button>}
        <div className="bc-stack" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div><Field label="Decisor"><input style={box} value={d.decisor} onChange={(e) => set("decisor", e.target.value)} /></Field>{pick("Decisores", info?.found ? info.decisors : [], (v) => set("decisor", v))}</div>
          <div><Field label="Contacto"><input style={box} inputMode="tel" value={d.phone} onChange={(e) => set("phone", e.target.value)} /></Field>{pick("Números", phones, (v) => set("phone", v.split(" · ")[0]!))}</div>
          <Field label="Morada"><input style={box} value={d.address} onChange={(e) => set("address", e.target.value)} placeholder="Rua e n.º" /></Field>
          <div style={{ display: "grid", gridTemplateColumns: "130px 1fr", gap: 10 }}>
            <Field label="Código postal"><input style={box} value={d.postalCode} onChange={(e) => set("postalCode", e.target.value)} placeholder="0000-000" /></Field>
            <Field label="Concelho"><input style={box} value={d.municipality} onChange={(e) => set("municipality", e.target.value)} /></Field>
          </div>
          <Field label={d.mode === "meeting" ? "Data e hora da reunião" : "Data e hora para ligar"}><DatePicker withTime value={d.at} onChange={(v) => set("at", v)} width={250} ariaLabel="Data e hora da marcação" /></Field>
          <Field label="Estado"><select style={box} value={d.status} onChange={(e) => set("status", e.target.value)}>{statuses.map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Tipo"><div role="radiogroup" style={segWrap}>{([["meeting", "Reunião"], ["call", "Pedido para ligar"]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={d.mode === k} style={segItem(d.mode === k)} onClick={() => set("mode", k)}>{l}</button>)}</div></Field>
          <Field label="Tipologia"><div role="radiogroup" style={segWrap}>{(["NC", "NN", "FC"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={d.kind === k} style={segItem(d.kind === k)} onClick={() => set("kind", k)}>{k}</button>)}</div></Field>
          <Field label="Gestor Comercial"><select style={box} value={d.userId} onChange={(e) => set("userId", e.target.value)}>
            <option value="">{field?.users.length ? "Escolher…" : "—"}</option>
            {field?.users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.zones.length ? ` · ${u.zones.join(", ")}` : ""}{u.id === field.suggestedId ? " (zona da empresa)" : ""}</option>)}
          </select></Field>
        </div>
        <Field label="Observações"><textarea style={{ ...box, height: 64, padding: 10, resize: "vertical", fontFamily: "inherit" }} value={d.note} onChange={(e) => set("note", e.target.value)} /></Field>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
          {callId && <span style={{ fontSize: 12.5, color: c.muted, marginRight: "auto" }}>A chamada continua; o resultado regista-se no fim, como sempre.</span>}
          <button style={btn} onClick={onClose}>Cancelar</button>
          <button style={btnDark} disabled={!ready || busy} onClick={save}>{busy ? "A guardar…" : onDraft ? "Usar no resultado" : row ? "Guardar" : "Criar marcação"}</button>
        </div>
      </div>
    </div>, document.body);
}
