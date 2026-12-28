import { useEffect, useState } from "react";
import { EMAIL_SEQUENCES, type EmailSequenceId } from "@basecom/shared";
import { api, type EmailBatch, type EmailBatchRow, type EmailBatchSample } from "../api";
import { btn, btnDark, c, card, Chip, ErrorText, Field, fmtDateTime, fmtInt, input, Kpi, PageHeader, td, th } from "../ui";
import { EmailFrame } from "./EmailCampaignSettings";

const STATUS: Record<EmailBatch["status"], { label: string; tone: "warn" | "ok" | "neutral" }> = {
  draft: { label: "Por aprovar", tone: "warn" }, approved: { label: "Aprovado · não enviado", tone: "ok" }, rejected: { label: "Recusado", tone: "neutral" },
};

/**
 * Aprovar emails (28/12/2026, só o Administrador): escolher um lote, ver quem entra e quem fica de fora (com os motivos),
 * ver os emails tal como vão sair e aprovar ou recusar. Aprovar só deixa o lote pronto: nada é enviado.
 */
export function EmailBatches() {
  const [seq, setSeq] = useState<EmailSequenceId>("prospect");
  const [district, setDistrict] = useState("");
  const [sector, setSector] = useState("");
  const [qty, setQty] = useState(100);
  const [opts, setOpts] = useState<{ districts: { value: string; n: number }[]; sectors: { value: string; n: number }[] } | null>(null);
  const [batch, setBatch] = useState<EmailBatch | null>(null);
  const [list, setList] = useState<EmailBatchRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const loadList = () => api.emailBatches().then(setList).catch(() => undefined);
  useEffect(() => { loadList(); }, []);
  useEffect(() => { setDistrict(""); setSector(""); api.emailBatchOptions(seq).then(setOpts).catch((e) => setError(e.message)); }, [seq]);
  const run = (p: Promise<EmailBatch>) => { setBusy(true); setError(""); p.then((b) => { setBatch(b); loadList(); }).catch((e) => setError(e.message)).finally(() => setBusy(false)); };

  return (
    <>
      <PageHeader eyebrow="Prospeção por email · só Administrador" title="Aprovar emails" actions={<Chip tone="brand">Nada é enviado</Chip>} />
      <section style={{ ...card, padding: 20, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 16 }}>
        <Field label="Sequência">
          <select aria-label="Sequência" style={{ ...input, width: 260 }} value={seq} onChange={(e) => setSeq(e.target.value as EmailSequenceId)}>
            {EMAIL_SEQUENCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Distrito">
          <select aria-label="Distrito" style={{ ...input, width: 200 }} value={district} onChange={(e) => setDistrict(e.target.value)}>
            <option value="">Todos</option>
            {opts?.districts.map((d) => <option key={d.value} value={d.value}>{d.value} ({fmtInt(d.n)})</option>)}
          </select>
        </Field>
        <Field label="Setor">
          <select aria-label="Setor" style={{ ...input, width: 220 }} value={sector} onChange={(e) => setSector(e.target.value)}>
            <option value="">Todos</option>
            {opts?.sectors.map((d) => <option key={d.value} value={d.value}>{d.value} ({fmtInt(d.n)})</option>)}
          </select>
        </Field>
        <Field label="Quantidade"><input aria-label="Quantidade" type="number" min={1} max={5000} style={{ ...input, width: 110 }} value={qty} onChange={(e) => setQty(Number(e.target.value))} /></Field>
        <button style={btnDark} disabled={busy || qty < 1} onClick={() => run(api.prepareEmailBatch({ sequence: seq, district: district || null, sector: sector || null, quantity: qty }))}>{busy ? "A preparar…" : "Preparar lote"}</button>
      </section>
      <ErrorText>{error}</ErrorText>
      {batch && <BatchView b={batch} busy={busy} onChange={setBatch}
        onDecide={(approve) => run(api.decideEmailBatch(batch.id, approve, batch.configHash).catch(async (e) => { setBatch(await api.emailBatch(batch.id)); throw e; }))} />}

      <section style={{ ...card, padding: 0, overflow: "hidden", marginTop: 16 }}>
        <div style={{ padding: "16px 20px" }}><b style={{ fontSize: 16 }}>Lotes</b></div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr><th style={th}>Lote</th><th style={th}>Sequência</th><th style={th}>Filtros</th><th style={th}>Empresas</th><th style={th}>Estado</th><th style={th}>Preparado</th><th style={th} /></tr></thead>
          <tbody>
            {!list.length && <tr><td style={{ ...td, color: c.muted }} colSpan={7}>Ainda não há lotes.</td></tr>}
            {list.map((l) => (
              <tr key={l.id}>
                <td style={td}>Nº {l.number}</td><td style={td}>{l.sequenceLabel}</td>
                <td style={td}>{[l.district, l.sector].filter(Boolean).join(" · ") || "—"}</td>
                <td style={td}>{fmtInt(l.included)}</td>
                <td style={td}><Chip tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Chip></td>
                <td style={td}>{fmtDateTime(l.createdAt)} · {l.by}</td>
                <td style={{ ...td, textAlign: "right" }}><button style={{ ...btn, height: 30 }} onClick={() => run(api.emailBatch(l.id))}>Abrir</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function BatchView({ b, busy, onDecide, onChange }: { b: EmailBatch; busy: boolean; onDecide: (approve: boolean) => void; onChange: (b: EmailBatch) => void }) {
  const [shown, setShown] = useState<EmailBatchSample | null>(null);
  const [step, setStep] = useState(0);
  const [plain, setPlain] = useState(false);
  const [filter, setFilter] = useState("");
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const [err, setErr] = useState("");
  const draft = b.status === "draft";
  const open = (companyId: string) => api.emailBatchPreview(b.id, companyId).then((x) => { setShown(x); setStep(0); }).catch((e) => setErr(e.message));
  useEffect(() => { setShown(b.samples[0] ?? null); setStep(0); }, [b.id]);
  // Depois de uma correção ou de as Configurações mudarem, volta a mostrar os emails da empresa aberta.
  useEffect(() => { if (shown && b.items.some((x) => x.companyId === shown.companyId)) open(shown.companyId); }, [b]);
  const out = b.counts.out.reduce((a, x) => a + x.n, 0);
  const blocked = b.items.filter((x) => x.blocked.length).length;
  const mail = shown?.emails[step];
  const tab = (on: boolean) => ({ ...btn, height: 30, background: on ? c.ink : undefined, color: on ? "#fff" : undefined });
  const q = filter.trim().toLowerCase();
  const rows = q ? b.items.filter((x) => `${x.company} ${x.original} ${x.nif}`.toLowerCase().includes(q)) : b.items;
  const save = () => { if (!edit) return; setErr(""); api.renameEmailBatchCompany(b.id, edit.id, edit.name).then((v) => { setEdit(null); onChange(v); }).catch((e) => setErr(e.message)); };
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: 18 }}>Lote nº {b.number} · {b.sequenceLabel}</b>
        <span style={{ color: c.muted, fontSize: 14 }}>{[b.district, b.sector].filter(Boolean).join(" · ") || "Todos os distritos e setores"} · até {fmtInt(b.quantity)} empresas</span>
        <Chip tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Chip>
      </div>
      {b.configChanged && (
        <div role="alert" style={{ background: c.warnSoft, color: c.ink, borderRadius: 12, padding: "12px 14px", fontSize: 14 }}>
          <b>As Configurações dos emails mudaram depois de preparar este lote.</b> Os emails abaixo já mostram as alterações: reveja-os antes de aprovar.
        </div>
      )}
      {b.frozen && (
        <div style={{ background: c.okSoft, borderRadius: 12, padding: "12px 14px", fontSize: 14 }}>
          <b>Lote fechado.</b> Mostra exatamente o que foi aprovado: textos, botões, resposta, linha do cargo, quem assina e nomes.
          {b.settingsChangedSince && " As Configurações mudaram depois, mas este lote não muda."} Não foi enviado nada.
        </div>
      )}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Kpi label="Entram no lote" value={fmtInt(b.counts.included)} hint={b.signers.map((x) => `${x.name}: ${fmtInt(x.n)}`).join(" · ") || "—"} />
        <Kpi label="Ficam de fora" value={fmtInt(out)} hint={`de ${fmtInt(b.counts.candidates)} na lista`} />
        <Kpi label="Ficam para outro lote" value={fmtInt(b.counts.leftover)} hint="Podem receber, mas passam a quantidade" />
        <Kpi label="Entre emails" value={`${b.intervalDays} dias`} hint="Três emails por empresa" />
      </div>
      {!!b.counts.out.length && (
        <table style={{ borderCollapse: "collapse", fontSize: 14, maxWidth: 560 }}>
          <thead><tr><th style={th}>Porque ficam de fora</th><th style={{ ...th, textAlign: "right" }}>Empresas</th></tr></thead>
          <tbody>{b.counts.out.map((x) => <tr key={x.key}><td style={td}>{x.label}</td><td style={{ ...td, textAlign: "right" }}>{fmtInt(x.n)}</td></tr>)}</tbody>
        </table>
      )}

      {!!b.items.length && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <b style={{ fontSize: 15 }}>Empresas do lote e nome nos emails</b>
            <input aria-label="Procurar empresa" placeholder="Procurar" style={{ ...input, width: 220, height: 34 }} value={filter} onChange={(e) => setFilter(e.target.value)} />
            {draft && <span style={{ fontSize: 13, color: c.muted }}>Pode corrigir um nome antes de aprovar. A correção fica para os emails seguintes dessa empresa; o nome da ficha não muda.</span>}
          </div>
          <div style={{ maxHeight: 320, overflow: "auto", border: `1px solid ${c.line}`, borderRadius: 12 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead><tr><th style={th}>Nome no email</th><th style={th}>Nome na ficha</th><th style={th}>NIF</th><th style={th}>Assina</th><th style={th} /></tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.companyId} style={{ background: shown?.companyId === x.companyId ? c.sunken : undefined }}>
                    <td style={td}>
                      {edit?.id === x.companyId ? (
                        <span style={{ display: "flex", gap: 6 }}>
                          <input aria-label="Nome no email" autoFocus style={{ ...input, height: 30, width: 240 }} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEdit(null); }} />
                          <button style={{ ...btnDark, height: 30 }} onClick={save}>Guardar</button>
                          <button style={{ ...btn, height: 30 }} onClick={() => setEdit(null)}>Cancelar</button>
                        </span>
                      ) : (
                        <span><b>{x.company}</b>{x.custom && <span style={{ color: c.muted, fontSize: 12 }}> · corrigido à mão</span>}{!!x.blocked.length && <span style={{ color: c.danger, fontSize: 12 }}> · bloqueado: falta {x.blocked.join(", ")}</span>}</span>
                      )}
                    </td>
                    <td style={{ ...td, color: c.muted }}>{x.original}</td>
                    <td style={td}>{x.nif}</td>
                    <td style={td}>{x.signer}</td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {draft && edit?.id !== x.companyId && <button style={{ ...btn, height: 30, marginRight: 6 }} onClick={() => setEdit({ id: x.companyId, name: x.company })}>Corrigir</button>}
                      <button style={{ ...btn, height: 30 }} onClick={() => open(x.companyId)}>Ver emails</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {draft && <span style={{ fontSize: 12, color: c.muted }}>Para voltar ao nome automático, corrija e deixe em branco.</span>}
        </div>
      )}
      <ErrorText>{err}</ErrorText>

      {shown ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <b style={{ fontSize: 15 }}>Emails tal como vão sair · {shown.company}</b>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {[0, 1, 2].map((i) => <button key={i} style={tab(step === i)} onClick={() => setStep(i)}>Email {i + 1}{i ? ` · dia ${i * b.intervalDays}` : ""}</button>)}
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14, marginLeft: 8 }}><input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} />Versão só de texto</label>
          </div>
          <span style={{ fontSize: 14, color: c.muted }}>Para: <b style={{ color: c.ink }}>{shown.to}</b> · De: <b style={{ color: c.ink }}>{shown.signer}</b> · NIF {shown.nif}</span>
          {mail?.ok ? (
            <>
              <span style={{ fontSize: 14 }}>Assunto: <b>{mail.subject}</b></span>
              {plain ? <pre style={{ margin: 0, padding: 16, border: `1px solid ${c.line}`, borderRadius: 12, whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 14 }}>{mail.text}</pre> : <EmailFrame html={mail.html} />}
            </>
          ) : <span role="alert" style={{ color: c.danger }}>Bloqueado: falta {mail?.ok === false ? mail.missing.join(", ") : "—"}.</span>}
        </div>
      ) : <span style={{ color: c.muted }}>Nenhuma empresa entra neste lote.</span>}
      {draft && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button style={btnDark} disabled={busy || !b.counts.included || blocked > 0} onClick={() => onDecide(true)}>Aprovar lote ({fmtInt(b.counts.included)} empresas)</button>
          <button style={btn} disabled={busy} onClick={() => onDecide(false)}>Recusar lote</button>
          <span style={{ fontSize: 13, color: blocked ? c.danger : c.muted }}>
            {blocked ? `${fmtInt(blocked)} empresa(s) com emails bloqueados: corrija as Configurações ou recuse o lote.`
              : "Aprovar fecha o lote como está e não envia nada. No envio, cada empresa volta a ser verificada."}
          </span>
        </div>
      )}
    </section>
  );
}
