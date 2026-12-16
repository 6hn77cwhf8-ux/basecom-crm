import { useEffect, useState } from "react";
import { api, type CompanyRow, type TicketDetail, type TicketList, type TicketState, type User } from "../api";
import { btn, btnDark, btnLink, c, card, Chip, ErrorText, Field, fmtDate, fmtDateTime, input, Kpi, nameCase, PageHeader, td, th } from "../ui";
import { Modal } from "./Wallet";
import { DatePicker } from "./DatePicker";

export const TICKET_STATE_LABEL: Record<TicketState, string> = {
  nova: "Nova", em_tratamento: "Em tratamento", aguarda_nos: "Aguarda NOS", aguarda_cliente: "Aguarda cliente", resolvida: "Resolvida", fechada: "Fechada",
};
const STATE_TONE: Record<TicketState, "neutral" | "ok" | "warn" | "bad" | "brand"> = {
  nova: "brand", em_tratamento: "neutral", aguarda_nos: "warn", aguarda_cliente: "warn", resolvida: "ok", fechada: "neutral",
};
const textarea = { ...input, height: 84, padding: "10px 12px", resize: "vertical" as const, lineHeight: 1.4 };

/**
 * Solicitações (16/12/2026, Leonardo): o comercial vê as que criou e as suas; Chefe de Equipa e Administrador veem tudo.
 * Fecha o responsável (dono da carteira) ou o Administrador, sempre com a resolução escrita.
 */
export function Tickets({ me, onOpenCompany }: { me: User; onOpenCompany: (id: string) => void }) {
  const [data, setData] = useState<TicketList | null>(null);
  const [state, setState] = useState<string>("open");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const load = () => api.tickets({ state: state === "open" || state === "all" ? undefined : state, open: state === "open" ? "1" : undefined, type: type || undefined, q: q || undefined }).then(setData).catch((e) => setError(e.message));
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [state, type, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const lead = me.role === "admin" || me.role === "team_lead";
  const sel = { ...input, height: 34 };
  return (
    <>
      <PageHeader eyebrow={lead ? "Todas as solicitações" : "As que criou e as da sua carteira"} title="Solicitações" actions={<button style={btnDark} onClick={() => setCreating(true)}>Nova solicitação</button>} />
      {error && <ErrorText>{error}</ErrorText>}
      {data && (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(data.types.length + 1, 7)}, minmax(0, 1fr))`, gap: 10, marginBottom: 14 }}>
          <Kpi label="Abertas" value={data.counts.open} active={!type} onClick={() => setType("")} />
          {data.types.map((t) => <Kpi key={t} label={t} value={data.counts.byType[t] ?? 0} active={type === t} onClick={() => setType(type === t ? "" : t)} />)}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <input aria-label="Pesquisar" placeholder="Pesquisar NIF, empresa, nº, referência NOS…" style={{ ...sel, width: 320 }} value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Estado" style={sel} value={state} onChange={(e) => setState(e.target.value)}>
          <option value="open">Abertas (todas menos fechadas)</option>
          {(Object.keys(TICKET_STATE_LABEL) as TicketState[]).map((s) => <option key={s} value={s}>{TICKET_STATE_LABEL[s]}{data?.counts.byState[s] ? ` (${data.counts.byState[s]})` : ""}</option>)}
          <option value="all">Todas</option>
        </select>
        <select aria-label="Tipo" style={sel} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Todos os tipos</option>
          {data?.types.map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>
      <div style={{ ...card, background: c.card, overflow: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr>{["Nº", "NIF", "Empresa", "Tipo", "Resumo", "Carteira", "Estado", "Data esperada", "Alterada"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {data?.tickets.map((t) => (
              <tr key={t.id} onClick={() => setOpenId(t.id)} style={{ cursor: "pointer" }}>
                <td style={{ ...td, fontVariantNumeric: "tabular-nums" }}>{t.number}</td>
                <td style={{ ...td, fontVariantNumeric: "tabular-nums" }}>{t.nif}</td>
                <td style={{ ...td, maxWidth: 200 }}><button style={{ ...btnLink, textAlign: "left" }} onClick={(e) => { e.stopPropagation(); onOpenCompany(t.companyId); }}>{nameCase(t.companyName)}</button></td>
                <td style={td}>{t.type}</td>
                <td style={{ ...td, maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.description}>{t.description}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{t.ownerName ?? <span style={{ color: c.muted }}>Sem carteira</span>}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}><span style={{ display: "inline-flex", gap: 6 }}><Chip tone={STATE_TONE[t.state]}>{TICKET_STATE_LABEL[t.state]}</Chip>{t.stale && <Chip tone="bad">Sem movimento</Chip>}</span></td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{t.expectedOn ? fmtDate(t.expectedOn) : "—"}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }} title={fmtDateTime(t.changedAt)}>{fmtDate(t.changedAt)}</td>
              </tr>
            ))}
            {data && !data.tickets.length && <tr><td style={{ ...td, color: c.muted }} colSpan={9}>Sem solicitações com estes filtros.</td></tr>}
          </tbody>
        </table>
      </div>
      {creating && data && <NewTicket types={data.types} onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); load(); setOpenId(id); }} />}
      {openId && <TicketView id={openId} onClose={() => setOpenId(null)} onChanged={load} onOpenCompany={onOpenCompany} />}
    </>
  );
}

/** Nova solicitação: empresa (por NIF ou nome), tipo e o que o cliente pretende. Também abre a partir da ficha da empresa. */
export function NewTicket({ types, company, onClose, onDone }: { types?: string[]; company?: { id: string; name: string; nif: string }; onClose: () => void; onDone: (id: string) => void }) {
  const [list, setList] = useState<string[]>(types ?? []);
  const [co, setCo] = useState(company ?? null);
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<CompanyRow[]>([]);
  const [type, setType] = useState("");
  const [description, setDescription] = useState("");
  const [nosRef, setNosRef] = useState("");
  const [expectedOn, setExpectedOn] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!types) api.ticketTypes().then(setList).catch((e) => setError(e.message)); }, [types]);
  useEffect(() => {
    if (co || search.trim().length < 3) { setFound([]); return; }
    const t = setTimeout(() => api.companies({ q: search.trim(), limit: 8 }).then((r) => setFound(r.rows)).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [search, co]);

  async function save() {
    if (!co) return;
    setBusy(true); setError("");
    try {
      const t = await api.createTicket({ companyId: co.id, type, description, nosRef: nosRef || undefined, expectedOn: expectedOn || undefined });
      onDone(t.id);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Modal title="Nova solicitação" onClose={onClose} width={560}>
      <Field label="Empresa">
        {co
          ? <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span><strong>{nameCase(co.name)}</strong> · NIF {co.nif}</span>{!company && <button style={btnLink} onClick={() => { setCo(null); setSearch(""); }}>Mudar</button>}</div>
          : <div style={{ position: "relative" }}>
              <input autoFocus aria-label="NIF ou nome da empresa" placeholder="NIF ou nome (mín. 3 letras)" style={{ ...input, width: "100%", boxSizing: "border-box" }} value={search} onChange={(e) => setSearch(e.target.value)} />
              {found.length > 0 && (
                <div style={{ position: "absolute", top: 42, left: 0, right: 0, zIndex: 5, background: c.card, borderRadius: 12, boxShadow: c.shadow, padding: 4 }}>
                  {found.map((f) => <button key={f.id} onClick={() => setCo({ id: f.id, name: f.name, nif: f.nif })} style={{ display: "block", width: "100%", textAlign: "left", border: 0, background: "none", padding: "8px 10px", fontFamily: "inherit", fontSize: 14, cursor: "pointer", borderRadius: 8 }}>{nameCase(f.name)} <span style={{ color: c.muted }}>· {f.nif}{f.owner ? ` · ${f.owner}` : ""}</span></button>)}
                </div>
              )}
            </div>}
      </Field>
      <Field label="Tipo">
        <select aria-label="Tipo" style={input} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Escolher…</option>
          {list.map((t) => <option key={t}>{t}</option>)}
        </select>
      </Field>
      <Field label="O que é pedido">
        <textarea aria-label="Descrição" style={textarea} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Escreva o que o cliente pretende, para quem trata perceber." />
      </Field>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Field label="Referência NOS (opcional)"><input aria-label="Referência NOS" style={input} value={nosRef} onChange={(e) => setNosRef(e.target.value)} /></Field>
        <Field label="Data esperada (opcional)"><DatePicker value={expectedOn} onChange={setExpectedOn} min={new Date().toLocaleDateString("sv-SE")} ariaLabel="Data esperada" /></Field>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button style={btn} onClick={onClose}>Cancelar</button>
        <button style={btnDark} disabled={busy || !co || !type || description.trim().length < 3} onClick={save}>Criar solicitação</button>
      </div>
    </Modal>
  );
}

function TicketView({ id, onClose, onChanged, onOpenCompany }: { id: string; onClose: () => void; onChanged: () => void; onOpenCompany: (id: string) => void }) {
  const [t, setT] = useState<TicketDetail | null>(null);
  const [note, setNote] = useState("");
  const [resolution, setResolution] = useState("");
  const [target, setTarget] = useState<TicketState | "">("");
  const [nosRef, setNosRef] = useState("");
  const [expectedOn, setExpectedOn] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [error, setError] = useState("");
  const fill = (d: TicketDetail) => { setT(d); setNosRef(d.nosRef ?? ""); setExpectedOn(d.expectedOn ?? ""); setNextAction(d.nextAction ?? ""); setResolution(d.resolution ?? ""); setTarget(""); setNote(""); };
  useEffect(() => { api.ticket(id).then(fill).catch((e) => setError(e.message)); }, [id]);
  if (!t) return <Modal title="Solicitação" onClose={onClose}>{error ? <ErrorText>{error}</ErrorText> : "A carregar…"}</Modal>;

  const closed = t.state === "fechada";
  const options = t.next.filter((s) => s !== "fechada" || t.canClose);
  const needsResolution = target === "resolvida" || (target === "fechada" && !t.resolution);
  async function save() {
    setError("");
    try {
      const d = await api.updateTicket(id, {
        state: target || undefined, note: note || undefined, resolution: needsResolution ? resolution : undefined,
        nosRef: nosRef !== (t!.nosRef ?? "") ? nosRef || null : undefined,
        expectedOn: expectedOn !== (t!.expectedOn ?? "") ? expectedOn || null : undefined,
        nextAction: nextAction !== (t!.nextAction ?? "") ? nextAction || null : undefined,
      });
      fill(d); onChanged();
    } catch (e) { setError((e as Error).message); }
  }
  const row = (k: string, v: React.ReactNode) => <div style={{ display: "contents" }}><span style={{ color: c.muted }}>{k}</span><span>{v}</span></div>;
  return (
    <Modal title={`Solicitação nº ${t.number} · ${t.type}`} onClose={onClose} width={680}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}><Chip tone={STATE_TONE[t.state]}>{TICKET_STATE_LABEL[t.state]}</Chip>{t.stale && <Chip tone="bad">Sem movimento</Chip>}</div>
      <div style={{ display: "grid", gridTemplateColumns: "150px 1fr", gap: "6px 12px", fontSize: 14 }}>
        {row("Empresa", <button style={btnLink} onClick={() => onOpenCompany(t.companyId)}>{nameCase(t.companyName)} · {t.nif}</button>)}
        {row("Responsável", t.ownerName ?? "Sem carteira")}
        {row("Criada por", `${t.createdByName} · ${fmtDateTime(t.createdAt)}`)}
        {row("Pedido", <span style={{ whiteSpace: "pre-wrap" }}>{t.description}</span>)}
        {t.resolution && row("Resolução", <span style={{ whiteSpace: "pre-wrap" }}>{t.resolution}</span>)}
        {closed && row("Fechada", `${t.closedByName ?? ""} · ${t.closedAt ? fmtDateTime(t.closedAt) : ""}`)}
      </div>
      {!closed && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 4, borderTop: `1px solid ${c.line}` }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
            <Field label="Mudar estado">
              <select aria-label="Mudar estado" style={input} value={target} onChange={(e) => setTarget(e.target.value as TicketState | "")}>
                <option value="">Manter «{TICKET_STATE_LABEL[t.state]}»</option>
                {options.map((s) => <option key={s} value={s}>{TICKET_STATE_LABEL[s]}</option>)}
              </select>
            </Field>
            <Field label="Referência NOS"><input aria-label="Referência NOS" style={input} value={nosRef} onChange={(e) => setNosRef(e.target.value)} /></Field>
            <Field label="Próxima ação"><input aria-label="Próxima ação" style={input} value={nextAction} onChange={(e) => setNextAction(e.target.value)} /></Field>
            <Field label="Data esperada"><DatePicker value={expectedOn} onChange={setExpectedOn} ariaLabel="Data esperada" /></Field>
          </div>
          {t.state === "resolvida" && !t.canClose && <span style={{ fontSize: 13, color: c.muted }}>Fecha o responsável ou o Administrador.</span>}
          {needsResolution && <Field label="Resolução (obrigatória)"><textarea aria-label="Resolução" style={textarea} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="O que foi feito e como ficou." /></Field>}
          <Field label="Nota (fica no histórico)"><textarea aria-label="Nota" style={{ ...textarea, height: 60 }} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {error && <ErrorText>{error}</ErrorText>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button style={btn} onClick={onClose}>Fechar janela</button>
            <button style={btnDark} disabled={needsResolution && resolution.trim().length < 3} onClick={save}>Guardar</button>
          </div>
        </div>
      )}
      <div>
        <div style={{ fontSize: 13, fontWeight: 700, color: c.muted, marginBottom: 6 }}>Histórico</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
          {t.events.map((e) => <div key={e.id}><span style={{ color: c.muted }}>{fmtDateTime(e.at)} · {e.userName}</span> — <span style={{ whiteSpace: "pre-wrap" }}>{e.text}</span></div>)}
        </div>
      </div>
    </Modal>
  );
}

/** Separador «Solicitações» na ficha da empresa (com a mesma visibilidade da lista). */
export function CompanyTickets({ companyId, onNew }: { companyId: string; onNew: () => void }) {
  const [rows, setRows] = useState<TicketList["tickets"] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = () => api.tickets({ companyId }).then((r) => setRows(r.tickets)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [companyId]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><b>Solicitações</b><button style={{ ...btn, height: 30 }} onClick={onNew}>+ Nova solicitação</button></div>
      {error && <ErrorText>{error}</ErrorText>}
      {rows?.length === 0 && <p style={{ margin: 0, fontSize: 14, color: c.muted }}>Sem solicitações.</p>}
      {rows?.map((t) => (
        <button key={t.id} onClick={() => setOpenId(t.id)} style={{ display: "flex", gap: 10, alignItems: "center", textAlign: "left", border: 0, background: c.card, borderRadius: 12, padding: "10px 12px", fontFamily: "inherit", fontSize: 14, cursor: "pointer" }}>
          <span style={{ color: c.muted, fontVariantNumeric: "tabular-nums" }}>nº {t.number}</span>
          <strong>{t.type}</strong>
          <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.description}</span>
          <Chip tone={STATE_TONE[t.state]}>{TICKET_STATE_LABEL[t.state]}</Chip>
          <span style={{ color: c.muted, fontSize: 13 }}>{fmtDate(t.createdAt)}</span>
        </button>
      ))}
      {openId && <TicketView id={openId} onClose={() => setOpenId(null)} onChanged={load} onOpenCompany={() => setOpenId(null)} />}
    </section>
  );
}
