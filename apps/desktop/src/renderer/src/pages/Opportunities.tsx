import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cycleForDate, OPPORTUNITY_STAGES, operatorRefusalNote } from "@basecom/shared";
import { type L2BInput, type Note, type PipelineAgg, type PipelineStats, api, type Catalogs, type Opportunity, type Reason, type User } from "../api";
import { formatPhone, orderPhones } from "@basecom/shared";
import { useCallEnd } from "./Phone";
import { Avatar, btn, btnDark, btnLink, c, card, Chip, CopyButton, dialOnComputer, ErrorText, Field, fmtDate, fmtEur, fmtInt, input, nameCase, PageHeader, sectionLabel, segItem, segWrap, TOPBAR_PAGE_ID } from "../ui";
import { Modal } from "./Wallet";
import { DatePicker } from "./DatePicker";
import { SaleTypesPicker, ServicesPicker, servicesToNumbers, typesToNumbers, type ServicesDraft, type TypesDraft } from "./ClientWork";
import { saleTypesError } from "@basecom/shared";
import { FieldMeetingDialog } from "./FieldMeeting";
import { FollowUpDialog } from "./FollowUp";
import { emptyL2B, L2BFields, l2bReady, l2bValue, type L2BDraft } from "./L2BFields";

const OPEN = OPPORTUNITY_STAGES.filter((s) => s.open);

const eur = (n: number) => fmtEur(n);
const value = (o: Opportunity) => Number(o.proposedValue ?? 0);
/** «286,89» + «€/mês» (guia v2: número grande e a unidade pequena e cinzenta). */
const money = (n: number) => fmtEur(n).replace(" €", "");
const dayLabel = (d: number) => (d === 0 ? "atividade hoje" : `${d} d sem atividade`);

/** Estado da regra dos sete dias, em ponto e texto (guia v2, nunca caixa): Atrasada a vermelho, Alerta a âmbar. */
function OppState({ o }: { o: Opportunity }) {
  const lvl = o.alert?.level ?? "ok", d = o.alert?.days ?? 0;
  if (lvl === "ok") return <span style={{ fontSize: 13, color: c.faint }}>{dayLabel(d)}</span>;
  const col = lvl === "late" ? c.danger : c.warn;
  return <span style={{ fontSize: 13, fontWeight: 700, color: col, display: "inline-flex", alignItems: "center", gap: 6 }}><span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 999, background: col }} />{lvl === "late" ? "Atrasada" : "Alerta"} · {d} d</span>;
}

/**
 * Oportunidades (design v2, maqueta «Oportunidades»): números em linha, cinco colunas cinzentas e cartões só com
 * informação (empresa, serviço, valor, OP, estado e foto). As ações estão no «⋯» (ou clique direito) e no painel que
 * abre ao carregar no cartão. Arrastar o cartão muda a etapa. Regra dos sete dias: alerta ao 5.º, atrasada ao 7.º.
 */
export function Opportunities({ me, onOpenCompany }: { me: User; onOpenCompany: (id: string) => void }) {
  // Administrador: todos; Chefe de Equipa: a sua equipa (o servidor limita).
  const isAdmin = me.role !== "sales";
  const [rows, setRows] = useState<Opportunity[] | null>(null);
  const [closed, setClosed] = useState(false);
  const [view, setView] = useState<"stage" | "person">("stage");
  const [owner, setOwner] = useState("");
  const [people, setPeople] = useState<{ id: string; name: string; role: string; photo: string | null }[]>([]);
  const [cat, setCat] = useState<Catalogs | null>(null);
  const [dialog, setDialog] = useState<{ kind: "activity" | "lose" | "move" | "win" | "client"; o: Opportunity; stage?: string } | null>(null);
  const [error, setError] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById(TOPBAR_PAGE_ID)); }, []);
  const load = () => { api.opportunities({ ownerId: owner || undefined, closed }).then(setRows).catch((e) => setError(e.message)); };
  useEffect(() => { load(); }, [owner, closed]);
  useEffect(() => { api.catalogs().then(setCat).catch(() => undefined); if (isAdmin) api.agendaPeople().then(setPeople).catch(() => undefined); }, []);

  const photoOf = (id: string) => people.find((p) => p.id === id)?.photo ?? null;
  // Mudar de etapa (menu ou arrastar): sem OP não passa para Proposta enviada ou seguintes — pede-a primeiro (23 nov).
  const move = (o: Opportunity, stage: string) => {
    if (o.stage === stage) return;
    if (NEEDS_OP.includes(stage) && !o.nosOp) { setDialog({ kind: "move", o, stage }); return; }
    const label = OPEN.find((x) => x.id === stage)?.label ?? stage;
    setRows((r) => r?.map((x) => (x.id === o.id ? { ...x, stage, stageLabel: label } : x)) ?? r);
    api.moveOpportunity(o.id, stage).then(load).catch((err) => { setError(err.message); load(); });
  };
  // 02 dez: Ligar a partir da oportunidade abre o painel e liga logo, sem resultado de campanha. Ao desligar aparece a
  // caixa da nota de feedback, com Ganha e Perdida (antes abria o Ligar e obrigava a dar um resultado).
  const [autoCall, setAutoCall] = useState<string | null>(null);
  const call = (o: Opportunity) => { setOpenId(o.id); setAutoCall(o.id); };
  const actions = (o: Opportunity): CardActions => ({
    activity: () => setDialog({ kind: "activity", o }), client: () => setDialog({ kind: "client", o }), move: (st) => move(o, st),
    call: () => call(o), sheet: () => onOpenCompany(o.companyId), win: () => setDialog({ kind: "win", o }), lose: () => setDialog({ kind: "lose", o }),
  });
  const opened = rows?.find((o) => o.id === openId) ?? null;
  const mode = closed ? "closed" : view;

  return (
    <>
      {slot && createPortal(<>
        <div role="group" aria-label="Vista" style={segWrap}>
          <button style={segItem(mode === "stage")} onClick={() => { setClosed(false); setView("stage"); }}>Por etapa</button>
          {isAdmin && <button style={segItem(mode === "person")} onClick={() => { setClosed(false); setView("person"); setOwner(""); }}>Por comercial</button>}
          <button style={segItem(mode === "closed")} onClick={() => setClosed(true)}>Fechadas</button>
        </div>
        {isAdmin && mode !== "person" && (
          <label style={{ ...segWrap, padding: "0 6px 0 12px", height: 36, gap: 8, color: c.ink }}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" style={{ fill: "none", stroke: "currentColor", strokeWidth: 1.7 }}><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a6 6 0 0 1 16 0v1" /></svg>
            <select aria-label="Comercial" value={owner} onChange={(e) => setOwner(e.target.value)} style={{ border: 0, background: "transparent", color: c.ink, fontFamily: "inherit", fontSize: 14, fontWeight: 700, height: 32, cursor: "pointer", outline: "none" }}>
              <option value="">Todos os comerciais</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
      </>, slot)}
      <h1 style={{ margin: 0, fontSize: 32, lineHeight: "38px", fontWeight: 800, letterSpacing: "-0.8px" }}>{closed ? "Oportunidades fechadas" : "Oportunidades"}</h1>
      {!closed && <PipelineNumbers me={me} key={String(rows?.length ?? 0) + owner} />}
      <ErrorText>{error}</ErrorText>
      {closed ? (
        // Guia v2: lista agrupada; Ganha a verde, Perdida a cinzento com o motivo.
        <section style={{ ...card, padding: "4px 20px" }}>
          {rows?.length === 0 && <p style={{ padding: "16px 0", color: c.muted, margin: 0 }}>Sem oportunidades fechadas nos últimos 90 dias.</p>}
          {rows?.map((o, i) => (
            <div key={o.id} style={{ display: "grid", gridTemplateColumns: "1fr auto auto", gap: 16, padding: "12px 0", borderTop: i ? `1px solid ${c.line}` : "none", fontSize: 14, alignItems: "center" }}>
              <button onClick={() => onOpenCompany(o.companyId)} style={link}>{nameCase(o.company)}</button>
              <span style={{ fontWeight: 600, color: o.stage === "won" ? c.ok : c.muted }}>{o.stageLabel}{o.stage === "lost" && o.lostReasonId ? ` · ${cat?.catalogs.reasons.find((r) => r.id === o.lostReasonId)?.label ?? ""}` : ""}</span>
              <span style={{ color: c.faint }}>{o.closedAt ? fmtDate(o.closedAt) : ""}{isAdmin ? ` · ${o.owner}` : ""}</span>
            </div>
          ))}
        </section>
      ) : view === "person" && isAdmin ? (
        <PorComercial rows={rows ?? []} people={people.filter((p) => p.role !== "admin" || (rows ?? []).some((o) => o.ownerId === p.id))} onOpen={(o) => setOpenId(o.id)} />
      ) : (
        <div style={{ overflowX: "auto", flex: 1, minHeight: 0 }}>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${OPEN.length}, minmax(200px, 1fr))`, gap: 14, alignItems: "stretch", minWidth: 1040, minHeight: "100%" }}>
            {OPEN.map((s) => {
              const list = rows?.filter((o) => o.stage === s.id) ?? [];
              return (
                <section key={s.id} aria-label={s.label}
                  onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver(s.id); } }}
                  onDragLeave={() => setOver((x) => (x === s.id ? null : x))}
                  onDrop={(e) => { e.preventDefault(); setOver(null); const o = rows?.find((x) => x.id === dragId); setDragId(null); if (o) move(o, s.id); }}
                  style={{ background: c.fill, borderRadius: 18, padding: 12, display: "flex", flexDirection: "column", gap: 10, minHeight: 420, outline: over === s.id ? `2px solid ${c.accent}` : "none", outlineOffset: -2 }}>
                  <div style={{ padding: "6px 6px 4px", display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ display: "flex", alignItems: "baseline", gap: 8 }}><b style={{ fontSize: 15 }}>{s.label}</b><span style={{ fontSize: 13, color: c.faint, fontWeight: 600 }}>{list.length}</span></span>
                    <span style={{ fontSize: 13, color: c.muted, fontVariantNumeric: "tabular-nums" }}>{eur(list.reduce((a, o) => a + value(o), 0)).replace(",00 €", " €")} /mês</span>
                  </div>
                  {list.map((o) => (
                    <OppCard key={o.id} o={o} photo={o.ownerPhoto ?? photoOf(o.ownerId)} showOwner={isAdmin} dragging={dragId === o.id}
                      onDrag={(on) => setDragId(on ? o.id : null)} onOpen={() => setOpenId(o.id)} actions={actions(o)} />
                  ))}
                </section>
              );
            })}
          </div>
        </div>
      )}
      {opened && <OppPanel o={opened} photo={opened.ownerPhoto ?? photoOf(opened.ownerId)} actions={actions(opened)} autoCall={autoCall === opened.id} onCalled={() => { setAutoCall(null); load(); }} onClose={() => { setOpenId(null); setAutoCall(null); }} />}
      {dialog?.kind === "activity" && <Activity o={dialog.o} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {dialog?.kind === "client" && <ToClient o={dialog.o} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {dialog?.kind === "win" && <Win o={dialog.o} onClose={() => setDialog(null)} onDone={() => { setDialog(null); setOpenId(null); load(); }} />}
      {dialog?.kind === "move" && <Move o={dialog.o} initial={dialog.stage} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {dialog?.kind === "lose" && cat && <Lose o={dialog.o} reasons={cat.catalogs.reasons.filter((r) => r.active)} onClose={() => setDialog(null)} onDone={() => { setDialog(null); setOpenId(null); load(); }} />}
    </>
  );
}

const link = { border: 0, background: "none", padding: 0, cursor: "pointer", fontWeight: 700, fontSize: 14, color: c.ink, textAlign: "left" as const, fontFamily: "inherit" };
type CardActions = { activity: () => void; client: () => void; move: (stage: string) => void; call: () => void; sheet: () => void; win: () => void; lose: () => void };

const ICON = {
  activity: "M4 5h16v11H8l-4 4z", client: "M8 5v14M12 5v14M5 5h2v14H5zM16 5h3v14h-3z", move: "M9 6l6 6-6 6",
  call: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2", sheet: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  meet: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5", follow: "M12 7v5l3 2M21 12a9 9 0 1 1-9-9", win: "M12 5v14M5 12h14", lose: "M3 15c5-4 13-4 18 0l-2 3-3-1v-2.5a11 11 0 0 0-8 0V17l-3 1z",
};
const Ico = ({ d }: { d: string }) => <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: "0 0 17px", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" }}><path d={d} /></svg>;

/** Menu de contexto do cartão (guia v2): «⋯» ao passar o rato ou clique direito; «Mudar etapa» abre as etapas ao lado. */
function OppMenu({ o, at, actions, onClose }: { o: Opportunity; at: { x: number; y: number }; actions: CardActions; onClose: () => void }) {
  const [sub, setSub] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const out = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    setTimeout(() => document.addEventListener("mousedown", out), 0); window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); window.removeEventListener("keydown", esc); };
  }, []);
  const left = Math.min(at.x, window.innerWidth - 480), top = Math.min(at.y, window.innerHeight - 330);
  const item = (key: keyof typeof ICON, label: string, fn: () => void, opts: { danger?: boolean; hot?: boolean; arrow?: boolean } = {}) => (
    <button role="menuitem" onMouseEnter={() => setSub(key === "move")} onClick={() => { if (key === "move") { setSub(true); return; } onClose(); fn(); }}
      style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", border: 0, borderRadius: 8, padding: "8px 10px", cursor: "pointer", fontFamily: "inherit", fontSize: 14, textAlign: "left", background: opts.hot ? c.accent : "transparent", color: opts.hot ? "#FFFFFF" : opts.danger ? c.danger : c.ink }}>
      <Ico d={ICON[key]} /><span style={{ flex: 1 }}>{label}</span>{opts.arrow && <Ico d="M9 6l6 6-6 6" />}
    </button>
  );
  return createPortal(
    <div ref={ref} role="menu" aria-label={`Ações · ${o.company}`} style={{ position: "fixed", left, top, zIndex: 95, display: "flex", alignItems: "flex-start", gap: 4 }}>
      <div style={{ width: 230, background: c.card, borderRadius: 14, boxShadow: c.shadow, padding: 6, display: "flex", flexDirection: "column" }}>
        {item("activity", "Registar atividade", actions.activity)}
        {item("client", "Em cliente", actions.client)}
        {item("move", "Mudar etapa", () => undefined, { hot: sub, arrow: true })}
        {item("call", "Ligar", actions.call)}
        {item("sheet", "Ver ficha", actions.sheet)}
        <div style={{ height: 1, background: c.line, margin: "4px 8px" }} />
        {item("win", "Marcar como ganha", actions.win)}
        {item("lose", "Marcar como perdida", actions.lose, { danger: true })}
      </div>
      {sub && (
        <div role="menu" aria-label="Mudar etapa" style={{ marginTop: 84, width: 200, background: c.card, borderRadius: 14, boxShadow: c.shadow, padding: 6 }}>
          {OPEN.map((st) => (
            <button key={st.id} role="menuitemradio" aria-checked={o.stage === st.id} onClick={() => { onClose(); actions.move(st.id); }}
              style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", border: 0, borderRadius: 8, padding: "8px 10px", cursor: "pointer", fontFamily: "inherit", fontSize: 14, textAlign: "left", background: "transparent", color: c.ink }}>
              <span style={{ width: 16, color: c.accent }}>{o.stage === st.id ? "✓" : ""}</span>{st.label}
            </button>
          ))}
        </div>
      )}
    </div>, document.body);
}

/** Cartão do quadro (guia v2): só informação, sem botões; «⋯» aparece ao passar o rato. */
function OppCard({ o, photo, showOwner, onOpen, actions, onDrag, dragging }: { o: Opportunity; photo: string | null; showOwner: boolean; onDrag: (on: boolean) => void; dragging: boolean; onOpen: () => void; actions: CardActions }) {
  const [hover, setHover] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const v = value(o);
  return (
    <article draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", o.id); onDrag(true); }} onDragEnd={() => onDrag(false)}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onClick={onOpen}
      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}
      title="Carregue para abrir · arraste para mudar de etapa" style={{ position: "relative", background: c.raised, borderRadius: 16, padding: "16px 16px 14px", display: "flex", flexDirection: "column", gap: 4, cursor: "pointer", opacity: dragging ? 0.5 : 1, boxShadow: "0 1px 2px rgba(0,0,0,.05)" }}>
      <b style={{ fontSize: 15, lineHeight: "19px", paddingRight: 26 }}>{nameCase(o.company)}</b>
      <span style={{ fontSize: 13, color: c.muted }}>{o.services || (o.l2bMonthly ? `L2B ${fmtEur(o.l2bMonthly)}` : "—")}</span>
      <span style={{ marginTop: 8, fontVariantNumeric: "tabular-nums" }}>{v ? <><b style={{ fontSize: 22, letterSpacing: "-0.3px" }}>{money(v)}</b><span style={{ fontSize: 13, color: c.muted }}> €/mês</span></> : <span style={{ fontSize: 13, color: c.faint }}>Sem valor proposto</span>}</span>
      <span style={{ fontSize: 12.5, color: c.faint }}>OP {o.nosOp ?? "—"}</span>
      <span style={{ marginTop: 8, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 32 }}>
        <OppState o={o} />
        {showOwner && <Avatar name={o.owner} photo={photo} size={30} />}
      </span>
      {(hover || menu) && (
        <button aria-label={`Ações · ${o.company}`} title="Ações" onClick={(e) => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 6 }); }}
          style={{ position: "absolute", top: 12, right: 10, width: 30, height: 30, borderRadius: 999, border: menu ? `2px solid ${c.accent}` : 0, background: c.fill, color: c.ink, cursor: "pointer", fontSize: 16, fontWeight: 800, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>⋯</button>
      )}
      {menu && <span onClick={(e) => e.stopPropagation()}><OppMenu o={o} at={menu} actions={actions} onClose={() => setMenu(null)} /></span>}
    </article>
  );
}

/**
 * Chamada a partir da oportunidade (02 dez): liga pelo telemóvel BASECOM (ou pelo computador), sem script nem resultado
 * de campanha. Ao desligar — ou quando o telemóvel avisa que acabou — abre logo a caixa da nota de feedback, com
 * «Guardar nota», «Ganha» e «Perdida». A nota fica no histórico e recomeça a contagem dos sete dias.
 */
function OppCall({ o, actions, onDone }: { o: Opportunity; actions: CardActions; onDone: () => void }) {
  const [call, setCall] = useState<{ id: string; phone: string } | null>(null);
  const [ended, setEnded] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const [, tick] = useState(0);
  const [at] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  useCallEnd(call?.id ?? null, !!call && !ended, () => setEnded(true));
  useEffect(() => {
    if (started.current) return; started.current = true;
    (async () => {
      try {
        const co = await api.company(o.companyId);
        const valid = co.contacts.filter((x) => x.kind === "phone" && x.status === "valid").sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
        // 02 dez: telemóveis primeiro (regra configurável).
        const mf = await api.catalogs().then((x) => x.catalogs.attempts.mobileFirst !== false).catch(() => true);
        const ph = orderPhones(valid.map((x) => ({ ...x, phoneType: x.phoneType })), mf)[0];
        if (!ph) { setErr("Esta empresa não tem telefone válido."); return; }
        const r = await api.startCall({ companyId: o.companyId, contactId: ph.id, source: "oportunidade" });
        if (!r.viaPhone) dialOnComputer(ph.value);
        setCall({ id: r.id, phone: ph.value });
      } catch (e) { setErr((e as Error).message); }
    })();
  }, []);
  const secs = Math.floor((Date.now() - at) / 1000);
  const close = async (then?: () => void) => {
    if (!call) { onDone(); then?.(); return; }
    setBusy(true); setErr("");
    try { await api.callNoResult(call.id, note.trim() || undefined, o.id); onDone(); then?.(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const box = { ...card, padding: "16px 18px", display: "flex", flexDirection: "column" as const, gap: 12 };
  if (!ended) return (
    <section aria-label="Chamada" style={{ ...box, flexDirection: "row", alignItems: "center" }}>
      <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 999, background: c.ok }} />
      <span style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        <b style={{ fontSize: 15 }}>{call ? `Em chamada · ${formatPhone(call.phone)}` : err ? "Não foi possível ligar" : "A ligar…"}</b>
        <span style={{ fontSize: 13, color: err ? c.danger : c.muted }}>{err || `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")} · sem resultado de campanha`}</span>
      </span>
      {call ? <button style={{ ...btnDark, height: 40, background: c.danger, color: "#FFFFFF" }} onClick={() => api.endCall(call.id).catch(() => undefined).finally(() => setEnded(true))}>Desligar</button>
        : <button style={{ ...btn, height: 40 }} onClick={onDone}>Fechar</button>}
    </section>
  );
  return (
    <section aria-label="Nota de feedback" style={box}>
      <b style={{ fontSize: 16 }}>Chamada terminada · nota de feedback</b>
      <textarea autoFocus aria-label="Nota de feedback" placeholder="Ex.: cliente vai analisar a proposta com o sócio; ligar na sexta" value={note} onChange={(e) => setNote(e.target.value)}
        style={{ ...input, background: c.card, height: 84, padding: 12, resize: "vertical", lineHeight: "20px" }} />
      <span style={{ fontSize: 12.5, color: c.muted }}>Opcional. Fica no histórico e recomeça a contagem dos sete dias.</span>
      {err && <span style={{ fontSize: 13, color: c.danger }}>{err}</span>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button style={{ ...btnDark, height: 40 }} disabled={busy} onClick={() => close()}>{note.trim() ? "Guardar nota" : "Fechar sem nota"}</button>
        <span style={{ flex: 1 }} />
        <button style={{ ...btn, height: 40, background: c.card, color: c.ok, fontWeight: 700 }} disabled={busy} onClick={() => close(actions.win)}>Ganha</button>
        <button style={{ ...btn, height: 40, background: c.card, color: c.danger, fontWeight: 700 }} disabled={busy} onClick={() => close(actions.lose)}>Perdida</button>
      </div>
    </section>
  );
}

/** Oportunidade aberta (maqueta «Oportunidade aberta»): painel lateral com o valor, as etapas, as ações, os detalhes e o histórico. */
function OppPanel({ o, photo, actions, onClose, autoCall, onCalled }: { o: Opportunity; photo: string | null; actions: CardActions; onClose: () => void; autoCall?: boolean; onCalled: () => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [rev, setRev] = useState(0);
  const [calling, setCalling] = useState(!!autoCall);
  // «Ver ficha» com o painel aberto (por exemplo durante a chamada): o painel passa para trás da ficha
  // e volta à frente quando a ficha fecha. A chamada continua.
  const [behind, setBehind] = useState(false);
  const [meeting, setMeeting] = useState(false);
  const [follow, setFollow] = useState(false);
  useEffect(() => { if (autoCall) setCalling(true); }, [autoCall]);
  useEffect(() => { api.company(o.companyId).then((d) => setNotes(d.notes.slice(0, 8))).catch(() => setNotes([])); }, [o.companyId, o.stage, rev]);
  // Durante a chamada (e na nota de feedback) o painel não fecha com Escape nem com um clique fora.
  const callingRef = useRef(calling); callingRef.current = calling;
  const behindRef = useRef(behind); behindRef.current = behind;
  const safeClose = () => { if (!callingRef.current) onClose(); };
  // Com a ficha aberta por cima, o Escape fecha só a ficha.
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !behindRef.current) safeClose(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, []);
  const idx = OPEN.findIndex((s) => s.id === o.stage);
  const row = (k: string, v: ReactNode, i: number) => (
    <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 0", borderTop: i ? `1px solid ${c.line}` : "none", fontSize: 14 }}>
      <span style={{ color: c.muted }}>{k}</span><b style={{ fontWeight: 600, textAlign: "right" }}>{v}</b>
    </div>
  );
  const types = o.saleTypes ? Object.entries(o.saleTypes).filter(([, v]) => v != null) : [];
  const pillBtn = (key: keyof typeof ICON, label: string, fn: () => void, primary = false) => (
    <button onClick={fn} style={{ ...(primary ? btnDark : btn), display: "inline-flex", alignItems: "center", gap: 8 }}><Ico d={ICON[key]} />{label}</button>
  );
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Oportunidade · ${o.company}`} onClick={safeClose} onMouseDown={() => setBehind(false)} style={{ position: "fixed", inset: 0, zIndex: behind ? 45 : 65, background: "rgba(0,0,0,0.28)", display: "flex", justifyContent: "flex-end" }}>
      <aside onClick={(e) => e.stopPropagation()} style={{ width: 640, maxWidth: "94vw", height: "100%", background: c.card, boxShadow: c.shadow, padding: "22px 30px 24px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 18, overflow: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button onClick={safeClose} disabled={calling} style={{ ...btnLink, fontSize: 15, display: "inline-flex", alignItems: "center", gap: 6 }}>‹ Oportunidades</button>
          <button onClick={safeClose} disabled={calling} aria-label="Fechar" style={{ width: 32, height: 32, borderRadius: 999, border: 0, background: c.fill, color: c.muted, cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 14, color: c.muted, fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }}>Oportunidade{o.nosOp ? <> · OP {o.nosOp} <CopyButton text={o.nosOp} /></> : " · sem OP"}</span>
          <h2 style={{ margin: 0, fontSize: 28, lineHeight: "33px", fontWeight: 800, letterSpacing: "-0.6px" }}>{nameCase(o.company)}</h2>
          <span style={{ marginTop: 6, fontVariantNumeric: "tabular-nums" }}>{value(o) ? <><b style={{ fontSize: 40, letterSpacing: "-1px" }}>{money(value(o))} €</b><span style={{ fontSize: 16, color: c.muted }}>/mês</span></> : <span style={{ color: c.muted }}>Sem valor proposto</span>}</span>
        </div>
        {/* Etapas: barra laranja até à etapa atual. */}
        <div role="list" aria-label="Etapa" style={{ display: "grid", gridTemplateColumns: `repeat(${OPEN.length}, 1fr)`, gap: 6 }}>
          {OPEN.map((s, i) => (
            <button key={s.id} role="listitem" onClick={() => actions.move(s.id)} title={`Mudar para ${s.label}`} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", textAlign: "left", display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ height: 4, borderRadius: 999, background: i <= idx ? c.accent : c.fill }} />
              <span style={{ fontSize: 12.5, color: i === idx ? c.ink : c.muted, fontWeight: i === idx ? 700 : 500 }}>{s.label}</span>
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {pillBtn("activity", "Registar atividade", actions.activity, true)}
          {pillBtn("client", "Em cliente", actions.client)}
          {!calling && pillBtn("call", "Ligar", () => setCalling(true))}
          {pillBtn("sheet", "Ver ficha", () => { setBehind(true); actions.sheet(); })}
          {pillBtn("follow", "Follow-up", () => setFollow(true))}
          {pillBtn("meet", "Agendar reunião", () => setMeeting(true))}
          {follow && <FollowUpDialog companyId={o.companyId} company={nameCase(o.company)} opportunityId={o.id} onClose={() => setFollow(false)} onDone={() => { setFollow(false); setRev((x) => x + 1); onCalled(); }} />}
          {meeting && <FieldMeetingDialog companyId={o.companyId} company={nameCase(o.company)} onClose={() => setMeeting(false)} onDone={() => setRev((x) => x + 1)} />}
        </div>
        {calling && <OppCall o={o} actions={actions} onDone={() => { setCalling(false); setRev((x) => x + 1); onCalled(); }} />}
        <div style={{ display: "grid", gridTemplateColumns: types.length ? "1fr 1fr" : "1fr", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={sectionLabel}>Detalhes</span>
            <div style={{ ...card, padding: "2px 18px" }}>
              {[
                ["Responsável", <span key="r" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>{o.owner}<Avatar name={o.owner} photo={photo} size={22} /></span>],
                ["Próxima tarefa", o.nextTaskAt ? fmtDate(o.nextTaskAt) : "—"],
                ["Estado", <OppState key="s" o={o} />],
                ["Criada", fmtDate(o.createdAt)],
                ...(o.l2bMonthly ? [["L2B do cliente", `${fmtEur(o.l2bMonthly)}/mês`]] : []),
              ].map(([k, v], i) => row(k as string, v as ReactNode, i))}
            </div>
          </div>
          {types.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={sectionLabel}>Serviços propostos</span>
              <div style={{ ...card, padding: "2px 18px" }}>
                {o.services && row("Serviços", o.services, 0)}
                {types.map(([t, v], i) => row(t, `${fmtEur(v)}/mês`, i + (o.services ? 1 : 0)))}
              </div>
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={sectionLabel}>Histórico</span>
          {notes === null ? <span style={{ fontSize: 13, color: c.muted }}>A carregar…</span> : notes.length === 0 ? <span style={{ fontSize: 13, color: c.muted }}>Sem histórico.</span> : notes.map((n) => (
            <div key={n.id} style={{ display: "grid", gridTemplateColumns: "70px 1fr", gap: 12, padding: "10px 0", borderTop: `1px solid ${c.line}`, fontSize: 14 }}>
              <span style={{ color: c.faint }}>{new Date(n.at).toLocaleDateString("pt-PT", { day: "numeric", month: "short" }).replace(".", "")}</span><span>{n.text}</span>
            </div>
          ))}
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <button onClick={actions.win} style={{ ...btn, height: 46, borderRadius: 14, color: c.ok, fontWeight: 700 }}>Marcar como ganha</button>
          <button onClick={actions.lose} style={{ ...btn, height: 46, borderRadius: 14, color: c.danger, fontWeight: 700 }}>Marcar como perdida</button>
        </div>
      </aside>
    </div>, document.body);
}

/** Pipeline por comercial (Administrador e Chefe de Equipa): uma linha por pessoa, com os cartões em cada etapa. */
function PorComercial({ rows, people, onOpen }: { rows: Opportunity[]; people: { id: string; name: string; photo: string | null }[]; onOpen: (o: Opportunity) => void }) {
  const owners = people.filter((p) => rows.some((o) => o.ownerId === p.id));
  if (!owners.length) return <section style={{ ...card, padding: 24, color: c.muted }}>Sem oportunidades em curso.</section>;
  return (
    <div style={{ overflowX: "auto" }}>
      <div style={{ minWidth: 1200, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "240px repeat(5, minmax(0, 1fr))", gap: 10 }}>
          <span />
          {OPEN.map((s) => <div key={s.id} style={{ height: 32, padding: "0 6px", display: "flex", alignItems: "center", fontSize: 15, fontWeight: 700 }}>{s.label}</div>)}
        </div>
        {owners.map((p) => {
          const mine = rows.filter((o) => o.ownerId === p.id);
          const lateN = mine.filter((o) => o.alert?.level === "late").length, warnN = mine.filter((o) => o.alert?.level === "warn").length;
          return (
            <div key={p.id} style={{ display: "grid", gridTemplateColumns: "240px repeat(5, minmax(0, 1fr))", gap: 10, alignItems: "stretch" }}>
              <div style={{ ...card, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 10 }}><Avatar name={p.name} photo={p.photo} size={44} /><b style={{ fontSize: 15 }}>{p.name}</b></span>
                <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
                  <div><dt style={{ fontSize: 11, color: c.muted }}>Abertas</dt><dd style={{ margin: 0, fontWeight: 800, fontSize: 17 }}>{mine.length}</dd></div>
                  <div><dt style={{ fontSize: 11, color: c.muted }}>Atrasadas · alerta</dt><dd style={{ margin: 0, fontWeight: 800, fontSize: 15, color: lateN ? c.danger : c.ink }}>{lateN} · {warnN}</dd></div>
                  <div style={{ gridColumn: "span 2" }}><dt style={{ fontSize: 11, color: c.muted }}>Valor mensal</dt><dd style={{ margin: 0, fontWeight: 800, fontSize: 15 }}>{eur(mine.reduce((a, o) => a + value(o), 0))}</dd></div>
                </dl>
              </div>
              {OPEN.map((s) => {
                const list = mine.filter((o) => o.stage === s.id);
                return (
                  <div key={s.id} style={{ background: c.fill, borderRadius: 16, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                    <span style={{ fontSize: 11, color: c.muted }}>{list.length} · {eur(list.reduce((a, o) => a + value(o), 0))}</span>
                    {list.map((o) => {
                      return (
                        <button key={o.id} onClick={() => onOpen(o)} style={{ border: 0, borderRadius: 12, background: c.raised, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 5, cursor: "pointer", textAlign: "left", fontFamily: "inherit", color: c.ink }}>
                          <b style={{ fontSize: 13.5, lineHeight: "17px" }}>{nameCase(o.company)}</b>
                          <span style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center" }}>
                            <OppState o={o} />
                            <span style={{ fontSize: 12, color: c.muted }}>{o.proposedValue ? eur(value(o)) : ""}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Activity({ o, onClose, onDone }: { o: Opportunity; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  return (
    <Modal title={`Registar atividade · ${o.company}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span style={{ fontSize: 13, color: c.muted }}>Uma atividade relevante recomeça a contagem dos sete dias e fica no histórico da empresa.</span>
        <Field label="O que aconteceu"><input style={input} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: cliente pediu nova simulação com 5 linhas" /></Field>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={text.trim().length < 3} onClick={() => api.opportunityActivity(o.id, text).then(onDone).catch((e) => setErr(e.message))}>Registar</button>
        </div>
      </div>
    </Modal>
  );
}

const NEEDS_OP = ["proposal", "negotiation", "documents", "won"];
/** OP da NOS: 7 algarismos. */
function OpField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Field label="OP (7 algarismos) · obrigatória a partir de Proposta enviada"><input aria-label="OP" style={{ ...input, width: 180, letterSpacing: ".08em", fontWeight: 700 }} inputMode="numeric" maxLength={7} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} placeholder="7123456" /></Field>;
}

function Move({ o, initial, onClose, onDone }: { o: Opportunity; initial?: string; onClose: () => void; onDone: () => void }) {
  const [stage, setStage] = useState(initial ?? o.stage);
  const [comment, setComment] = useState("");
  const [op, setOp] = useState("");
  const [err, setErr] = useState("");
  const askOp = NEEDS_OP.includes(stage) && !o.nosOp;
  return (
    <Modal title={`Mudar de etapa · ${o.company}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {OPEN.map((s) => <button key={s.id} onClick={() => setStage(s.id)} style={{ ...btn, height: 34, fontSize: 13, background: stage === s.id ? c.ink : c.card, color: stage === s.id ? c.onInk : c.ink }}>{s.label}</button>)}
        </div>
        {askOp && <OpField value={op} onChange={setOp} />}
        <Field label="Comentário (opcional)"><input style={input} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={stage === o.stage || (askOp && op.length !== 7)} onClick={() => api.moveOpportunity(o.id, stage, comment || undefined, askOp ? op : undefined).then(onDone).catch((e) => setErr(e.message))}>Mudar</button>
        </div>
      </div>
    </Modal>
  );
}

/** 26 nov: do cartão direto para «Em cliente», com a empresa e a OP do cartão; a OP só se escreve uma vez. */
function ToClient({ o, onClose, onDone }: { o: Opportunity; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<"proposal" | "sale">(o.stage === "documents" ? "sale" : "proposal");
  const [op, setOp] = useState("");
  const [err, setErr] = useState("");
  const pill = (on: boolean) => ({ ...btn, height: 40, background: on ? c.ink : c.card, color: on ? c.onInk : c.ink, borderColor: on ? c.ink : c.line });
  const code = o.nosOp ?? op;
  return (
    <Modal title={`Em cliente · ${o.company}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div role="radiogroup" aria-label="Proposta ou venda" style={{ display: "flex", gap: 8 }}>
          <button type="button" role="radio" aria-checked={kind === "proposal"} style={pill(kind === "proposal")} onClick={() => setKind("proposal")}>Proposta</button>
          <button type="button" role="radio" aria-checked={kind === "sale"} style={pill(kind === "sale")} onClick={() => setKind("sale")}>Venda</button>
        </div>
        {o.nosOp ? <span style={{ fontSize: 14 }}>OP <b>{o.nosOp}</b></span> : <OpField value={op} onChange={setOp} />}
        <span style={{ fontSize: 12, color: c.muted }}>Começa a contar o tempo Em cliente. No fim, «Guardar e fechar» ou «Cliente desistiu».</span>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={code.length !== 7} onClick={() => api.startClient({ companyId: o.companyId, kind, opCode: code }).then(onDone).catch((e) => setErr(e.message))}>Começar Em cliente</button>
        </div>
      </div>
    </Modal>
  );
}

/** Ganha (23 nov): OP e valor da venda ao cêntimo (vem da proposta; o comercial confirma ou corrige). */
export function Win({ o, onClose, onDone, submit }: { o: Opportunity; onClose: () => void; onDone: (sold?: { soldTypes: Record<string, number>; nosOp: string | null }) => void;
  /** 14/12/2026: seguimento da reunião grava pela marcação (a oportunidade pode ainda não existir). */
  submit?: (soldTypes: Record<string, number | undefined>, nosOp: string | undefined, l2b: L2BInput | undefined, services: Record<string, number>) => Promise<unknown> }) {
  const fmt = (n: number) => n.toFixed(2).replace(".", ",");
  const [types, setTypes] = useState<TypesDraft>(() => Object.fromEntries(Object.entries(o.saleTypes ?? {}).map(([k, v]) => [k, fmt(Number(v))])) as TypesDraft);
  const [op, setOp] = useState("");
  const [ok, setOk] = useState(false);
  const [l2b, setL2b] = useState<L2BDraft>(emptyL2B(36));
  const [services, setServices] = useState<ServicesDraft>({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const nums = typesToNumbers(types);
  const typesErr = saleTypesError(nums);
  const total = Object.values(nums).reduce((a, v) => a + (v ?? 0), 0);
  const ready = !typesErr && ok && (o.nosOp || op.length === 7) && l2bReady(l2b, { contract: true }) && Object.keys(services).length > 0;
  return (
    <Modal title={`Ganha · ${o.company}`} onClose={onClose} width={640}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {o.nosOp ? <span style={{ fontSize: 13 }}>OP <b>{o.nosOp}</b></span> : <OpField value={op} onChange={setOp} />}
        {o.proposedValue && <span style={{ fontSize: 13, color: c.muted }}>Proposta: {eur(Number(o.proposedValue))} ponderado. Confirme ou corrija os valores ponderados da venda, ao cêntimo.</span>}
        <SaleTypesPicker types={types} setTypes={(f) => { setOk(false); setTypes(f); }} weighted />
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, fontWeight: 600 }}>
          <input type="checkbox" checked={ok} disabled={!!typesErr} onChange={(e) => setOk(e.target.checked)} /> Confirmo a venda: {eur(total)} ponderado
        </label>
        <ServicesPicker value={services} onChange={setServices} />
        <L2BFields value={l2b} onChange={setL2b} need={{ contract: true }} title="Cliente depois da venda (atualiza a ficha)" />
        <span style={{ fontSize: 12, color: c.muted }}>A venda fica logo registada em «Vendas e ativações» com estes valores. Se a empresa não tiver carteira, passa para a carteira de {o.owner}. Conta como venda no dia de hoje.</span>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={!ready || busy} onClick={() => { setBusy(true); (submit ?? ((t, p, l, sv) => api.winOpportunity(o.id, t, p, l, sv)))(nums, o.nosOp ? undefined : op, l2bValue(l2b), servicesToNumbers(services)).then(() => onDone({ soldTypes: nums as Record<string, number>, nosOp: o.nosOp ?? op })).catch((e) => setErr(e.message)).finally(() => setBusy(false)); }}>Marcar como Ganha</button>
        </div>
      </div>
    </Modal>
  );
}

export function Lose({ o, reasons, onClose, onDone, title, submit, button = "Marcar como perdida", afterProposal, nn }: { o: { company: string; id?: string; stage?: string; nn?: boolean }; reasons: Reason[]; onClose: () => void; onDone: () => void; title?: string; button?: string;
  /** 25 nov: depois de proposta (ou no Em cliente) pede a informação do cliente (L2B). */
  afterProposal?: boolean;
  /** 30 nov: NN (cliente novo) não tem L2B — não se pede a mensalidade nem os meses que faltam. */
  nn?: boolean;
  submit?: (reasonId: string, comment: string | undefined, extra: { operator: string; date: string } | undefined, l2b?: L2BInput) => Promise<unknown> }) {
  const [l2b, setL2b] = useState<L2BDraft>(emptyL2B());
  const [reason, setReason] = useState<Reason | null>(null);
  const [comment, setComment] = useState("");
  const [err, setErr] = useState("");
  const [operator, setOperator] = useState("");
  const [date, setDate] = useState("");
  // Outra operadora (igual à recusa): operadora e data de fim; contacto automático X meses antes.
  const byOperator = reason?.effect === "loyalty_end" || reason?.effect === "new_contract";
  const recentNos = reason?.effect === "recent_nos";
  const askL2B = recentNos || (!(nn || o.nn) && (!!afterProposal || ["proposal", "negotiation", "documents"].includes(o.stage ?? "")));
  const ok = !!reason && (reason.effect !== "other" || comment.trim().length > 0) && (!byOperator || (!!operator && !!date)) && (!askL2B || l2bReady(l2b, { contract: recentNos, left: true }));
  return (
    <Modal title={title ?? `Oportunidade perdida · ${o.company}`} onClose={onClose} width={620}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="Motivo (obrigatório)">
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{reasons.map((r) => <button key={r.id} onClick={() => setReason(r)} style={{ ...btn, height: 32, fontSize: 12, background: reason?.id === r.id ? c.ink : c.card, color: reason?.id === r.id ? c.onInk : c.ink }}>{r.label}</button>)}</div>
        </Field>
        {byOperator && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, border: `1px solid ${c.line}`, borderRadius: 12 }}>
            <Field label="Operadora atual (obrigatório)"><div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{["NOS", "MEO", "Vodafone", "DIGI", "NOWO", "Outra", "NS/NR"].map((op) => <button key={op} onClick={() => setOperator(op)} style={{ ...btn, height: 30, fontSize: 12, background: operator === op ? c.ink : c.card, color: operator === op ? c.onInk : c.ink }}>{op}</button>)}</div></Field>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Field label="Fim de fidelização (obrigatório)"><DatePicker value={date === "NS/NR" ? "" : date} onChange={setDate} disabled={date === "NS/NR"} width={200} ariaLabel="Fim de fidelização" /></Field>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, fontWeight: 600, alignSelf: "flex-end", height: 40 }}><input type="checkbox" checked={date === "NS/NR"} onChange={(e) => setDate(e.target.checked ? "NS/NR" : "")} /> Cliente não refere (NS/NR)</label>
            </div>
            {operator && date && <span style={{ fontSize: 13, padding: "8px 12px", background: c.brandSoft, borderRadius: 10 }}>{operatorRefusalNote(operator, date, reason!.monthsBefore ?? 4, reason!.unknownMonths ?? 6)}</span>}
          </div>
        )}
        {reason && askL2B && <L2BFields value={l2b} onChange={setL2b} need={{ contract: recentNos, left: true }} recent={recentNos} contactAfterMonths={reason.contactAfterMonths ?? 8} title={recentNos ? "Fidelizado recentemente: informação do cliente" : "Perdida depois de proposta: informação do cliente"} />}
        <Field label={reason?.effect === "other" ? "Descrição (obrigatória)" : "Comentário"}><input style={input} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        {reason && !byOperator && !recentNos && <span style={{ fontSize: 13, padding: "8px 12px", background: c.brandSoft, borderRadius: 10 }}>{reason.effect === "company_closed" ? "A empresa fica encerrada e sai de todas as campanhas." : reason.effect === "cooldown" ? `Volta a poder entrar em campanhas daqui a ${reason.days} dias.` : "Volta a poder entrar em campanhas daqui a seis meses."}</span>}
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={{ ...btnDark, background: c.danger, borderColor: c.danger }} disabled={!ok} onClick={() => (submit ?? ((r, cm, x, l) => api.loseOpportunity(o.id!, r, cm, x, l)))(reason!.id, comment || undefined, byOperator ? { operator, date } : undefined, askL2B ? l2bValue(l2b) : undefined).then(onDone).catch((e) => setErr(e.message))}>{button}</button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Números do Pipeline (20 nov): N.º de OPs abertas, valor, ganhos e perdidos do ciclo, em atraso.
 * Comercial e Chefe de Equipa em pontos (plano comissional); Administrador em € pela Receita NOS.
 * Chefe de Equipa: por comercial e por equipa. Administrador: por comercial, por equipa e total.
 */
function PipelineNumbers({ me }: { me: User }) {
  const [s, setS] = useState<PipelineStats | null>(null);
  const [by, setBy] = useState<"total" | "user" | "team">("total");
  useEffect(() => { api.pipelineStats().then(setS).catch(() => undefined); }, []);
  if (!s) return null;
  const fmt = (v: number) => (s.metric === "eur" ? eur(v) : `${fmtInt(v)} pts`);
  const unit = s.metric === "eur" ? "Receita NOS ponderada" : "pontos do plano";
  // Guia v2: números grandes sobre rótulos pequenos, em linha; só «Em atraso» fica vermelho (quando é um problema).
  const tiles: [string, string, string, boolean][] = [
    ["Abertas", String(s.total.open), `${fmt(s.total.openValue)} em pipeline`, false],
    ["Pipeline", fmt(s.total.openValue), unit, false],
    ["Ganhas no ciclo", `${s.total.won} · ${fmt(s.total.wonValue)}`, s.cycle, false],
    ["Perdidas", `${s.total.lost} · ${fmt(s.total.lostValue)}`, s.cycle, false],
    ["Em atraso", String(s.total.late), "sem atividade há 7 dias ou mais", s.total.late > 0],
  ];
  const lead = me.role !== "sales";
  const rows: (PipelineAgg & { name: string; id?: string; team?: string | null })[] = by === "user" ? s.byUser : by === "team" ? s.byTeam : [];
  const th = { padding: "8px 12px", fontSize: 13, fontWeight: 600, color: c.muted, textAlign: "right" as const };
  const td = { padding: "8px 12px", fontSize: 13, textAlign: "right" as const, fontVariantNumeric: "tabular-nums" as const };
  return (
    <section aria-label="Resumo" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 48, flexWrap: "wrap", alignItems: "flex-end" }}>
        {tiles.map(([l, v, h, bad]) => (
          <div key={l} title={h} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 14, color: c.muted }}>{l}</span>
            <span style={{ fontSize: 28, lineHeight: "32px", fontWeight: 800, letterSpacing: "-0.4px", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", color: bad ? c.danger : c.ink }}>{v}</span>
          </div>
        ))}
        {lead && (
          <div role="group" aria-label="Números por" style={{ ...segWrap, marginLeft: "auto" }}>
            <button style={segItem(by === "total")} onClick={() => setBy("total")}>Total</button>
            <button style={segItem(by === "user")} onClick={() => setBy("user")}>Por comercial</button>
            <button style={segItem(by === "team")} onClick={() => setBy("team")}>Por equipa</button>
          </div>
        )}
      </div>
      {lead && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {by !== "total" && (
            <div style={{ ...card, overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={{ ...th, textAlign: "left" }}>{by === "user" ? "Comercial" : "Equipa"}</th><th style={th}>N.º de OPs</th><th style={th}>Valor em pipeline</th><th style={th}>Ganhos</th><th style={th}>Perdidos</th><th style={th}>Em atraso</th></tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.id ?? r.name} style={{ borderTop: `1px solid ${c.line}` }}>
                    <td style={{ ...td, textAlign: "left", fontWeight: 600 }}>{r.name}{r.team ? <span style={{ color: c.muted, fontWeight: 400 }}> · {r.team}</span> : null}</td>
                    <td style={td}>{r.open}</td><td style={td}>{fmt(r.openValue)}</td><td style={td}>{r.won} · {fmt(r.wonValue)}</td><td style={td}>{r.lost} · {fmt(r.lostValue)}</td>
                    <td style={{ ...td, color: r.late ? c.danger : c.ink, fontWeight: r.late ? 700 : 400 }}>{r.late}</td>
                  </tr>
                ))}{!rows.length && <tr><td colSpan={6} style={{ ...td, textAlign: "left", color: c.muted }}>Sem oportunidades.</td></tr>}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
