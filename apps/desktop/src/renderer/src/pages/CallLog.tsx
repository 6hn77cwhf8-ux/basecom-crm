import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { formatPhone } from "@basecom/shared";
import { api, openScript, type CallLogRow, type Catalogs, type User } from "../api";
import { btn, btnDark, c, card, Chip, ErrorText, input, nameCase, PageHeader, segItem, segWrap } from "../ui";
import { QuickCall } from "./QuickCall";

type Filter = "all" | "missed" | "out" | "in";
type Group = { key: string; rows: CallLogRow[] };
const SOURCE: Record<string, string> = { new: "Campanha", current: "Cliente atual", wallet: "Carteira", ficha: "Ficha", agenda: "Agenda" };
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
const dur = (s: number | null) => (s == null ? "" : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`);
const num = (n: string | null) => (n && /^\d{9}$/.test(n) ? formatPhone(n) : n ?? "—");
function dayLabel(iso: string) {
  const d = new Date(iso); const t = new Date(); const y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === t.toDateString()) return "Hoje";
  if (d.toDateString() === y.toDateString()) return "Ontem";
  return d.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric" });
}
const porRetribuir = (r: CallLogRow) => r.dir === "in" && r.missed && !r.returnedAt;

/** Ícone como no telemóvel: ↗ feita (verde atendida, cinzento não atendida) · ↙ recebida (azul) · ↙ perdida (vermelho). */
function CallIcon({ r }: { r: CallLogRow }) {
  const color = r.dir === "out" ? (r.answered === false ? c.muted : "#1F9D55") : r.missed ? "#D93636" : "#2F6FDB";
  const label = r.dir === "out" ? (r.answered === false ? "Feita, não atendida" : "Feita") : r.missed ? "Perdida" : "Recebida";
  return (
    <span title={label} aria-label={label} style={{ width: 30, height: 30, borderRadius: 999, background: `${color}1A`, color, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {r.dir === "out" ? <path d="M5 11 11 5M6 5h5v5" /> : <path d="M11 5 5 11M10 11H5V6" />}
      </svg>
    </span>
  );
}

/**
 * Registo de chamadas (decisão de 05/12/2026), parecido com o do telemóvel: feitas, recebidas e perdidas, por dia.
 * Substitui «Chamadas recebidas». Chamadas seguidas para o mesmo número ficam numa linha com «(3)».
 */
export function CallLog({ me, onOpenCompany }: { me: User; onOpenCompany: (id: string) => void }) {
  const [rows, setRows] = useState<CallLogRow[] | null>(null);
  const [cat, setCat] = useState<Catalogs | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState("");
  const [sel, setSel] = useState<Group | null>(null);
  const [err, setErr] = useState("");
  const [calling, setCalling] = useState<{ co: { id: string; name: string; nif: string; walletKind?: "NC" | "FC" }; contact: { id: string; value: string }; needsKind: boolean } | null>(null);
  const load = () => api.callLog({ ownerId: owner || undefined }).then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, [owner]);
  useEffect(() => { api.catalogs().then(setCat).catch(() => undefined); }, []);
  const outcome = (id: string | null) => (id ? cat?.catalogs.outcomes.find((o) => o.id === id)?.label ?? id : null);
  const all = rows ?? [];
  const people = useMemo(() => [...new Map(all.map((r) => [r.userId, r.user])).entries()], [rows]);
  const missedN = all.filter(porRetribuir).length;
  const needle = q.trim().toLowerCase().replace(/\s/g, "");
  const shown = all.filter((r) =>
    (filter === "all" || (filter === "missed" ? r.dir === "in" && r.missed : filter === "out" ? r.dir === "out" : r.dir === "in" && !r.missed)) &&
    (!needle || `${r.company ?? ""}${r.nif ?? ""}${r.number ?? ""}`.toLowerCase().replace(/\s/g, "").includes(needle)));
  // Seguidas para o mesmo número (mesmo sentido, mesmo estado, mesma pessoa, mesmo dia) = uma linha.
  const days: { label: string; groups: Group[] }[] = [];
  for (const r of shown) {
    const label = dayLabel(r.at);
    let d = days[days.length - 1];
    if (!d || d.label !== label) { d = { label, groups: [] }; days.push(d); }
    const last = d.groups[d.groups.length - 1]?.rows[0];
    if (last && last.number === r.number && last.dir === r.dir && last.missed === r.missed && last.userId === r.userId) d.groups[d.groups.length - 1]!.rows.push(r);
    else d.groups.push({ key: r.id, rows: [r] });
  }

  async function callBack(r: CallLogRow) {
    const co = r.companies.length === 1 ? r.companies[0]! : null;
    if (!co || !r.number) { if (r.companies.length > 1) setSel({ key: r.id, rows: [r] }); return; }
    setErr("");
    try {
      const d = await api.company(co.id);
      const ct = d.contacts.find((x) => x.kind === "phone" && x.value === r.number);
      if (!ct) { onOpenCompany(co.id); return; }
      if (me.role !== "admin") { openScript({ companyId: co.id, number: ct.value, contactId: ct.id }); return; }
      setCalling({ co: { ...co, walletKind: d.company.walletKind as "NC" | "FC" | undefined }, contact: { id: ct.id, value: ct.value }, needsKind: d.company.accountType === "client" && !d.company.ownerId && !d.company.walletKindConfirmed });
    } catch (e) { setErr((e as Error).message); }
  }

  const panelRows = sel ? all.filter((r) => (sel.rows[0]!.companyId ? r.companyId === sel.rows[0]!.companyId : r.number === sel.rows[0]!.number)) : [];
  const head = sel?.rows[0];
  const rowGrid: CSSProperties = { display: "grid", gridTemplateColumns: "30px minmax(0, 2fr) minmax(0, 1.2fr) 120px 60px 84px minmax(0, 1.3fr)", gap: 12, alignItems: "center" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageHeader eyebrow="Ligar · feitas, recebidas e perdidas" title="Registo de chamadas" />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <div role="tablist" style={segWrap}>
          {([["all", "Todas"], ["missed", "Perdidas"], ["out", "Feitas"], ["in", "Recebidas"]] as [Filter, string][]).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={filter === k} style={segItem(filter === k)} onClick={() => setFilter(k)}>
              {l}{k === "missed" && missedN > 0 && <span style={{ marginLeft: 6, minWidth: 20, height: 20, padding: "0 6px", boxSizing: "border-box", borderRadius: 999, background: c.brand, color: "#fff", fontSize: 11, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{missedN}</span>}
            </button>
          ))}
        </div>
        <input aria-label="Pesquisar chamadas" style={{ ...input, flex: 1, minWidth: 220 }} placeholder="Pesquisar por empresa, número ou NIF" value={q} onChange={(e) => setQ(e.target.value)} />
        {me.role !== "sales" && (
          <select aria-label="Comercial" style={input} value={owner} onChange={(e) => { setOwner(e.target.value); setSel(null); }}>
            <option value="">{me.role === "admin" ? "Todos" : "Toda a equipa"}</option>
            {people.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
        )}
      </div>
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "grid", gridTemplateColumns: sel ? "minmax(0, 1fr) 360px" : "minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, padding: 0, overflow: "hidden" }}>
          {rows === null && <p style={{ padding: 16, color: c.muted }}>A carregar…</p>}
          {rows && !days.length && <p style={{ padding: 16, color: c.muted }}>{filter === "missed" ? "Sem chamadas perdidas." : "Sem chamadas nos últimos 7 dias."}</p>}
          {days.map((d) => (
            <div key={d.label}>
              <div style={{ padding: "10px 16px 6px", fontSize: 12, fontWeight: 700, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4, background: c.sunken }}>{d.label}</div>
              {d.groups.map((g) => {
                const r = g.rows[0]!; const n = g.rows.length; const on = sel?.key === g.key;
                const name = r.company ? nameCase(r.company) : r.companies.length > 1 ? `${r.companies.length} empresas com este número` : "Número desconhecido";
                const origin = r.dir === "out" ? (r.source === "new" && r.campaign ? r.campaign : SOURCE[r.source ?? ""] ?? "") : r.missed ? "Perdida" : "Recebida";
                return (
                  <div key={g.key} role="button" tabIndex={0} onClick={() => setSel(on ? null : g)} onKeyDown={(e) => e.key === "Enter" && setSel(on ? null : g)}
                    style={{ ...rowGrid, padding: "10px 16px", borderTop: `1px solid ${c.line}`, cursor: "pointer", fontSize: 13, background: on ? c.brandSoft : undefined }}>
                    <CallIcon r={r} />
                    <span style={{ minWidth: 0 }}>
                      <b style={{ color: r.dir === "in" && r.missed ? "#D93636" : c.ink, display: "flex", gap: 4, minWidth: 0 }}><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>{n > 1 && <span style={{ fontWeight: 600, flexShrink: 0 }}>({n})</span>}</b>
                      <span style={{ color: c.muted, fontVariantNumeric: "tabular-nums" }}>{num(r.number)}{r.contact ? ` · ${r.contact}` : ""}</span>
                    </span>
                    <span style={{ color: c.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{origin}</span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.user}</span>
                    <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{hhmm(r.at)}</span>
                    <span style={{ color: c.muted, fontVariantNumeric: "tabular-nums" }}>{dur(r.durationSeconds)}</span>
                    <span>{porRetribuir(r) ? <Chip tone="bad">Por retribuir</Chip> : r.dir === "in" && r.missed ? <span style={{ color: c.muted }}>Retribuída {hhmm(r.returnedAt!)}</span> : <span style={{ color: c.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block" }}>{outcome(r.outcomeId) ?? (r.dir === "out" && r.answered === false ? "Não atendida" : "")}</span>}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </section>
        {sel && head && (
          <aside aria-label="Chamadas desta empresa" style={{ ...card, background: c.card, border: `1px solid ${c.line}`, padding: 16, display: "flex", flexDirection: "column", gap: 12, position: "sticky", top: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <div>
                <b style={{ fontSize: 16 }}>{head.company ? nameCase(head.company) : "Número desconhecido"}</b>
                <div style={{ fontSize: 13, color: c.muted }}>{head.nif ? `NIF ${head.nif} · ` : ""}{num(head.number)}</div>
              </div>
              <button aria-label="Fechar" style={{ ...btn, width: 32, height: 32, padding: 0 }} onClick={() => setSel(null)}>×</button>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={{ ...btnDark, flex: 1 }} disabled={!head.number || head.companies.length !== 1} onClick={() => callBack(head)}>Ligar (abre script)</button>
              <button style={{ ...btn, flex: 1 }} disabled={head.companies.length !== 1} onClick={() => onOpenCompany(head.companies[0]!.id)}>Abrir ficha</button>
            </div>
            {head.companies.length > 1 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 12, color: c.muted }}>Este número está em várias empresas:</span>
                {head.companies.map((co) => <button key={co.id} style={{ ...btn, height: 32, fontSize: 13, justifyContent: "flex-start" }} onClick={() => onOpenCompany(co.id)}>{nameCase(co.name)} · {co.nif}</button>)}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column" }}>
              {panelRows.map((r) => (
                <div key={r.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 0", borderTop: `1px solid ${c.line}`, fontSize: 13 }}>
                  <CallIcon r={r} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b>{dayLabel(r.at)} {hhmm(r.at)}</b> <span style={{ color: c.muted }}>· {r.user}</span>
                    <div style={{ color: c.muted }}>{[num(r.number), dur(r.durationSeconds), porRetribuir(r) ? "Por retribuir" : r.missed ? `Retribuída ${hhmm(r.returnedAt!)}` : outcome(r.outcomeId)].filter(Boolean).join(" · ")}</div>
                  </span>
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
      {calling && <QuickCall company={calling.co} contact={calling.contact} needsKind={calling.needsKind} onClose={() => setCalling(null)} onSaved={() => { setCalling(null); load(); }} />}
      <span style={{ fontSize: 12, color: c.muted }}>Últimos 7 dias. Uma perdida fica «Por retribuir» até alguém da empresa ligar para esse número. {me.role === "sales" ? "Vê as suas chamadas." : me.role === "team_lead" ? "Vê as chamadas da sua equipa." : "Vê as chamadas de toda a estrutura."}</span>
    </div>
  );
}
