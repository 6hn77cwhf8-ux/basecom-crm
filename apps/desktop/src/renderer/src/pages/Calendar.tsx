import { useEffect, useMemo, useRef, useState } from "react";
import { formatPhone } from "@basecom/shared";
import type { AgendaTask } from "../api";
import { btn, btnDark, c, nameCase, segItem, segWrap } from "../ui";

/**
 * Calendário da Agenda (07/12/2026, pedido para o Gestor Comercial): vistas Dia, Semana e Mês, como um calendário Google.
 * Mostra as tarefas por fazer; carregar num espaço vazio cria uma tarefa a essa hora; arrastar uma tarefa reagenda-a
 * (pede a justificação, como na lista). As tarefas não têm duração: a Reunião ocupa a duração das Configurações (50 min) e as outras 30 minutos.
 */
export type CalView = "day" | "week" | "month";

const HOUR_PX = 64;
const FIRST_HOUR = 7;
const LAST_HOUR = 21;
const DAY_MS = 86400_000;
const WEEKDAYS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
/** Segunda-feira da semana (a semana começa à segunda). */
const startOfWeek = (d: Date) => { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const hm = (d: Date) => d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
/** Duração no calendário: a Reunião usa a duração das Configurações (50 min por omissão); as outras 30 min. */
let MEETING_MIN = 50;
const minutesOf = (t: AgendaTask) => (t.type === "Reunião" ? MEETING_MIN : 30);

/** Cor por tipo: Reunião em laranja (marca), Ligar em azul, o resto em cinzento; atrasadas com contorno vermelho. */
function tone(t: AgendaTask) {
  // 15 dez: instalação agendada pela NOS (importação de processos) em verde.
  if (t.origin === "nos_install") return { bg: "rgba(22, 163, 74, 0.14)", bar: "#16A34A" };
  if (t.type === "Reunião") return { bg: c.brandSoft, bar: c.accent };
  if (t.type === "Ligar") return { bg: "rgba(37, 99, 235, 0.12)", bar: "#2563EB" };
  return { bg: c.fill, bar: c.faint };
}

export function CalendarView({ rows, view, onView, showOwner, meetingMinutes, onOpen, onMove, onNew }: {
  rows: AgendaTask[]; view: CalView; onView: (v: CalView) => void; showOwner: boolean; meetingMinutes?: number;
  onOpen: (t: AgendaTask, at: { x: number; y: number }) => void;
  /** Arrastou para outra hora/dia: o ecrã pede a justificação antes de gravar. */
  onMove: (t: AgendaTask, to: Date) => void;
  onNew: (at: Date) => void;
}) {
  MEETING_MIN = meetingMinutes ?? 50;
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  const days = useMemo(() => {
    if (view === "day") return [anchor];
    if (view === "week") { const s = startOfWeek(anchor); return Array.from({ length: 7 }, (_, i) => addDays(s, i)); }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const s = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => addDays(s, i));
  }, [view, anchor]);

  const step = (dir: number) => {
    if (view === "day") setAnchor(addDays(anchor, dir));
    else if (view === "week") setAnchor(addDays(anchor, dir * 7));
    else setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1));
  };
  const title = view === "day"
    ? anchor.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : view === "week"
      ? (() => { const a = days[0]!, b = days[6]!; return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} de ${b.toLocaleDateString("pt-PT", { month: "long", year: "numeric" })}` : `${a.toLocaleDateString("pt-PT", { day: "numeric", month: "short" })} – ${b.toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" })}`; })()
      : anchor.toLocaleDateString("pt-PT", { month: "long", year: "numeric" });

  const byDay = (d: Date) => rows.filter((t) => sameDay(new Date(t.dueAt), d)).sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  return (
    <section aria-label="Calendário" style={{ display: "flex", flexDirection: "column", gap: 12, minHeight: 0, flex: 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button style={{ ...btn, height: 36 }} onClick={() => setAnchor(startOfDay(new Date()))}>Hoje</button>
        <button aria-label="Anterior" style={{ ...btn, height: 36, width: 36, padding: 0 }} onClick={() => step(-1)}>‹</button>
        <button aria-label="Seguinte" style={{ ...btn, height: 36, width: 36, padding: 0 }} onClick={() => step(1)}>›</button>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: "-0.3px", flex: 1 }}>{title.charAt(0).toUpperCase() + title.slice(1)}</h2>
        <div role="group" aria-label="Vista" style={segWrap}>
          {([["day", "Dia"], ["week", "Semana"], ["month", "Mês"]] as [CalView, string][]).map(([v, l]) => <button key={v} aria-pressed={view === v} style={segItem(view === v)} onClick={() => onView(v)}>{l}</button>)}
        </div>
      </div>
      {view === "month"
        ? <MonthGrid days={days} month={anchor.getMonth()} now={now} byDay={byDay} onOpen={onOpen} onMove={onMove} onDay={(d) => { setAnchor(d); onView("day"); }} />
        : <TimeGrid days={days} now={now} byDay={byDay} showOwner={showOwner} onOpen={onOpen} onMove={onMove} onNew={onNew} />}
    </section>
  );
}

/** Grelha de horas (Dia e Semana), das 07h às 21h; a linha vermelha marca a hora atual. */
function TimeGrid({ days, now, byDay, showOwner, onOpen, onMove, onNew }: {
  days: Date[]; now: Date; byDay: (d: Date) => AgendaTask[]; showOwner: boolean;
  onOpen: (t: AgendaTask, at: { x: number; y: number }) => void; onMove: (t: AgendaTask, to: Date) => void; onNew: (at: Date) => void;
}) {
  const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => FIRST_HOUR + i);
  const scroller = useRef<HTMLDivElement>(null);
  // Abre no início do horário (08h).
  useEffect(() => { scroller.current?.scrollTo({ top: (8 - FIRST_HOUR) * HOUR_PX - 8 }); }, []);
  const dragging = useRef<AgendaTask | null>(null);
  /** Hora a partir da posição do rato na coluna (arredonda ao quarto de hora). */
  const timeAt = (d: Date, el: HTMLElement, clientY: number) => {
    const y = clientY - el.getBoundingClientRect().top;
    const mins = Math.max(0, Math.round(((y / HOUR_PX) * 60) / 15) * 15);
    const x = new Date(d); x.setHours(FIRST_HOUR, 0, 0, 0); return new Date(x.getTime() + mins * 60_000);
  };
  const cols = `56px repeat(${days.length}, minmax(0, 1fr))`;
  return (
    <div style={{ border: `1px solid ${c.line}`, borderRadius: 16, overflow: "hidden", background: c.card, display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
      <div style={{ display: "grid", gridTemplateColumns: cols, borderBottom: `1px solid ${c.line}` }}>
        <span />
        {days.map((d) => {
          const today = sameDay(d, now);
          return (
            <div key={d.toISOString()} style={{ padding: "8px 0", display: "flex", flexDirection: "column", alignItems: "center", gap: 2, borderLeft: `1px solid ${c.line}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: today ? c.accent : c.muted, textTransform: "uppercase" }}>{WEEKDAYS[(d.getDay() + 6) % 7]}</span>
              <span style={{ width: 34, height: 34, borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 700, background: today ? c.accent : "transparent", color: today ? "#FFFFFF" : c.ink }}>{d.getDate()}</span>
            </div>
          );
        })}
      </div>
      <div ref={scroller} style={{ overflow: "auto", flex: 1, minHeight: 360 }}>
        <div style={{ display: "grid", gridTemplateColumns: cols, position: "relative" }}>
          <div>{hours.map((h) => <div key={h} style={{ height: HOUR_PX, fontSize: 11, color: c.muted, textAlign: "right", paddingRight: 8, transform: "translateY(-7px)" }}>{h === FIRST_HOUR ? "" : `${String(h).padStart(2, "0")}:00`}</div>)}</div>
          {days.map((d) => {
            const list = byDay(d);
            const today = sameDay(d, now);
            const nowTop = ((now.getHours() - FIRST_HOUR) * 60 + now.getMinutes()) / 60 * HOUR_PX;
            return (
              <div key={d.toISOString()} data-day={d.toISOString()} style={{ position: "relative", borderLeft: `1px solid ${c.line}`, height: hours.length * HOUR_PX, cursor: "cell",
                backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, ${c.line} ${HOUR_PX - 1}px, ${c.line} ${HOUR_PX}px)` }}
                onClick={(e) => { if (e.target === e.currentTarget) onNew(timeAt(d, e.currentTarget, e.clientY)); }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); const t = dragging.current; dragging.current = null; if (t) onMove(t, timeAt(d, e.currentTarget, e.clientY - 6)); }}>
                {today && nowTop >= 0 && nowTop <= hours.length * HOUR_PX && (
                  <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: nowTop, height: 2, background: c.danger, zIndex: 3, pointerEvents: "none" }}>
                    <span style={{ position: "absolute", left: -5, top: -4, width: 10, height: 10, borderRadius: 999, background: c.danger }} />
                  </div>
                )}
                {layout(list).map(({ t, col, cols: n }) => {
                  const at = new Date(t.dueAt);
                  const top = Math.max(0, ((at.getHours() - FIRST_HOUR) * 60 + at.getMinutes()) / 60 * HOUR_PX);
                  const h = Math.max(28, (minutesOf(t) / 60) * HOUR_PX - 2);
                  const short = h < 44;
                  const late = at < now;
                  const k = tone(t);
                  return (
                    <button key={t.id} draggable onDragStart={() => { dragging.current = t; }} title={`${t.type} · ${t.company}${t.description ? `\n${t.description}` : ""}`}
                      onClick={(e) => { e.stopPropagation(); onOpen(t, { x: e.clientX, y: e.clientY }); }}
                      style={{ position: "absolute", top, height: h, left: `calc(${(col / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)`, zIndex: 2, boxSizing: "border-box",
                        border: late ? `1.5px solid ${c.danger}` : 0, borderLeft: `4px solid ${late ? c.danger : k.bar}`, borderRadius: 8, background: k.bg, color: c.ink,
                        padding: "3px 6px", textAlign: "left", cursor: "pointer", fontFamily: "inherit", overflow: "hidden", display: "flex", flexDirection: "column", gap: 1 }}>
                      {short ? <span style={{ fontSize: 12, lineHeight: "18px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><b>{hm(at)}</b> {nameCase(t.company)} · {t.type}</span> : <>
                        <b style={{ fontSize: 12.5, lineHeight: "15px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nameCase(t.company)}</b>
                        <span style={{ fontSize: 11.5, color: c.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{hm(at)} · {t.type}{showOwner ? ` · ${t.assignedName}` : ""}</span>
                      </>}
                      {h > 56 && t.municipality && <span style={{ fontSize: 11.5, color: c.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.municipality}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Tarefas à mesma hora ficam lado a lado (como no Google). */
function layout(list: AgendaTask[]) {
  const out: { t: AgendaTask; col: number; cols: number }[] = [];
  let group: { t: AgendaTask; col: number; end: number }[] = [];
  const flush = () => { const n = Math.max(1, ...group.map((g) => g.col + 1)); group.forEach((g) => out.push({ t: g.t, col: g.col, cols: n })); group = []; };
  for (const t of list) {
    const s = new Date(t.dueAt).getTime(), e = s + minutesOf(t) * 60_000;
    if (group.length && s >= Math.max(...group.map((g) => g.end))) flush();
    const used = new Set(group.filter((g) => g.end > s).map((g) => g.col));
    let col = 0; while (used.has(col)) col++;
    group.push({ t, col, end: e });
  }
  flush();
  return out;
}

function MonthGrid({ days, month, now, byDay, onOpen, onMove, onDay }: {
  days: Date[]; month: number; now: Date; byDay: (d: Date) => AgendaTask[];
  onOpen: (t: AgendaTask, at: { x: number; y: number }) => void; onMove: (t: AgendaTask, to: Date) => void; onDay: (d: Date) => void;
}) {
  const dragging = useRef<AgendaTask | null>(null);
  return (
    <div style={{ border: `1px solid ${c.line}`, borderRadius: 16, overflow: "hidden", background: c.card }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", borderBottom: `1px solid ${c.line}` }}>
        {WEEKDAYS.map((w) => <span key={w} style={{ padding: "8px 0", textAlign: "center", fontSize: 12, fontWeight: 700, color: c.muted, textTransform: "uppercase" }}>{w}</span>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gridAutoRows: "minmax(108px, auto)" }}>
        {days.map((d, i) => {
          const list = byDay(d);
          const today = sameDay(d, now);
          return (
            <div key={d.toISOString()} onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const t = dragging.current; dragging.current = null; if (t) { const o = new Date(t.dueAt); const to = new Date(d); to.setHours(o.getHours(), o.getMinutes(), 0, 0); onMove(t, to); } }}
              style={{ borderLeft: i % 7 ? `1px solid ${c.line}` : 0, borderTop: i >= 7 ? `1px solid ${c.line}` : 0, padding: 6, display: "flex", flexDirection: "column", gap: 3, background: d.getMonth() === month ? c.card : c.surface, minWidth: 0 }}>
              <button onClick={() => onDay(d)} title="Ver o dia" style={{ alignSelf: "center", width: 28, height: 28, borderRadius: 999, border: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, background: today ? c.accent : "transparent", color: today ? "#FFFFFF" : d.getMonth() === month ? c.ink : c.faint }}>{d.getDate()}</button>
              {list.slice(0, 3).map((t) => {
                const k = tone(t); const late = new Date(t.dueAt) < now;
                return (
                  <button key={t.id} draggable onDragStart={() => { dragging.current = t; }} onClick={(e) => onOpen(t, { x: e.clientX, y: e.clientY })} title={`${t.type} · ${t.company}`}
                    style={{ border: 0, borderLeft: `3px solid ${late ? c.danger : k.bar}`, borderRadius: 6, background: k.bg, padding: "2px 6px", fontSize: 12, textAlign: "left", cursor: "pointer", fontFamily: "inherit", color: c.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    <b>{hm(new Date(t.dueAt))}</b> {nameCase(t.company)}
                  </button>
                );
              })}
              {list.length > 3 && <button onClick={() => onDay(d)} style={{ border: 0, background: "none", padding: "0 6px", fontSize: 12, fontWeight: 700, color: c.muted, textAlign: "left", cursor: "pointer", fontFamily: "inherit" }}>+{list.length - 3} mais</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Cartão de uma tarefa (ao carregar no calendário): dados e ações, como o «⋯» da lista. */
export function TaskPopover({ t, at, mine, onClose, actions }: {
  t: AgendaTask; at: { x: number; y: number }; mine: boolean; onClose: () => void;
  actions: { call: () => void; sheet: () => void; reschedule: () => void; done: () => void; cancel: () => void; message: () => void };
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const out = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    setTimeout(() => window.addEventListener("mousedown", out), 0); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", out); window.removeEventListener("keydown", esc); };
  }, []);
  const W = 360;
  const left = Math.min(at.x + 8, window.innerWidth - W - 12), top = Math.min(at.y + 8, window.innerHeight - 320);
  const d = new Date(t.dueAt);
  const link = { border: 0, background: "none", padding: 0, color: c.ink, fontFamily: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer", textDecoration: "underline" };
  return (
    <div ref={ref} role="dialog" aria-label={`${t.type} · ${t.company}`} style={{ position: "fixed", left, top, width: W, zIndex: 80, background: c.card, borderRadius: 16, boxShadow: c.shadow, padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 4, marginTop: 6, background: tone(t).bar, flex: "0 0 12px" }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <b style={{ fontSize: 17 }}>{nameCase(t.company)}</b>
          <span style={{ fontSize: 14, color: c.muted }}>{(() => { const w = d.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" }); return w.charAt(0).toUpperCase() + w.slice(1); })()} · {hm(d)}</span>
          <span style={{ fontSize: 14 }}>{t.type}{t.assignedName ? ` · ${t.assignedName}` : ""}{t.phone ? ` · ${formatPhone(t.phone)}` : ""}</span>
        </div>
      </div>
      {t.description && <p style={{ margin: 0, fontSize: 13.5, lineHeight: "19px", color: c.ink, whiteSpace: "pre-wrap", maxHeight: 140, overflow: "auto" }}>{t.description.split(" · ").join("\n")}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {mine && t.phone && <button style={{ ...btnDark, height: 34 }} onClick={actions.call}>Ligar</button>}
        <button style={{ ...btn, height: 34 }} onClick={actions.done}>Concluir</button>
        <button style={{ ...btn, height: 34 }} onClick={actions.reschedule}>Reagendar</button>
      </div>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
        <button style={link} onClick={actions.sheet}>Ver ficha</button>
        <button style={link} onClick={actions.message}>Mensagem</button>
        <button style={{ ...link, color: c.danger }} onClick={actions.cancel}>Cancelar tarefa</button>
      </div>
    </div>
  );
}
