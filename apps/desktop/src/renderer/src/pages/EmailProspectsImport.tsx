import { useState } from "react";
import { api, type EmailProspectsImport } from "../api";
import { btn, btnDark, c, ErrorText, Field, fmtInt, input, Kpi, td, th } from "../ui";
import { Modal } from "./Wallet";

/**
 * Importar a lista da prospeção por email (28/12/2026). Primeiro mostra as contagens; grava só com o código 2FA.
 * Não cria empresas nem envia emails.
 */
export function EmailProspectsDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<EmailProspectsImport | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = (f: File, cd?: string) => { setBusy(true); setErr(""); api.importEmailProspects(f, cd).then(setRes).catch((e) => setErr(e.message)).finally(() => setBusy(false)); };
  const s = res?.summary;
  return (
    <Modal title="Importar lista de emails" onClose={onClose} width={760}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {!res?.applied && (
          <p style={{ margin: 0, fontSize: 14, color: c.muted }}>
            Escolha o ficheiro da prospeção por email (CSV ou Excel). Cada linha liga-se à empresa pelo ID CRM ou pelo NIF. Não cria empresas, <b>não envia emails</b> e não retira quem pediu para sair.
          </p>
        )}
        <input type="file" accept=".csv,.xlsx" aria-label="Ficheiro da prospeção por email" disabled={busy || !!res?.applied} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setRes(null); if (f) run(f); }} />
        {busy && <span role="status" style={{ fontSize: 14, color: c.muted }}>{code ? "A gravar…" : "A analisar…"}</span>}
        <ErrorText>{err}</ErrorText>
        {s && (
          <div style={{ display: "flex", gap: 12 }}>
            <Kpi label="Empresas ligadas" value={fmtInt(s.linked)} hint={`${fmtInt(s.rows)} linhas no ficheiro`} />
            <Kpi label="Marcadas para enviar" value={fmtInt(s.toSend)} hint={`${fmtInt(s.shared)} partilham o email com outra`} />
            <Kpi label="Clientes NOS" value={fmtInt(s.nosClients)} hint={`${fmtInt(s.prospects)} em captação`} />
            <Kpi label="Não entram" value={fmtInt(s.notFound + s.rejected)} hint={`${fmtInt(s.notFound)} não estão no CRM`} />
          </div>
        )}
        {!!res?.problems.length && (
          <div style={{ maxHeight: "30vh", overflowY: "auto", border: `1px solid ${c.line}`, borderRadius: 12 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr><th style={th}>Linha</th><th style={th}>NIF</th><th style={th}>Porque não entra</th></tr></thead>
              <tbody>{res.problems.map((p) => <tr key={p.line}><td style={td}>{p.line}</td><td style={td}>{p.nif || "—"}</td><td style={td}>{p.problem}</td></tr>)}</tbody>
            </table>
          </div>
        )}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "flex-end" }}>
          {s && !res!.applied && s.linked > 0 && (
            <>
              <Field label="Código 2FA"><input style={{ ...input, width: 120, textAlign: "center" }} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
              <button style={btnDark} disabled={busy || code.length !== 6} onClick={() => file && run(file, code)}>Gravar {fmtInt(s.linked)} empresas</button>
            </>
          )}
          <button style={btn} onClick={onClose}>{res?.applied ? "Fechar" : "Cancelar"}</button>
        </div>
        {res?.applied && <b role="status" style={{ fontSize: 14, color: c.ok }}>Lista gravada. Nenhum email foi enviado.</b>}
      </div>
    </Modal>
  );
}
