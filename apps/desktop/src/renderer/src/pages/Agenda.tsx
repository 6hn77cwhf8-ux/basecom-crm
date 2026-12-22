import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { formatPhone } from "@basecom/shared";
import { api, type AgendaTask, type Catalogs, type ResultInput, type SearchHit, type User } from "../api";
import { btn, btnDark, c, card, Chip, ErrorText, Field, input, nameCase, PageHeader, RowMenu, segItem, segWrap, TOPBAR_PAGE_ID } from "../ui";
import { Modal } from "./Wallet";
import { ResultPanel, type Group } from "./ResultPanel";
import { useCallEnd } from "./Phone";
import { DatePicker } from "./DatePicker";
import { MessageDialog } from "./MessageDialog";
import { CallFeedback } from "./CallFeedback";
import { CalendarView, TaskPopover, type CalView } from "./Calendar";

const ORIGIN: Record<string, string> = { call: "da chamada", manual: "manual", nos_install: "agendada pela NOS", followup_call: "da proposta" };
const hm = (iso: string) => new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-PT", { weekday: "short", day: "2-digit", month: "2-digit" });
/** «AAAA-MM-DDTHH:MM» local para um campo datetime-local. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/**
 * Agenda (Fase 3, passo 5): tarefas atrasadas, de hoje, de amanhã e dos próximos dias.
 * «Ligar» faz a chamada a partir da tarefa; ao guardar o resultado, a tarefa fica concluída.
 */
export function Agenda({ me, onOpenCompany }: { me: User; onOpenCompany: (id: string) => void }) {
  // Administrador: todos; Chefe de Equipa: a sua equipa (o servidor limita).
  const isAdmin = me.role !== "sales";
  const [rows, setRows] = useState<AgendaTask[] | null>(null);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [who, setWho] = useState(isAdmin ? "" : me.id);
  const [cat, setCat] = useState<Catalogs | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<{ kind: "new"; at?: Date } | { kind: "reschedule" | "cancel" | "done" | "message"; t: AgendaTask; to?: Date } | null>(null);
  // 07/12/2026: vista de calendário (Dia / Semana / Mês), como um calendário Google; o Gestor Comercial abre nela.
  const [mode, setMode] = useState<"list" | "calendar">(() => { try { const v = localStorage.getItem("agenda_mode"); if (v === "list" || v === "calendar") return v; } catch { /* sem armazenamento */ } return me.fieldSales ? "calendar" : "list"; });
  const [calView, setCalView] = useState<CalView>(() => { try { const v = localStorage.getItem("agenda_cal_view"); if (v === "day" || v === "week" || v === "month") return v; } catch { /* sem armazenamento */ } return "week"; });
  const [pop, setPop] = useState<{ t: AgendaTask; at: { x: number; y: number } } | null>(null);
  const pick = (m: "list" | "calendar") => { setMode(m); try { localStorage.setItem("agenda_mode", m); } catch { /* sem armazenamento */ } };
  const pickView = (v: CalView) => { setCalView(v); try { localStorage.setItem("agenda_cal_view", v); } catch { /* sem armazenamento */ } };
  const [calling, setCalling] = useState<{ t: AgendaTask; callId: string; phone: string | null; ended: number | null; group: Group; needsKind: boolean; full?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("all");
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById(TOPBAR_PAGE_ID)); }, []);

  const load = () => api.agenda(isAdmin ? who || undefined : undefined).then(setRows).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [who]);
  useEffect(() => {
    api.catalogs().then(setCat).catch(() => undefined);
    if (isAdmin) api.agendaPeople().then(setPeople).catch(() => undefined);
  }, []);

  const groups = useMemo(() => {
    const now = new Date();
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const tomorrow = new Date(start.getTime() + 86400_000);
    const after = new Date(start.getTime() + 2 * 86400_000);
    const g: [string, AgendaTask[], boolean][] = [["Atrasadas", [], true], ["Hoje", [], false], ["Amanhã", [], false], ["Próximos dias", [], false]];
    for (const t of rows ?? []) {
      const d = new Date(t.dueAt);
      g[d < now ? 0 : d < tomorrow ? 1 : d < after ? 2 : 3]![1].push(t);
    }
    return g;
  }, [rows]);

  async function startCall(t: AgendaTask) {
    setError("");
    try {
      const [r, co] = await Promise.all([api.callFromTask(t.id), api.company(t.companyId)]);
      const needsKind = co.company.accountType === "client" && !co.company.ownerId && !co.company.walletKindConfirmed;
      setCalling({ t, callId: r.callId, phone: r.phone?.value ?? null, ended: null, group: "callback", needsKind });
    } catch (e) { setError((e as Error).message); }
  }
  async function hangUp() {
    if (!calling) return;
    await api.endCall(calling.callId).catch(() => undefined);
    setCalling({ ...calling, ended: Date.now() });
  }
  useCallEnd(calling?.callId ?? null, !!calling && calling.ended === null, (end) => setCalling((x) => (x ? { ...x, ended: end } : x)));

  async function save(r: ResultInput) {
    if (!calling) return;
    setBusy(true); setError("");
    try {
      await api.saveResult(calling.callId, r);
      // Feedback da tarefa = o resultado da chamada (e o comentário, se houver).
      const label = cat?.catalogs.outcomes.find((o) => o.id === r.outcomeId)?.label ?? "Chamada feita";
      await api.closeTask(calling.t.id, "done", [label, r.comment].filter(Boolean).join(" · ")).catch(() => undefined);
      setCalling(null); load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  if (calling && cat) {
    const t = calling.t;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, height: "100%", minHeight: 0 }}>
        <PageHeader eyebrow="Agenda · chamada" title={nameCase(t.company)} />
        {calling.ended === null ? (
          <section style={{ ...card, padding: 24, display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 13, color: c.muted }}>{t.type}{t.description ? ` · ${t.description}` : ""}</span>
              <span style={{ fontSize: 30, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{calling.phone ? <a href={`tel:+351${calling.phone}`} style={{ color: c.ink }}>{formatPhone(calling.phone)}</a> : "Sem telefone válido"}</span>
              <span style={{ fontSize: 12, color: c.muted }}>Marque o número no telemóvel (ou clique nele). No fim, carregue em «Desligar».</span>
            </div>
            <button style={btn} onClick={() => onOpenCompany(t.companyId)}>Abrir ficha</button>
            <button style={{ ...btnDark, height: 52, padding: "0 30px", fontSize: 16, background: c.danger, color: "#FFFFFF" }} onClick={hangUp}>Desligar</button>
          </section>
        ) : !calling.full ? (
          // 02 dez: no fim, feedback de contacto (nota, próximo contacto, Ganha/Perdida); o resultado de campanha fica em «Outro resultado».
          <CallFeedback callId={calling.callId} companyId={t.companyId} company={nameCase(t.company)} task={t} cat={cat}
            onDone={() => { setCalling(null); load(); }} onFullResult={() => setCalling({ ...calling, full: true })} />
        ) : (
          <ResultPanel cat={cat} group={calling.group} onGroup={(g) => setCalling({ ...calling, group: g })} busy={busy} error={error} endedAt={calling.ended}
            needsKind={calling.needsKind} company={{ id: t.companyId, name: t.company, nif: t.nif, phone: calling.phone ? formatPhone(calling.phone) : undefined }}
            backLabel="Voltar ao feedback" onBack={() => setCalling({ ...calling, full: false })} onSave={save} />
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    );
  }

  // Design v2 (maqueta «Agenda»): filtros à esquerda; linhas com círculo para concluir, empresa, descrição, hora,
  // botão redondo de ligar e «⋯» com o resto.
  const total = rows?.length ?? 0, lateN = groups[0]![1].length;
  const shown = groups.filter(([title, l]) => l.length && (filter === "all" || filter === title));
  return (
    <>
      {slot && createPortal(<>
        {isAdmin && (
          <label style={{ ...segWrap, padding: "0 6px 0 12px", height: 36, gap: 8 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" style={{ fill: "none", stroke: "currentColor", strokeWidth: 1.7 }}><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a6 6 0 0 1 16 0v1" /></svg>
            <select aria-label="Agenda de" value={who} onChange={(e) => setWho(e.target.value)} style={{ border: 0, background: "transparent", color: c.ink, fontFamily: "inherit", fontSize: 14, fontWeight: 700, height: 32, cursor: "pointer", outline: "none" }}>
              <option value="">Todas as pessoas</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? "A minha agenda" : p.name}</option>)}
            </select>
          </label>
        )}
        <div role="group" aria-label="Vista da Agenda" style={segWrap}>
          <button aria-pressed={mode === "list"} style={segItem(mode === "list")} onClick={() => pick("list")}>Lista</button>
          <button aria-pressed={mode === "calendar"} style={segItem(mode === "calendar")} onClick={() => pick("calendar")}>Calendário</button>
        </div>
        <button style={{ ...btnDark, height: 36 }} onClick={() => setDialog({ kind: "new" })}>+ Nova tarefa</button>
      </>, slot)}
      <div>
        <h1 style={{ margin: 0, fontSize: 32, lineHeight: "38px", fontWeight: 800, letterSpacing: "-0.8px" }}>Agenda</h1>
        <span style={{ fontSize: 15, color: c.muted }}>{total} tarefa{total === 1 ? "" : "s"}{lateN ? ` · ${lateN} atrasada${lateN === 1 ? "" : "s"}` : ""}</span>
      </div>
      <ErrorText>{error}</ErrorText>
      {mode === "calendar" ? (
        <CalendarView rows={rows ?? []} view={calView} onView={pickView} showOwner={isAdmin && !who} meetingMinutes={cat?.timeLimits.meetingMinutes}
          onOpen={(t, at) => setPop({ t, at })} onMove={(t, to) => setDialog({ kind: "reschedule", t, to })} onNew={(at) => setDialog({ kind: "new", at })} />
      ) : (
      <div className="bc-stack" style={{ display: "grid", gridTemplateColumns: "240px minmax(0, 1fr)", gap: 32, alignItems: "start" }}>
        <nav aria-label="Filtro" style={{ ...card, padding: 10, display: "flex", flexDirection: "column", gap: 2 }}>
          {([["all", "Todas", total, c.button], ...groups.map(([t, l, late], i) => [t, t, l.length, late ? c.danger : i === 1 ? c.accent : c.faint])] as [string, string, number, string][]).map(([id, label, n, col]) => (
            <button key={id} onClick={() => setFilter(id)} aria-pressed={filter === id} style={{ display: "flex", alignItems: "center", gap: 12, height: 46, padding: "0 12px", border: 0, borderRadius: 12, background: filter === id ? c.card : "transparent", boxShadow: filter === id ? "0 1px 3px rgba(0,0,0,.08)" : "none", cursor: "pointer", fontFamily: "inherit", fontSize: 15, color: c.ink, fontWeight: filter === id ? 700 : 500 }}>
              <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 999, background: col, color: id === "all" ? c.onInk : "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                <svg width="14" height="14" viewBox="0 0 24 24" style={{ fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" }}><path d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4" /></svg>
              </span>
              <span style={{ flex: 1, textAlign: "left" }}>{label}</span><span style={{ color: c.muted, fontVariantNumeric: "tabular-nums" }}>{n}</span>
            </button>
          ))}
        </nav>
        <div style={{ display: "flex", flexDirection: "column", gap: 26, minWidth: 0 }}>
          {rows?.length === 0 && <p style={{ margin: 0, padding: "12px 0", color: c.muted, fontSize: 15 }}>Sem tarefas por fazer. Os callbacks «Agendar para mim», as próximas ações das propostas e os seguimentos aparecem aqui.</p>}
          {shown.map(([title, list, late]) => (
            <section key={title} aria-label={title}>
              <h2 style={{ margin: "0 0 6px", fontSize: 24, fontWeight: 800, letterSpacing: "-0.4px", color: late ? c.danger : c.ink, display: "flex", alignItems: "baseline", gap: 10, paddingBottom: 8, borderBottom: `1px solid ${c.line}` }}>{title}<span style={{ fontSize: 15, color: c.faint, fontWeight: 600 }}>{list.length}</span></h2>
              {list.map((t, i) => (
                <div key={t.id} style={{ display: "grid", gridTemplateColumns: "32px minmax(0, 1fr) auto 40px 34px", gap: 14, alignItems: "center", padding: "12px 0", borderTop: i ? `1px solid ${c.line}` : "none" }}>
                  <button title="Concluir" aria-label={`Concluir · ${t.company}`} onClick={() => setDialog({ kind: "done", t })} style={{ width: 24, height: 24, borderRadius: 999, border: `2px solid ${late ? c.danger : c.faint}`, background: "transparent", cursor: "pointer", padding: 0 }} />
                  <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                      <button onClick={() => onOpenCompany(t.companyId)} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", fontWeight: 700, fontSize: 15.5, color: c.ink, textAlign: "left", fontFamily: "inherit" }}>{nameCase(t.company)}</button>
                      {t.phone && <span style={{ color: c.faint, fontVariantNumeric: "tabular-nums", fontSize: 14 }}>{formatPhone(t.phone)}</span>}
                    </span>
                    <span style={{ fontSize: 14, color: c.muted }}>{t.origin === "nos_install" ? <b style={{ color: "#16A34A" }}>{t.type}</b> : t.type}{t.description ? ` · ${t.description}` : ""}{t.origin === "call" ? "" : ` · ${ORIGIN[t.origin] ?? t.origin}`}{isAdmin && !who ? ` · ${t.assignedName}` : ""}</span>
                  </div>
                  <b style={{ fontSize: 15, fontVariantNumeric: "tabular-nums", color: late ? c.danger : c.ink, whiteSpace: "nowrap" }}>{title === "Hoje" ? hm(t.dueAt) : `${day(t.dueAt)} · ${hm(t.dueAt)}`}</b>
                  {t.assignedTo === me.id ? (
                    <button title={t.phone ? "Ligar e registar o resultado" : "Sem telefone válido"} aria-label={`Ligar · ${t.company}`} disabled={!t.phone} onClick={() => startCall(t)}
                      style={{ width: 38, height: 38, borderRadius: 999, border: 0, background: c.fill, color: c.ink, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                      <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" style={{ fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" }}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>
                    </button>
                  ) : <span />}
                  <RowMenu label={t.company} items={[["Mensagem", () => setDialog({ kind: "message", t })], ["Reagendar", () => setDialog({ kind: "reschedule", t })], ["Ver ficha", () => onOpenCompany(t.companyId)], ["Concluir", () => setDialog({ kind: "done", t })], ["-", () => undefined], ["Cancelar tarefa", () => setDialog({ kind: "cancel", t })]]} />
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
      )}
      {pop && <TaskPopover t={pop.t} at={pop.at} mine={pop.t.assignedTo === me.id} onClose={() => setPop(null)} actions={{
        call: () => { setPop(null); startCall(pop.t); }, sheet: () => { setPop(null); onOpenCompany(pop.t.companyId); },
        reschedule: () => { setPop(null); setDialog({ kind: "reschedule", t: pop.t }); }, done: () => { setPop(null); setDialog({ kind: "done", t: pop.t }); },
        cancel: () => { setPop(null); setDialog({ kind: "cancel", t: pop.t }); }, message: () => { setPop(null); setDialog({ kind: "message", t: pop.t }); },
      }} />}
      {dialog?.kind === "message" && <MessageDialog companyId={dialog.t.companyId} me={me} initialTemplate={dialog.t.type === "Pedir documentos" ? "docs_reminder" : undefined} onClose={() => setDialog(null)} />}
      {dialog?.kind === "reschedule" && <Reschedule t={dialog.t} to={dialog.to} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {dialog?.kind === "done" && <DoneTask t={dialog.t} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {dialog?.kind === "cancel" && <CancelTask t={dialog.t} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {dialog?.kind === "new" && cat && <NewTask types={cat.catalogs.taskTypes} me={me} people={people} initialAt={dialog.at} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
    </>
  );
}

const small = { ...btn, height: 32, fontSize: 13, padding: "0 12px" };

function Reschedule({ t, to, onClose, onDone }: { t: AgendaTask; to?: Date; onClose: () => void; onDone: () => void }) {
  const [at, setAt] = useState(localInput(to ?? new Date(Math.max(Date.now(), new Date(t.dueAt).getTime()) + 86400_000)));
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  return (
    <Modal title={`Reagendar «${t.type}» · ${t.company}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="Nova data e hora"><DatePicker withTime workdaysOnly value={at} onChange={setAt} width={280} ariaLabel="Nova data e hora" /></Field>
        <Field label="Justificação (fica no histórico da empresa)"><input style={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: cliente pediu para ligar na próxima semana" /></Field>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={!at || reason.trim().length < 5} onClick={() => api.rescheduleTask(t.id, new Date(at).toISOString(), reason).then(onDone).catch((e) => setErr(e.message))}>Reagendar</button>
        </div>
      </div>
    </Modal>
  );
}

/** Concluir pede sempre o feedback: fica no histórico como «Tarefa terminada: {feedback}». */
function DoneTask({ t, onClose, onDone }: { t: AgendaTask; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  return (
    <Modal title={`Concluir «${t.type}» · ${t.company}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="Feedback (obrigatório; fica no histórico da empresa)"><input style={input} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: proposta enviada por email; ligar sexta" /></Field>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={note.trim().length < 3} onClick={() => api.closeTask(t.id, "done", note).then(onDone).catch((e) => setErr(e.message))}>Concluir</button>
        </div>
      </div>
    </Modal>
  );
}

function CancelTask({ t, onClose, onDone }: { t: AgendaTask; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  return (
    <Modal title={`Cancelar «${t.type}» · ${t.company}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="Porque cancela (fica no histórico da empresa)"><input style={input} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={{ ...btnDark, background: c.danger, borderColor: c.danger }} disabled={note.trim().length < 5} onClick={() => api.closeTask(t.id, "cancelled", note).then(onDone).catch((e) => setErr(e.message))}>Cancelar tarefa</button>
        </div>
      </div>
    </Modal>
  );
}

export function NewTask({ types, me, people, initialAt, onClose, onDone }: { types: string[]; me: User; people: { id: string; name: string }[]; initialAt?: Date; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [company, setCompany] = useState<SearchHit | null>(null);
  const [type, setType] = useState(types[0] ?? "Ligar");
  const [at, setAt] = useState(localInput(initialAt ?? new Date(Date.now() + 3600_000)));
  const [description, setDescription] = useState("");
  const [assignedTo, setAssignedTo] = useState(me.id);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (company || q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => api.search(q).then((r) => setHits(r.filter((h) => !h.foreign))).catch(() => undefined), 250);
    return () => clearTimeout(t);
  }, [q, company]);
  return (
    <Modal title="Nova tarefa" onClose={onClose} width={600}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="Empresa">
          {company ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}><b style={{ flex: 1 }}>{company.name} · {company.nif}</b><button style={small} onClick={() => { setCompany(null); setQ(""); }}>Mudar</button></div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <input style={input} autoFocus placeholder="NIF, nome ou telefone" value={q} onChange={(e) => setQ(e.target.value)} />
              {hits.map((h) => <button key={h.id} style={{ ...btn, height: 34, textAlign: "left", fontWeight: 500 }} onClick={() => setCompany(h)}>{h.name} · {h.nif}{h.municipality ? ` · ${h.municipality}` : ""}</button>)}
            </div>
          )}
        </Field>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Tipo"><select style={input} value={type} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Data e hora"><DatePicker withTime workdaysOnly value={at} onChange={setAt} width={280} ariaLabel="Data e hora" /></Field>
        </div>
        {me.role === "admin" && people.length > 0 && (
          <Field label="Para"><select style={input} value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>{people.map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? "Mim" : p.name}</option>)}</select></Field>
        )}
        <Field label="Descrição"><input style={input} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: enviar proposta 4P" /></Field>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={!company || !at} onClick={() => api.createTask({ companyId: company!.id, type, dueAt: new Date(at).toISOString(), description: description || undefined, assignedTo }).then(onDone).catch((e) => setErr(e.message))}>Criar tarefa</button>
        </div>
      </div>
    </Modal>
  );
}
