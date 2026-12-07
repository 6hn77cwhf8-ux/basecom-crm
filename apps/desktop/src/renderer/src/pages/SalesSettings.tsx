import { PRODUCT_GROUP_LABEL, type ProductGroup } from "@basecom/shared";
import { useEffect, useState, type ReactNode } from "react";
import { api, type Settings as S } from "../api";
import { btn, btnDark, c, card, ErrorText, input } from "../ui";

type V = S["sales"];
type Tab = "products" | "reasons" | "pendencies" | "exteriors" | "rules";
const TABS: [Tab, string][] = [["products", "Produtos"], ["reasons", "Motivos"], ["pendencies", "Tipos de pendência"], ["exteriors", "Rede de Exteriores"], ["rules", "Regras"]];
const REASONS: [keyof V["reasons"], string, string][] = [
  ["not_activated", "Não ativada", "A NOS não chegou a ativar a linha"],
  ["cancelled", "Cancelada", "O cliente ou a empresa desistiu antes de ativar"],
  ["deactivated", "Desativada (chargeback)", "A linha estava ativa e foi desligada ou baixou a mensalidade"],
  ["badConduct", "Má conduta", "Motivos de má conduta comercial"],
];
const small = { ...input, height: 32, fontSize: 13 };
const th = { textAlign: "left" as const, fontSize: 12, color: c.muted, fontWeight: 600, padding: "6px 8px" };
const td = { padding: "4px 8px", borderTop: `1px solid ${c.line}`, fontSize: 13 };
const slug = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "item";

/** Configurações › Vendas: tudo o que a venda usa é configurável pelo Administrador (decisão de 05/12/2026). */
export function SalesSettings() {
  const [v, setV] = useState<V | null>(null);
  const [tab, setTab] = useState<Tab>("products");
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { api.settings().then((s) => setV(s.sales)).catch((e) => setErr(e.message)); }, []);
  if (!v) return <section style={{ ...card, padding: 24 }}>{err ? <ErrorText>{err}</ErrorText> : "A carregar…"}</section>;
  const up = (p: Partial<V>) => { setV({ ...v, ...p }); setSaved(false); };
  const save = () => { setErr(""); api.saveSetting("sales", v).then(() => setSaved(true)).catch((e) => setErr(e.message)); };
  return (
    <section style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {TABS.map(([id, l]) => <button key={id} style={{ ...btn, height: 32, fontSize: 13, background: tab === id ? c.ink : undefined, color: tab === id ? "#fff" : undefined }} onClick={() => setTab(id)}>{l}</button>)}
      </div>
      {tab === "products" && <Products v={v} up={up} />}
      {tab === "reasons" && <Reasons v={v} up={up} />}
      {tab === "pendencies" && <PendencyTypes v={v} up={up} />}
      {tab === "exteriors" && <Exteriors v={v} up={up} />}
      {tab === "rules" && <Rules v={v} up={up} />}
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end", borderTop: `1px solid ${c.line}`, paddingTop: 12 }}>
        <ErrorText>{err}</ErrorText>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado.</span>}
        <button style={btnDark} onClick={save}>Guardar vendas</button>
      </div>
    </section>
  );
}

type P = { v: V; up: (p: Partial<V>) => void };
const Hint = ({ children }: { children: ReactNode }) => <span style={{ fontSize: 13, color: c.muted }}>{children}</span>;

function Products({ v, up }: P) {
  const set = (i: number, p: Partial<V["products"][number]>) => up({ products: v.products.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const add = () => {
    const ids = new Set(v.products.map((x) => x.id));
    let id = "produto"; for (let n = 2; ids.has(id); n++) id = `produto-${n}`;
    up({ products: [...v.products, { id, name: "Novo produto", group: "addon", quantity: false, active: true }] });
  };
  return (
    <>
      <Hint>A lista que aparece em «Registar venda». Desligar «Ativo» esconde o produto nas vendas novas; as vendas antigas guardam o nome que tinham.</Hint>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th style={th}>Nome</th><th style={th}>Grupo</th><th style={th}>Velocidades (separadas por vírgula)</th><th style={th}>Descrição curta</th><th style={th}>Quant.</th><th style={th}>Ativo</th></tr></thead>
        <tbody>
          {v.products.map((p, i) => (
            <tr key={p.id} style={{ opacity: p.active ? 1 : 0.55 }}>
              <td style={td}><input aria-label={`Nome do produto ${i + 1}`} style={{ ...small, width: 160 }} value={p.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
              <td style={td}><select aria-label={`Grupo do produto ${i + 1}`} style={small} value={p.group} onChange={(e) => set(i, { group: e.target.value as ProductGroup })}>{Object.entries(PRODUCT_GROUP_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
              <td style={td}><input aria-label={`Velocidades do produto ${i + 1}`} style={{ ...small, width: "100%" }} placeholder="— sem velocidade" value={(p.options ?? []).join(", ")} onChange={(e) => { const o = e.target.value.split(",").map((x) => x.trim()).filter(Boolean); set(i, { options: o.length ? o : undefined }); }} /></td>
              <td style={td}><input aria-label={`Descrição do produto ${i + 1}`} style={{ ...small, width: "100%" }} value={p.note ?? ""} onChange={(e) => set(i, { note: e.target.value || undefined })} /></td>
              <td style={{ ...td, textAlign: "center" }}><input type="checkbox" aria-label={`Produto ${i + 1} leva quantidade`} checked={p.quantity} onChange={(e) => set(i, { quantity: e.target.checked })} /></td>
              <td style={{ ...td, textAlign: "center" }}><input type="checkbox" aria-label={`Produto ${i + 1} ativo`} checked={p.active} onChange={(e) => set(i, { active: e.target.checked })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button style={{ ...btn, height: 32, fontSize: 13, alignSelf: "flex-start" }} onClick={add}>+ Acrescentar produto</button>
    </>
  );
}

function Reasons({ v, up }: P) {
  return (
    <>
      <Hint>Um motivo por linha. «Outro» pede sempre uma nota. Os motivos já usados em linhas antigas ficam guardados nessas linhas.</Hint>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        {REASONS.map(([k, l, h]) => (
          <label key={k} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <b style={{ fontSize: 14 }}>{l}</b>
            <span style={{ fontSize: 12, color: c.muted }}>{h}</span>
            <textarea aria-label={`Motivos: ${l}`} style={{ ...input, minHeight: 150, padding: "8px 10px", lineHeight: "20px", resize: "vertical" }} value={v.reasons[k].join("\n")}
              onChange={(e) => up({ reasons: { ...v.reasons, [k]: e.target.value.split("\n").map((x) => x.trimStart()) } })}
              onBlur={() => up({ reasons: { ...v.reasons, [k]: v.reasons[k].map((x) => x.trim()).filter(Boolean) } })} />
          </label>
        ))}
      </div>
    </>
  );
}

function PendencyTypes({ v, up }: P) {
  const set = (i: number, p: Partial<V["pendencyTypes"][number]>) => up({ pendencyTypes: v.pendencyTypes.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  return (
    <>
      <Hint>Prazo em dias úteis (segunda a sexta) a contar da abertura. Vazio = sem prazo. A Rede de Exteriores usa a tabela própria.</Hint>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th style={th}>Tipo de pendência</th><th style={th}>Prazo (dias úteis)</th><th style={th}>Ativo</th></tr></thead>
        <tbody>
          {v.pendencyTypes.map((t, i) => (
            <tr key={t.id} style={{ opacity: t.active ? 1 : 0.55 }}>
              <td style={td}><input aria-label={`Tipo de pendência ${i + 1}`} style={{ ...small, width: "100%" }} value={t.label} onChange={(e) => set(i, { label: e.target.value })} /></td>
              <td style={{ ...td, width: 190 }}>{t.exteriors ? <span style={{ color: c.muted }}>Tabela da Rede de Exteriores</span>
                : <input aria-label={`Prazo do tipo ${i + 1}`} style={{ ...small, width: 90 }} inputMode="numeric" placeholder="sem prazo" value={t.days ?? ""} onChange={(e) => { const d = e.target.value.replace(/\D/g, ""); set(i, { days: d === "" ? null : Math.min(120, Number(d)) }); }} />}</td>
              <td style={{ ...td, width: 60, textAlign: "center" }}><input type="checkbox" aria-label={`Tipo ${i + 1} ativo`} checked={t.active} onChange={(e) => set(i, { active: e.target.checked })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button style={{ ...btn, height: 32, fontSize: 13, alignSelf: "flex-start" }} onClick={() => {
        const ids = new Set(v.pendencyTypes.map((x) => x.id)); let id = slug("nova"); for (let n = 2; ids.has(id); n++) id = `nova-${n}`;
        up({ pendencyTypes: [...v.pendencyTypes, { id, label: "Nova pendência", days: 3, active: true }] });
      }}>+ Acrescentar tipo</button>
    </>
  );
}

function Exteriors({ v, up }: P) {
  const ex = v.exteriors;
  const setDay = (si: number, ni: number, val: string) => {
    const d = val.replace(/\D/g, "");
    up({ exteriors: { ...ex, states: ex.states.map((s, j) => (j === si ? { ...s, days: ex.networks.map((_, k) => (k === ni ? (d === "" ? null : Math.min(365, Number(d))) : s.days[k] ?? null)) } : s)) } });
  };
  return (
    <>
      <Hint>Para a pendência «Aguarda Rede de Exteriores» (a equipa técnica tem de ir ao local): prazo em dias úteis conforme o estado de elegibilidade da morada (A, C, G) e a rede. Vazio = «Próximo slot» (sem prazo e sem avisos).</Hint>
      <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th style={th}>Estado</th><th style={th}>Descrição</th>{ex.networks.map((n, k) => (
          <th key={k} style={th}><textarea aria-label={`Rede ${k + 1}`} rows={2} style={{ ...input, width: 92, height: 44, padding: "4px 6px", fontSize: 12, fontWeight: 600, lineHeight: "17px", resize: "none", textAlign: "center" }} value={n} onChange={(e) => up({ exteriors: { ...ex, networks: ex.networks.map((x, j) => (j === k ? e.target.value.replace(/\n/g, " ") : x)) } })} /></th>
        ))}</tr></thead>
        <tbody>
          {ex.states.map((s, si) => (
            <tr key={si}>
              <td style={{ ...td, width: 64 }}><input aria-label={`Estado ${si + 1}`} style={{ ...small, width: 48, fontWeight: 700, textAlign: "center" }} value={s.id} onChange={(e) => up({ exteriors: { ...ex, states: ex.states.map((x, j) => (j === si ? { ...x, id: e.target.value.toUpperCase().slice(0, 4) } : x)) } })} /></td>
              <td style={{ ...td, minWidth: 200 }}><textarea aria-label={`Descrição do estado ${s.id}`} style={{ ...input, fontSize: 12, minHeight: 60, padding: "6px 8px", lineHeight: "17px", width: "100%", resize: "vertical" }} value={s.description} onChange={(e) => up({ exteriors: { ...ex, states: ex.states.map((x, j) => (j === si ? { ...x, description: e.target.value } : x)) } })} /></td>
              {ex.networks.map((n, ni) => <td key={ni} style={td}><input aria-label={`Prazo ${s.id} na ${n}`} style={{ ...small, width: 92, textAlign: "center" }} inputMode="numeric" placeholder="Próx. slot" value={s.days[ni] ?? ""} onChange={(e) => setDay(si, ni, e.target.value)} /></td>)}
            </tr>
          ))}
        </tbody>
      </table></div>
      <div style={{ display: "flex", gap: 8 }}>
        <button style={{ ...btn, height: 32, fontSize: 13 }} onClick={() => up({ exteriors: { ...ex, states: [...ex.states, { id: "", description: "", days: ex.networks.map(() => null) }] } })}>+ Acrescentar estado</button>
        <button style={{ ...btn, height: 32, fontSize: 13 }} onClick={() => up({ exteriors: { networks: [...ex.networks, "Nova rede"], states: ex.states.map((s) => ({ ...s, days: [...s.days, null] })) } })}>+ Acrescentar rede</button>
      </div>
    </>
  );
}

function Rules({ v, up }: P) {
  const num = (val: string, min: number, max: number) => Math.max(min, Math.min(max, Number(val.replace(/\D/g, "") || min)));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 640 }}>
      <label style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <input aria-label="Divisor da FID" style={{ ...small, width: 70, textAlign: "center" }} inputMode="numeric" value={v.fidDivisor} onChange={(e) => up({ fidDivisor: num(e.target.value, 1, 36) })} />
        <span style={{ fontSize: 14 }}><b>FID incompleta:</b> mensalidade ÷ {v.fidDivisor} × meses ganhos. Com {v.fidDivisor} ou mais meses ganhos conta a mensalidade inteira.</span>
      </label>
      <label style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <input aria-label="Dias de aviso antes do prazo" style={{ ...small, width: 70, textAlign: "center" }} inputMode="numeric" value={v.pendencyWarnDays} onChange={(e) => up({ pendencyWarnDays: num(e.target.value, 0, 10) })} />
        <span style={{ fontSize: 14 }}><b>Avisos das pendências:</b> o comercial é avisado no sino {v.pendencyWarnDays === 0 ? "só no dia do prazo" : `${v.pendencyWarnDays} dia${v.pendencyWarnDays > 1 ? "s" : ""} út${v.pendencyWarnDays > 1 ? "eis" : "il"} antes e no dia do prazo`}. Fora de prazo, avisa também o Administrador.</span>
      </label>
    </div>
  );
}
