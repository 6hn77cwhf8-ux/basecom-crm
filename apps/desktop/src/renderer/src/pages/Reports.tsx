import { useEffect, useState } from "react";
import { api, type CallsReport, type OppsReport, type ProductionReport, type User } from "../api";
import { btn, btnDark, c, card, ErrorText, fmtEur, fmtInt, input, PageHeader, td, th } from "../ui";

type Kind = "calls" | "opportunities" | "production";
const TABS: [Kind, string][] = [["calls", "Resultados de chamadas"], ["opportunities", "Oportunidades"], ["production", "Produção por ciclo"]];
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
const hours = (s: number) => `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")}`;
const num1 = (n: number) => n.toLocaleString("pt-PT", { maximumFractionDigits: 1 });

/**
 * Relatórios (documento «Painéis e relatórios»): Administrador e Chefe de Equipa (a sua equipa).
 * Filtros: período ou ciclo, comercial e campanha. Exportar para Excel é só do Administrador, com 2FA (fica na auditoria).
 */
export function Reports({ me }: { me: User }) {
  const [kind, setKind] = useState<Kind>("calls");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(today());
  const [cycles, setCycles] = useState<string[]>([]);
  const [cycle, setCycle] = useState("");
  const [userId, setUserId] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [campaigns, setCampaigns] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [calls, setCalls] = useState<CallsReport | null>(null);
  const [opps, setOpps] = useState<OppsReport | null>(null);
  const [prod, setProd] = useState<ProductionReport | null>(null);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [asking, setAsking] = useState(false);
  const admin = me.role === "admin";

  useEffect(() => {
    api.commissions().then((r) => { setCycles(r.cycles); setCycle(r.cycle); setFrom(r.start); setPeople(r.people.map((p) => ({ id: p.userId, name: p.name }))); }).catch((e) => setError(e.message));
    api.campaigns().then((l) => setCampaigns(l.map((k) => ({ id: k.id, name: k.name })))).catch(() => undefined);
  }, []);
  const q = { from, to, userId: userId || undefined, campaignId: campaignId || undefined };
  useEffect(() => {
    if (!from) return;
    setError("");
    if (kind === "calls") api.reportCalls(q).then(setCalls).catch((e) => setError(e.message));
    else if (kind === "opportunities") api.reportOpportunities(q).then(setOpps).catch((e) => setError(e.message));
    else if (cycle) api.reportProduction(cycle, userId || undefined).then(setProd).catch((e) => setError(e.message));
  }, [kind, from, to, userId, campaignId, cycle]); // eslint-disable-line react-hooks/exhaustive-deps

  async function exportNow() {
    setError("");
    try {
      await api.exportReport(kind, kind === "production" ? { cycle, userId: userId || undefined } : q, code);
      setAsking(false); setCode("");
    } catch (e) { setError((e as Error).message); }
  }

  const sel = { ...input, height: 34 };
  return (
    <>
      <PageHeader eyebrow={admin ? "Toda a estrutura" : "A sua equipa"} title="Relatórios" actions={admin && (
        asking
          ? <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input autoFocus aria-label="Código 2FA" placeholder="Código 2FA" inputMode="numeric" maxLength={8} style={{ ...sel, width: 120 }} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => e.key === "Enter" && code.length >= 6 && exportNow()} />
              <button style={btnDark} disabled={code.length < 6} onClick={exportNow}>Exportar</button>
              <button style={btn} onClick={() => { setAsking(false); setCode(""); }}>Cancelar</button>
            </span>
          : <button style={btn} onClick={() => setAsking(true)}>Exportar Excel</button>
      )} />
      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div role="tablist" style={{ display: "flex", gap: 6 }}>
          {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={kind === k} style={kind === k ? btnDark : btn} onClick={() => setKind(k)}>{l}</button>)}
        </div>
        <div style={{ ...card, padding: 12, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
          {kind === "production"
            ? <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Ciclo <select style={sel} value={cycle} onChange={(e) => setCycle(e.target.value)}>{cycles.map((x) => <option key={x}>{x}</option>)}</select></label>
            : <>
                <label style={{ display: "flex", gap: 6, alignItems: "center" }}>De <input type="date" style={sel} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
                <label style={{ display: "flex", gap: 6, alignItems: "center" }}>a <input type="date" style={sel} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
              </>}
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Comercial <select style={sel} value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">Todos</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          {kind === "calls" && <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Campanha <select style={sel} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}><option value="">Todas</option>{campaigns.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>}
        </div>
        <ErrorText>{error}</ErrorText>

        {kind === "calls" && calls && (
          <>
            <Table head={["Comercial", "Chamadas", "Atendidas", "Horas de login", "Chamadas por hora"]} empty="Sem chamadas neste período."
              rows={calls.people.map((p) => [p.name, fmtInt(p.calls), fmtInt(p.answered), hours(p.loginSeconds), num1(p.perHour)])} />
            <span style={{ fontSize: 12, color: c.muted }}>Atendidas: tudo o que não é «Não atende» (inclui Callback e Recusa). Por hora: chamadas ÷ horas de login.</span>
            <Table head={["Campanha", "Resultado", "Chamadas"]} empty="" rows={calls.outcomes.map((o) => [o.campaign, o.outcome, fmtInt(o.n)])} />
          </>
        )}
        {kind === "opportunities" && opps && (
          <>
            <span style={{ fontSize: 14 }}>No período: <b>{fmtInt(opps.won)}</b> ganhas e <b>{fmtInt(opps.lost)}</b> perdidas. Abertas agora, por etapa e idade:</span>
            <Table head={["Etapa", "Total", "Até 7 dias", "8–30 dias", "31–90 dias", "Mais de 90"]} empty="Sem oportunidades abertas."
              rows={opps.stages.map((s) => [s.label, fmtInt(s.n), fmtInt(s.d7), fmtInt(s.d30), fmtInt(s.d90), fmtInt(s.older)])} />
            <Table head={["Motivo de perda", "Oportunidades"]} empty="Sem perdidas neste período." rows={opps.lostReasons.map((r) => [r.reason, fmtInt(r.n)])} />
          </>
        )}
        {kind === "production" && prod && (
          <Table head={["Comercial", "NN", "XSell", "FID", "Upsell", "Pontos", "Escalão", "RAA", "Comissão estimada"]} empty="Sem vendas ativas neste ciclo."
            rows={prod.people.map((p) => [p.name, fmtEur(p.value.NN), fmtEur(p.value.XSell), fmtEur(p.value.FID), fmtEur(p.value.Upsell), fmtInt(Math.floor(p.points)), p.level ? String(p.level) : "—", fmtEur(p.raa), fmtEur(p.total)])} />
        )}
      </section>
    </>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: string[][]; empty: string }) {
  if (!rows.length) return empty ? <p style={{ fontSize: 13, color: c.muted, margin: 0 }}>{empty}</p> : null;
  return (
    <section style={{ ...card, overflow: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead><tr style={{ background: c.sunken }}>{head.map((h, i) => <th key={h} style={{ ...th, textAlign: i ? "right" : "left" }}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} style={{ ...td, textAlign: j ? "right" : "left", fontVariantNumeric: "tabular-nums", fontWeight: j ? 400 : 600 }}>{v}</td>)}</tr>)}</tbody>
      </table>
    </section>
  );
}
