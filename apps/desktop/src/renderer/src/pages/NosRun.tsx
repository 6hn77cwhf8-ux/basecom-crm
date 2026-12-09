import { useEffect, useState } from "react";
import { api, type NosClaim, type NosRunImport, type NosRunSaved, type RunCheckStatus } from "../api";
import { btn, btnDark, btnLink, c, Chip, ErrorText, Field, fmtDate, fmtEur, input, Kpi, nameCase, segItem, segWrap, td, th } from "../ui";
import { Modal } from "./Wallet";

/**
 * Importar o RUN / CB da NOS (09/12/2026, só o Administrador — múltiplos e comissão NOS são da gerência).
 * Lê vendidos e chargebacks, liga cada chargeback à venda original e verifica se não devolvemos mais do que ganhámos.
 * Primeiro mostra; grava só com o código 2FA. Os RUN gravados podem ser anulados.
 */
const CHECK: Record<RunCheckStatus, [string, "ok" | "warn" | "bad" | "neutral"]> = {
  over: ["Devolve a mais", "bad"], warning: ["Ver à mão", "warn"], unverified: ["Sem venda original", "neutral"], ok: ["Confere", "ok"],
};
const ORDER: RunCheckStatus[] = ["over", "warning", "unverified", "ok"];
const MATCH = { linked: "Ligada à venda do CRM", created: "Cria venda antiga", none: "Só histórico" } as const;
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)} %`);
const mult = (v: number | null) => (v == null ? "—" : `${v.toLocaleString("pt-PT", { maximumFractionDigits: 2 })}×`);

export function NosRunDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [cycle, setCycle] = useState("");
  const [res, setRes] = useState<NosRunImport | null>(null);
  const [tab, setTab] = useState<"cb" | "run">("cb");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState<NosRunSaved[] | null>(null);
  const [undo, setUndo] = useState<NosRunSaved | null>(null);
  const loadSaved = () => api.nosRuns().then((r) => setSaved(r.runs)).catch(() => undefined);
  useEffect(() => { loadSaved(); }, []);
  const run = (f: File, cd?: string) => {
    setBusy(true); setErr("");
    api.nosRun(f, cycle.trim() || undefined, cd).then((r) => { setRes(r); if (!cycle) setCycle(r.summary.cycle); if (r.applied) loadSaved(); if (!r.summary.run.lines) setTab("cb"); })
      .catch((e) => setErr(e.message)).finally(() => setBusy(false));
  };
  const s = res?.summary;
  const cb = [...(res?.cb ?? [])].sort((a, b) => ORDER.indexOf(a.check.status) - ORDER.indexOf(b.check.status));
  return (
    <Modal title="Importar RUN / CB da NOS" onClose={onClose} width={1000}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {!res?.applied && (
          <p style={{ margin: 0, fontSize: 14, color: c.muted }}>
            Escolha o Excel do RUN que chega do NOPTIS (as colunas encontram-se pelo nome; os totais escritos à mão são ignorados).
            Cada vendido liga-se à venda do CRM e o valor concluído passa a ser a Receita Ponderada; se a venda não estiver no CRM, fica como <b>venda antiga em nome do Leonardo Rocha</b>.
            Cada chargeback é comparado com o que a venda original rendeu.
          </p>
        )}
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end" }}>
          <input type="file" accept=".xlsx" aria-label="Ficheiro do RUN" disabled={busy || !!res?.applied} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setRes(null); setCycle(""); if (f) run(f); }} />
          <Field label="Ciclo do RUN"><input style={{ ...input, width: 120 }} placeholder="C04/2026" value={cycle} disabled={busy || !!res?.applied} onChange={(e) => setCycle(e.target.value.toUpperCase())} /></Field>
          {file && !res?.applied && <button style={btn} disabled={busy} onClick={() => run(file)}>Voltar a analisar</button>}
        </div>
        {busy && <span style={{ fontSize: 14, color: c.muted }}>A analisar…</span>}
        <ErrorText>{err}</ErrorText>
        {s && (
          <>
            <div style={{ display: "flex", gap: 12 }}>
              <Kpi label={`Vendidos ${s.cycle}`} value={s.run.lines} hint={s.provisional ? "CB provisório: sem vendidos" : `${s.run.linked} ligados · ${s.run.created} ${s.run.created === 1 ? "venda antiga" : "vendas antigas"}${s.run.newCompanies ? ` (${s.run.newCompanies} ${s.run.newCompanies === 1 ? "empresa nova" : "empresas novas"})` : ""}`} active={tab === "run"} onClick={() => setTab("run")} />
              <Kpi label="Comissão NOS" value={fmtEur(s.run.commission)} hint={`${fmtEur(s.run.weighted)} receita ponderada${s.run.notPaid ? ` · ${s.run.notPaid} não pagas pela NOS` : ""}`} />
              <Kpi label="Chargebacks" value={fmtEur(Math.abs(s.cb.amount))} hint={`${s.cb.lines} linhas · ${s.cb.ok} conferem`} active={tab === "cb"} onClick={() => setTab("cb")} />
              <Kpi label="Devolvido a mais" value={<span style={{ color: s.cb.over ? c.danger : undefined }}>{fmtEur(s.cb.overAmount)}</span>} hint={`${s.cb.over} acima do ganho · ${s.cb.warning} para ver · ${res!.cb.filter((l) => !l.originFound).length} sem venda original`} />
            </div>
            {s.warnings.map((w, i) => <div key={i} style={{ fontSize: 13, color: c.warn, fontWeight: 700 }}>{w}</div>)}
            {res!.blocked && !res!.applied && <div style={{ fontSize: 14, color: c.danger, fontWeight: 700 }}>{res!.blocked}</div>}
            <div style={segWrap}>
              <button style={segItem(tab === "cb")} onClick={() => setTab("cb")}>Chargebacks ({s.cb.lines})</button>
              <button style={segItem(tab === "run")} onClick={() => setTab("run")}>Vendidos ({s.run.lines})</button>
            </div>
            <div style={{ maxHeight: "42vh", overflowY: "auto", border: `1px solid ${c.line}`, borderRadius: 12 }}>
              {tab === "cb" ? (
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr><th style={th}>Empresa</th><th style={th}>Venda original</th><th style={th}>CB</th><th style={{ ...th, textAlign: "right" }}>Desconta</th><th style={{ ...th, textAlign: "right" }}>Rendeu / devolvido</th><th style={th}>Verificação</th></tr></thead>
                  <tbody>
                    {cb.map((l) => (
                      <tr key={l.row}>
                        <td style={{ ...td, minWidth: 170 }}>{nameCase(l.name ?? "")}<div style={{ fontSize: 12, color: c.muted }}>{l.nif} · linha {l.row}</div></td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{l.originCycle ?? "—"}<div style={{ fontSize: 12, color: c.muted }}>{l.kind ?? "tipo ?"}</div></td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{l.type === "total" ? "Total" : l.type === "partial" ? "Parcial" : "—"} · {pct(l.percent)}<div style={{ fontSize: 12, color: c.muted }}>múltiplo {mult(l.multiple)}</div></td>
                        <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, whiteSpace: "nowrap" }}>{fmtEur(Math.abs(l.amount ?? 0))}</td>
                        <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{l.check.earned == null ? "—" : fmtEur(l.check.earned)}<div style={{ fontSize: 12, color: c.muted }}>{fmtEur(l.check.returned)} no total</div></td>
                        <td style={{ ...td, minWidth: 230 }}><Chip tone={CHECK[l.check.status][1]}>{CHECK[l.check.status][0]}</Chip>{l.check.messages.map((m, i) => <div key={i} style={{ fontSize: 12, color: l.check.status === "over" ? c.danger : c.muted, marginTop: 3 }}>{m}</div>)}</td>
                      </tr>
                    ))}
                    {!cb.length && <tr><td colSpan={6} style={{ ...td, color: c.muted, textAlign: "center", padding: 22 }}>Sem chargebacks neste ficheiro.</td></tr>}
                  </tbody>
                </table>
              ) : (
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr><th style={th}>Empresa</th><th style={th}>Movimento</th><th style={{ ...th, textAlign: "right" }}>Receita ponderada</th><th style={{ ...th, textAlign: "right" }}>Múltiplo</th><th style={{ ...th, textAlign: "right" }}>Comissão NOS</th><th style={th}>No CRM</th></tr></thead>
                  <tbody>
                    {res!.run.map((l) => (
                      <tr key={l.row}>
                        <td style={{ ...td, minWidth: 170 }}>{nameCase(l.name ?? "")}<div style={{ fontSize: 12, color: c.muted }}>{l.nif}{l.dc ? ` · ${l.dc}` : ""}</div></td>
                        <td style={td}><Chip>{l.kind ?? "?"}</Chip>{l.clientValue === 0 && <div style={{ fontSize: 12, color: c.warn, fontWeight: 700 }}>Não paga pela NOS</div>}</td>
                        <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{l.weighted == null ? "—" : fmtEur(l.weighted)}</td>
                        <td style={{ ...td, textAlign: "right" }}>{mult(l.multiple)}</td>
                        <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{l.commission == null ? "—" : fmtEur(l.commission)}</td>
                        <td style={td}>{MATCH[l.match]}{l.match === "created" && l.company === "new" && <div style={{ fontSize: 12, color: c.muted }}>empresa nova</div>}{l.warnings.filter((w) => !w.includes("não paga")).map((w, i) => <div key={i} style={{ fontSize: 12, color: c.warn }}>{w}</div>)}</td>
                      </tr>
                    ))}
                    {!res!.run.length && <tr><td colSpan={6} style={{ ...td, color: c.muted, textAlign: "center", padding: 22 }}>Sem vendidos neste ficheiro.</td></tr>}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "flex-end" }}>
          {res && !res.applied && !res.blocked && (
            <>
              <Field label="Código 2FA"><input style={{ ...input, width: 120, textAlign: "center" }} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
              <button style={btnDark} disabled={busy || code.length !== 6} onClick={() => file && run(file, code)}>Gravar {s!.cycle}</button>
            </>
          )}
          <button style={btn} onClick={onClose}>{res?.applied ? "Fechar" : "Cancelar"}</button>
        </div>
        {res?.applied && <b style={{ fontSize: 14, color: c.ok }}>Gravado (RUN nº {res.number}). Os chargebacks seguintes desta venda já contam com estes.</b>}
        {saved && saved.length > 0 && (
          <details>
            <summary style={{ cursor: "pointer", fontSize: 14, fontWeight: 700 }}>RUN gravados ({saved.filter((r) => r.status === "committed").length})</summary>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 8 }}>
              <tbody>
                {saved.map((r) => (
                  <tr key={r.id} style={{ color: r.status === "committed" ? undefined : c.muted }}>
                    <td style={td}>nº {r.number} · <b>{r.cycle}</b>{r.provisional ? " · CB provisório" : ""}</td>
                    <td style={td}>{r.fileName}</td>
                    <td style={td}>{r.summary.run.lines} vendidos · {r.summary.cb.lines} CB{r.summary.cb.over ? <span style={{ color: c.danger, fontWeight: 700 }}> · {r.summary.cb.over} a mais</span> : ""}</td>
                    <td style={td}>{fmtDate(r.createdAt)}</td>
                    <td style={{ ...td, textAlign: "right" }}>{r.status === "committed" ? <button style={btnLink} onClick={() => setUndo(r)}>Anular</button> : `anulado a ${fmtDate(r.revertedAt!)}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </div>
      {undo && <RevertDialog r={undo} onClose={() => setUndo(null)} onDone={() => { setUndo(null); loadSaved(); }} />}
    </Modal>
  );
}

function RevertDialog({ r, onClose, onDone }: { r: NosRunSaved; onClose: () => void; onDone: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Anular o RUN nº ${r.number} (${r.cycle})`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0, fontSize: 14 }}>Apaga os vendidos e chargebacks deste ficheiro, as vendas antigas que ele criou e as empresas novas sem mais nada. As vendas do CRM voltam ao valor anterior.</p>
        <Field label="Código 2FA"><input style={{ ...input, width: 120, textAlign: "center" }} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Cancelar</button>
          <button style={{ ...btnDark, background: c.danger }} disabled={busy || code.length !== 6} onClick={() => { setBusy(true); api.revertNosRun(r.id, code).then(onDone).catch((e) => setErr(e.message)).finally(() => setBusy(false)); }}>Anular</button>
        </div>
      </div>
    </Modal>
  );
}

/** «A reclamar à NOS» (09/12/2026): chargebacks que devolvem mais do que a venda rendeu; Excel para o NOPTIS / NOS. */
export function NosClaimsDialog({ onClose }: { onClose: () => void }) {
  const [claims, setClaims] = useState<NosClaim[] | null>(null);
  const [show, setShow] = useState<"open" | "resolved">("open");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const load = () => api.nosClaims().then(setClaims).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const set = (cl: NosClaim, status: "open" | "resolved") => api.updateNosClaim(cl.id, status, (notes[cl.id] ?? cl.note ?? "").trim() || null).then(load).catch((e) => setErr(e.message));
  const list = (claims ?? []).filter((x) => x.status === show);
  const open = (claims ?? []).filter((x) => x.status === "open");
  const extra = open.reduce((a, x) => a + Math.max(0, Math.min(Math.abs(Number(x.amount ?? 0)), Number(x.returned ?? 0) - Number(x.earned ?? 0))), 0);
  return (
    <Modal title="A reclamar à NOS" onClose={onClose} width={1000}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <p style={{ margin: 0, fontSize: 14, color: c.muted }}>Chargebacks que devolvem mais do que a venda rendeu, ou com múltiplo maior do que o da venda. Envie o Excel ao NOPTIS / NOS e marque cada um como resolvido quando tiver resposta.</p>
        <div style={{ display: "flex", gap: 12 }}>
          <Kpi label="Em aberto" value={open.length} hint="chargebacks a reclamar" active={show === "open"} onClick={() => setShow("open")} />
          <Kpi label="Devolvido a mais" value={<span style={{ color: open.length ? c.danger : undefined }}>{fmtEur(extra)}</span>} hint="nos que estão em aberto" />
          <Kpi label="Resolvidos" value={(claims ?? []).length - open.length} active={show === "resolved"} onClick={() => setShow("resolved")} />
        </div>
        <ErrorText>{err}</ErrorText>
        <div style={{ maxHeight: "50vh", overflowY: "auto", border: `1px solid ${c.line}`, borderRadius: 12 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead><tr><th style={th}>Empresa</th><th style={th}>CB / venda</th><th style={{ ...th, textAlign: "right" }}>Desconta</th><th style={{ ...th, textAlign: "right" }}>Rendeu / devolvido</th><th style={th}>Motivo</th><th style={th}>Nota e estado</th></tr></thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.id}>
                  <td style={{ ...td, minWidth: 160 }}>{nameCase(x.name ?? "")}<div style={{ fontSize: 12, color: c.muted }}>{x.nif}</div></td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{x.cycle} · RUN nº {x.runNumber}<div style={{ fontSize: 12, color: c.muted }}>venda {x.originCycle ?? "?"} · {x.kind ?? "?"} · {mult(x.multiple == null ? null : Number(x.multiple))}</div></td>
                  <td style={{ ...td, textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{fmtEur(Math.abs(Number(x.amount ?? 0)))}</td>
                  <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{x.earned == null ? "—" : fmtEur(x.earned)}<div style={{ fontSize: 12, color: c.muted }}>{fmtEur(x.returned ?? 0)} no total</div></td>
                  <td style={{ ...td, minWidth: 200, color: c.danger, fontSize: 12 }}>{x.messages.map((m, i) => <div key={i}>{m}</div>)}</td>
                  <td style={{ ...td, width: 190 }}><div style={{ display: "flex", flexDirection: "column", gap: 6 }}><input aria-label="Nota" style={{ ...input, width: "100%", height: 32, boxSizing: "border-box" }} placeholder="Resposta da NOS" value={notes[x.id] ?? x.note ?? ""} onChange={(e) => setNotes({ ...notes, [x.id]: e.target.value })} />{x.status === "open" ? <button style={{ ...btn, height: 32 }} onClick={() => set(x, "resolved")}>Marcar resolvido</button> : <button style={btnLink} onClick={() => set(x, "open")}>Reabrir</button>}</div></td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={6} style={{ ...td, color: c.muted, textAlign: "center", padding: 22 }}>{claims ? (show === "open" ? "Nada a reclamar." : "Nenhum resolvido.") : "A carregar…"}</td></tr>}
            </tbody>
          </table>
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button style={btnDark} disabled={!open.length} onClick={() => api.exportNosClaims().catch((e) => setErr(e.message))}>Excel para a NOS ({open.length})</button>
          <button style={btn} onClick={onClose}>Fechar</button>
        </div>
      </div>
    </Modal>
  );
}
