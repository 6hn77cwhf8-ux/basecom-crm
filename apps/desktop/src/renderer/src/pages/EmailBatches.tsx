import { useEffect, useState } from "react";
import { EMAIL_SEQUENCES, type EmailSequenceId } from "@basecom/shared";
import { api, type EmailBatch, type EmailBatchRow } from "../api";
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
      {batch && <BatchView b={batch} busy={busy} onDecide={(approve) => run(api.decideEmailBatch(batch.id, approve))} />}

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

function BatchView({ b, busy, onDecide }: { b: EmailBatch; busy: boolean; onDecide: (approve: boolean) => void }) {
  const [who, setWho] = useState(0);
  const [step, setStep] = useState(0);
  const [plain, setPlain] = useState(false);
  useEffect(() => { setWho(0); setStep(0); }, [b.id]);
  const out = b.counts.out.reduce((a, x) => a + x.n, 0);
  const s = b.samples[who];
  const mail = s?.emails[step];
  const tab = (on: boolean) => ({ ...btn, height: 30, background: on ? c.ink : undefined, color: on ? "#fff" : undefined });
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: 18 }}>Lote nº {b.number} · {b.sequenceLabel}</b>
        <span style={{ color: c.muted, fontSize: 14 }}>{[b.district, b.sector].filter(Boolean).join(" · ") || "Todos os distritos e setores"} · até {fmtInt(b.quantity)} empresas</span>
        <Chip tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Chip>
      </div>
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
      {s ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <b style={{ fontSize: 15 }}>Emails tal como vão sair</b>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{b.samples.map((x, i) => <button key={x.companyId} style={tab(who === i)} onClick={() => setWho(i)}>{x.company}</button>)}</div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {[0, 1, 2].map((i) => <button key={i} style={tab(step === i)} onClick={() => setStep(i)}>Email {i + 1}{i ? ` · dia ${i * b.intervalDays}` : ""}</button>)}
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14, marginLeft: 8 }}><input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} />Versão só de texto</label>
          </div>
          <span style={{ fontSize: 14, color: c.muted }}>Para: <b style={{ color: c.ink }}>{s.to}</b> · De: <b style={{ color: c.ink }}>{s.signer}</b> · NIF {s.nif}</span>
          {mail?.ok ? (
            <>
              <span style={{ fontSize: 14 }}>Assunto: <b>{mail.subject}</b></span>
              {plain ? <pre style={{ margin: 0, padding: 16, border: `1px solid ${c.line}`, borderRadius: 12, whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 14 }}>{mail.text}</pre> : <EmailFrame html={mail.html} />}
            </>
          ) : <span role="alert" style={{ color: c.danger }}>Bloqueado: falta {mail?.ok === false ? mail.missing.join(", ") : "—"}.</span>}
        </div>
      ) : <span style={{ color: c.muted }}>Nenhuma empresa entra neste lote.</span>}
      {b.status === "draft" && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button style={btnDark} disabled={busy || !b.counts.included} onClick={() => onDecide(true)}>Aprovar lote ({fmtInt(b.counts.included)} empresas)</button>
          <button style={btn} disabled={busy} onClick={() => onDecide(false)}>Recusar lote</button>
          <span style={{ fontSize: 13, color: c.muted }}>Aprovar só deixa o lote pronto: não envia nada. No envio, cada empresa volta a ser verificada.</span>
        </div>
      )}
    </section>
  );
}
