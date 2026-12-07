import { useEffect, useState } from "react";
import { api, API_URL, type ApiKeyRow } from "../api";
import { btn, btnDark, btnLink, c, card, Chip, CopyButton, ErrorText, Field, fmtDate, fmtDateTime, input, td, th } from "../ui";

const EXAMPLE = `{
  "leads": [
    {
      "nif": "509999999",
      "name": "Exemplo Restauração, Lda",
      "kind": "NN",
      "phones": ["912345678"],
      "email": "geral@exemplo.pt",
      "title": "Sr.", "decisor": "João Exemplo",
      "address": "Rua Exemplo, 1", "postalCode": "4000-001", "locality": "Porto", "municipality": "Porto", "district": "Porto",
      "sector": "Restauração", "size": "Micro", "employeesBand": "1-9", "foundedOn": "2024-05-02",
      "operator": "MEO", "tags": ["Empresa nova"], "note": "Encontrada em …"
    }
  ]
}`;

/**
 * Configurações › Carregador de leads (07/12/2026): chaves para o computador com AI enviar empresas novas.
 * As empresas entram como na «Nova empresa» (sem carteira, sem campanha, sem aprovação prévia).
 */
export function LeadLoaderSettings() {
  const [keys, setKeys] = useState<ApiKeyRow[] | null>(null);
  const [name, setName] = useState("PC das leads");
  const [limit, setLimit] = useState("500");
  const [fresh, setFresh] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const load = () => api.apiKeys().then(setKeys).catch((e: Error) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const create = () => {
    setErr("");
    api.createApiKey(name, Number(limit)).then((r) => { setFresh(r.key); load(); }).catch((e: Error) => setErr(e.message));
  };
  const revoke = (k: ApiKeyRow) => {
    if (!confirm(`Desativar a chave «${k.name}»? O computador deixa de conseguir enviar leads.`)) return;
    api.revokeApiKey(k.id).then(load).catch((e: Error) => setErr(e.message));
  };
  const endpoint = `${API_URL}/leads`;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <b style={{ fontSize: 16 }}>Carregador de leads (AI)</b>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: c.muted, maxWidth: 720 }}>
          O computador com AI envia empresas novas ao CRM com uma chave. Entram como numa «Nova empresa»: sem carteira, sem campanha,
          com as mesmas verificações (NIF válido, NIF repetido, telefones, email). Esse acesso só cria empresas: não vê clientes, vendas nem comissões.
        </p>
      </div>
      <ErrorText>{err}</ErrorText>

      {fresh && (
        <section style={{ ...card, padding: 18, background: c.brandSoft, display: "flex", flexDirection: "column", gap: 10 }}>
          <b>Chave criada: copie-a agora para o computador das leads</b>
          <code style={{ fontSize: 13, background: c.card, padding: "10px 12px", borderRadius: 10, wordBreak: "break-all" }}>{fresh}</code>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <CopyButton text={fresh} label="Copiar chave" small={false} />
            <button style={btnLink} onClick={() => setFresh(null)}>Já copiei</button>
          </div>
          <span style={{ fontSize: 12, color: c.muted }}>Por segurança não volta a aparecer. Não a envie por email nem por chat: se se perder, desative-a e crie outra.</span>
        </section>
      )}

      <section style={{ ...card, padding: 18, background: c.card, border: `1px solid ${c.line}`, display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" }}>
        <Field label="Nome da chave"><input style={{ ...input, width: 240 }} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Máximo de empresas novas por dia"><input style={{ ...input, width: 120 }} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))} /></Field>
        <button style={btnDark} disabled={name.trim().length < 2 || !Number(limit)} onClick={create}>Criar chave</button>
      </section>

      <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr><th style={th}>Chave</th><th style={th}>Estado</th><th style={{ ...th, textAlign: "right" }}>Hoje</th><th style={{ ...th, textAlign: "right" }}>Total</th><th style={th}>Último envio</th><th style={th}>Criada</th><th style={th} /></tr></thead>
          <tbody>
            {keys?.length === 0 && <tr><td style={{ ...td, color: c.muted }} colSpan={7}>Ainda não há chaves.</td></tr>}
            {keys?.map((k) => (
              <tr key={k.id}>
                <td style={td}><b>{k.name}</b><div style={{ fontSize: 12, color: c.muted }}>{k.prefix}…</div></td>
                <td style={td}>{k.revokedAt ? <Chip>Desativada {fmtDate(k.revokedAt)}</Chip> : <Chip tone="ok">Ativa</Chip>}</td>
                <td style={{ ...td, textAlign: "right" }}>{k.today} / {k.dailyLimit}</td>
                <td style={{ ...td, textAlign: "right" }}>{k.total}</td>
                <td style={td}>{k.lastUsedAt ? fmtDateTime(k.lastUsedAt) : "—"}</td>
                <td style={td}>{fmtDate(k.createdAt)} · {k.createdBy}</td>
                <td style={{ ...td, textAlign: "right" }}>{!k.revokedAt && <button style={{ ...btn, height: 30, fontSize: 13 }} onClick={() => revoke(k)}>Desativar</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section style={{ ...card, padding: 18, background: c.card, border: `1px solid ${c.line}`, display: "flex", flexDirection: "column", gap: 10 }}>
        <b>Instruções para a AI do computador</b>
        <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14, lineHeight: 1.6 }}>
          <li>Enviar um pedido <b>POST</b> para <code>{endpoint}</code> <CopyButton text={endpoint} /></li>
          <li>Com o cabeçalho <code>X-API-Key</code> igual à chave, e <code>Content-Type: application/json</code>.</li>
          <li>Até 100 empresas por pedido. Só <code>nif</code> e <code>name</code> são obrigatórios; <code>kind</code> é NN por omissão (NC ou FC para clientes NOS).</li>
          <li>A resposta diz, empresa a empresa: <code>created</code> (criada), <code>exists</code> (o NIF já está no CRM) ou <code>error</code> (com o motivo).</li>
        </ol>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 13, color: c.muted }}>Exemplo com os campos possíveis (os mesmos da «Nova empresa»):</span>
          <CopyButton text={EXAMPLE} label="Copiar exemplo" />
        </div>
        <pre style={{ margin: 0, fontSize: 12, background: c.fill, padding: 12, borderRadius: 10, overflowX: "auto" }}>{EXAMPLE}</pre>
        <span style={{ fontSize: 12, color: c.muted }}>
          Outros campos aceites: email2, decisor2, title2, economicGroup, annualRevenue, locationsPotential, l2bMonthly, loyaltyMonths, loyaltyEnd,
          product, technology, portalStatus, nosExitMonth (AAAA-MM), nboCampaign, rgu (ex.: {"{"}"VM": 3, "TV": 1{"}"}). Datas no formato AAAA-MM-DD.
        </span>
      </section>
    </div>
  );
}
