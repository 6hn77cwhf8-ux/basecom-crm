import { useEffect, useState } from "react";
import { api, type CommissionPlan, type NosMult, type NosRevenuePlan } from "../api";
import { btn, btnDark, c, card, ErrorText, input } from "../ui";

type Kind = "NN" | "XSell" | "FID" | "Upsell";
const KINDS: Kind[] = ["NN", "XSell", "FID", "Upsell"];
const KIND_LABEL: Record<Kind, string> = { NN: "Novo Negócio (NN)", XSell: "Cross-sell (XSell)", FID: "Fidelização (FID)", Upsell: "Upsell" };

const row = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "9px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 } as const;
const num = { ...input, width: 96, textAlign: "right" as const };
const unit = { fontSize: 12, color: c.muted, width: 70 };

/**
 * 16/12/2026: planos comissionais em Configurações (só o Administrador).
 * «Telefone» = comerciais e Chefes de Equipa; «Rua» = Gestores Comerciais. Ciclos já apurados (congelados) não mudam.
 */
export function CommissionPlanSettings() {
  const [which, setWhich] = useState<"commissions" | "commissionsField">("commissions");
  const [plans, setPlans] = useState<Record<"commissions" | "commissionsField", CommissionPlan> | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { api.settings().then((s) => setPlans({ commissions: s.commissions, commissionsField: s.commissionsField })).catch((e) => setError(e.message)); }, []);
  if (!plans) return <ErrorText>{error}</ErrorText>;
  const p = plans[which];
  const set = (patch: Partial<CommissionPlan>) => { setSaved(false); setPlans({ ...plans, [which]: { ...p, ...patch } }); };
  const n = (v: string) => (v.trim() === "" ? 0 : Number(v.replace(",", ".")));
  const field = (label: string, value: number, onChange: (v: number) => void, u: string, note?: string, step = 1) => (
    <div style={row}>
      <span>{label}{note && <span style={{ display: "block", fontSize: 12, color: c.muted }}>{note}</span>}</span>
      <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input type="number" min={0} step={step} aria-label={label} style={num} value={value} onChange={(e) => onChange(n(e.target.value))} />
        <span style={unit}>{u}</span>
      </span>
    </div>
  );
  async function save() {
    setError(""); setSaved(false);
    try { await api.saveSetting(which, p); setSaved(true); } catch (e) { setError((e as Error).message); }
  }
  const raaKinds = p.raaKinds ?? ["NN", "XSell"];
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 4 }}>
      <b style={{ fontSize: 16 }}>Planos comissionais</b>
      <span style={{ fontSize: 12, color: c.muted }}>Só a gerência vê. Uma alteração conta para os ciclos ainda não apurados; os apurados ficam como estão.</span>
      <div role="tablist" style={{ display: "flex", gap: 6, padding: "10px 0" }}>
        {([["commissions", "Comerciais de telefone"], ["commissionsField", "Gestores Comerciais (rua)"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={which === k} style={which === k ? btnDark : btn} onClick={() => { setWhich(k); setSaved(false); }}>{l}</button>
        ))}
      </div>

      <b style={{ fontSize: 13, color: c.muted, paddingTop: 6 }}>Pontos por €</b>
      {KINDS.map((k) => field(KIND_LABEL[k], p.pointsPerEuro[k], (v) => set({ pointsPerEuro: { ...p.pointsPerEuro, [k]: v } }), "pontos/€", undefined, 0.5))}

      <b style={{ fontSize: 13, color: c.muted, paddingTop: 14 }}>Escalões</b>
      <table style={{ borderCollapse: "collapse", fontSize: 14 }}>
        <thead><tr style={{ color: c.muted, fontSize: 12, textAlign: "left" }}><th style={{ padding: "6px 0", fontWeight: 600 }}>A partir de (pontos)</th><th style={{ fontWeight: 600 }}>Comissão (€)</th><th /></tr></thead>
        <tbody>{p.tiers.map(([pts, eur], i) => (
          <tr key={i} style={{ borderBottom: `1px solid ${c.line}` }}>
            <td style={{ padding: "6px 0" }}><input type="number" min={1} aria-label={`Escalão ${i + 1}: pontos`} style={num} value={pts} onChange={(e) => set({ tiers: p.tiers.map((t, j) => (j === i ? [n(e.target.value), t[1]] : t)) })} /></td>
            <td><input type="number" min={0} aria-label={`Escalão ${i + 1}: comissão`} style={num} value={eur} onChange={(e) => set({ tiers: p.tiers.map((t, j) => (j === i ? [t[0], n(e.target.value)] : t)) })} /></td>
            <td style={{ textAlign: "right" }}><button style={{ ...btn, height: 30 }} disabled={p.tiers.length <= 1} onClick={() => set({ tiers: p.tiers.filter((_, j) => j !== i) })}>Remover</button></td>
          </tr>
        ))}</tbody>
      </table>
      <div><button style={{ ...btn, height: 30, marginTop: 6 }} disabled={p.tiers.length >= 10} onClick={() => { const last = p.tiers[p.tiers.length - 1] ?? [0, 0]; set({ tiers: [...p.tiers, [last[0] + 500, last[1]]] }); }}>Acrescentar escalão</button></div>
      {field("Acima do último escalão", p.perPointAbove, (v) => set({ perPointAbove: v }), "€/ponto", undefined, 0.05)}

      <b style={{ fontSize: 13, color: c.muted, paddingTop: 14 }}>Mínimo (RAA) e regras</b>
      <div style={row}>
        <span>Tipos que contam para o mínimo (RAA)</span>
        <span style={{ display: "flex", gap: 10 }}>{KINDS.map((k) => (
          <label key={k} style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 13 }}>
            <input type="checkbox" checked={raaKinds.includes(k)} onChange={(e) => { const next = e.target.checked ? [...raaKinds, k] : raaKinds.filter((x) => x !== k); if (next.length) set({ raaKinds: KINDS.filter((x) => next.includes(x)) }); }} />{k}
          </label>
        ))}</span>
      </div>
      {field("Mínimo (RAA)", p.raaMin, (v) => set({ raaMin: v }), "€", "Abaixo do mínimo, a comissão é paga com a percentagem seguinte")}
      {field("Abaixo do mínimo, paga", p.penaltyPct, (v) => set({ penaltyPct: v }), "%")}
      {field("Sem comissão nenhuma abaixo de", p.zeroBelow ?? 0, (v) => set({ zeroBelow: v }), "€", "Valor dos tipos da RAA. 0 = não se aplica")}
      {field("Fora de carteira (FC) conta", p.fcFactor, (v) => set({ fcFactor: v }), "× (0,5 = metade)", undefined, 0.05)}
      {field("Campeão de NIFs: prémio", p.championPct, (v) => set({ championPct: v }), "%")}
      {field("Campeão de NIFs: mínimo", p.championMinNifs, (v) => set({ championMinNifs: v }), "NIFs")}

      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end", paddingTop: 12 }}>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado e registado na auditoria.</span>}
        <ErrorText>{error}</ErrorText>
        <button style={btnDark} onClick={save}>Guardar plano</button>
      </div>
    </section>
  );
}

const STATES: [string, string][] = [["concluded", "Concluído (ativa a linha)"], ["in_progress", "Em curso"], ["pending", "Pendente"], ["cancelled", "Cancelado (não ativada)"]];

/** 16/12/2026: correspondência do export de processos da NOS (texto do ficheiro → estado / tipo de venda no CRM). */
export function NosRulesSettings() {
  const [states, setStates] = useState<[string, string][] | null>(null);
  const [kinds, setKinds] = useState<[string, string][]>([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { api.settings().then((s) => { setStates(Object.entries(s.nosProcessRules.states)); setKinds(Object.entries(s.nosProcessRules.kinds)); }).catch((e) => setError(e.message)); }, []);
  if (!states) return <ErrorText>{error}</ErrorText>;
  async function save() {
    setError(""); setSaved(false);
    const clean = (l: [string, string][]) => Object.fromEntries(l.map(([k, v]) => [k.trim(), v] as const).filter(([k]) => k));
    try { await api.saveSetting("nosProcessRules", { states: clean(states!), kinds: clean(kinds) } as never); setSaved(true); } catch (e) { setError((e as Error).message); }
  }
  const table = (title: string, col: string, list: [string, string][], setList: (l: [string, string][]) => void, options: [string, string][]) => (
    <>
      <b style={{ fontSize: 13, color: c.muted, paddingTop: 10 }}>{title}</b>
      {list.map(([k, v], i) => (
        <div key={i} style={row}>
          <input aria-label={`${col} ${i + 1}`} style={{ ...input, flex: 1 }} value={k} onChange={(e) => { setSaved(false); setList(list.map((x, j) => (j === i ? [e.target.value, x[1]] : x))); }} />
          <span style={{ color: c.muted }}>→</span>
          <select aria-label={`No CRM ${i + 1}`} style={{ ...input, width: 230 }} value={v} onChange={(e) => { setSaved(false); setList(list.map((x, j) => (j === i ? [x[0], e.target.value] : x))); }}>
            {options.map(([o, l]) => <option key={o} value={o}>{l}</option>)}
          </select>
          <button style={{ ...btn, height: 30 }} disabled={list.length <= 1} onClick={() => { setSaved(false); setList(list.filter((_, j) => j !== i)); }}>Remover</button>
        </div>
      ))}
      <div><button style={{ ...btn, height: 30, marginTop: 6 }} onClick={() => { setSaved(false); setList([...list, ["", options[0]![0]]]); }}>Acrescentar</button></div>
    </>
  );
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 4 }}>
      <b style={{ fontSize: 16 }}>Processos NOS (correspondência)</b>
      <span style={{ fontSize: 12, color: c.muted }}>Texto que vem no export da NOS e o que quer dizer no CRM. Maiúsculas e acentos não contam. Um texto que não esteja aqui aparece no relatório da importação e não mexe na venda.</span>
      {table("«Estado Processo» / «Estado Negócio»", "Estado no ficheiro", states, setStates, STATES)}
      {table("«Tipo Movimento»", "Tipo no ficheiro", kinds, setKinds, KINDS.map((k) => [k, KIND_LABEL[k]]))}
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end", paddingTop: 12 }}>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado e registado na auditoria.</span>}
        <ErrorText>{error}</ErrorText>
        <button style={btnDark} onClick={save}>Guardar correspondência</button>
      </div>
    </section>
  );
}

const MULT_KINDS: Kind[] = ["NN", "XSell", "Upsell", "FID"];
const dec = (v: number) => String(v).replace(".", ",");
const parseDec = (t: string) => Number(t.replace(/\./g, "").replace(",", "."));

/**
 * Receita NOS (só gerência). Multiplicadores fixos até ao primeiro plano por escalões; a partir do ciclo de início de um
 * plano, o escalão é escolhido pelo valor de NN do ciclo da empresa toda e aplica-se a todas as vendas desse ciclo.
 */
export function NosRevenueSettings() {
  const [flat, setFlat] = useState<NosMult | null>(null);
  const [plans, setPlans] = useState<NosRevenuePlan[]>([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { api.settings().then((s) => { const { plans: p, ...f } = s.nosRevenue; setFlat(f); setPlans(p ?? []); }).catch((e) => setError(e.message)); }, []);
  if (!flat) return <ErrorText>{error}</ErrorText>;
  const edit = (f: (p: NosRevenuePlan[]) => NosRevenuePlan[]) => { setSaved(false); setPlans(f(plans.map((p) => ({ ...p, tiers: p.tiers.map((t) => ({ ...t, m: { ...t.m } })) })))); };
  async function save() {
    setError(""); setSaved(false);
    try { await api.saveSetting("nosRevenue", { ...flat!, plans }); setSaved(true); } catch (e) { setError((e as Error).message); }
  }
  const cell = { ...num, width: 78 };
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 8 }}>
      <b style={{ fontSize: 16 }}>Receita NOS (só gerência)</b>
      <span style={{ fontSize: 12, color: c.muted }}>Valor concluído × multiplicador. FC conta metade. Os planos por escalões começam no ciclo indicado; o escalão é escolhido pelo valor de NN do ciclo da empresa toda e vale para todas as vendas desse ciclo.</span>
      <b style={{ fontSize: 13, color: c.muted, paddingTop: 8 }}>Antes do primeiro plano por escalões</b>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {MULT_KINDS.map((k) => (
          <label key={k} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}>{k} ×
            <input aria-label={`${k} fixo`} style={cell} defaultValue={dec(flat[k])} onChange={(e) => { setSaved(false); setFlat({ ...flat, [k]: parseDec(e.target.value) }); }} />
          </label>
        ))}
      </div>
      {plans.map((p, pi) => (
        <div key={pi} style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 12 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <b style={{ fontSize: 13, color: c.muted }}>Plano a partir do ciclo</b>
            <input aria-label="Ciclo de início" style={{ ...input, width: 110 }} value={p.fromCycle} onChange={(e) => edit((l) => { l[pi]!.fromCycle = e.target.value.trim().toUpperCase(); return l; })} />
            <button style={{ ...btn, height: 30 }} onClick={() => edit((l) => l.filter((_, j) => j !== pi))}>Remover plano</button>
          </div>
          <table style={{ borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr>{["Escalão", "NN do ciclo a partir de", ...MULT_KINDS.map((k) => `${k} ×`), ""].map((h, i) => <th key={i} style={{ textAlign: "left", padding: "6px 8px", color: c.muted, fontWeight: 600, fontSize: 12 }}>{h}</th>)}</tr></thead>
            <tbody>
              {p.tiers.map((t, ti) => (
                <tr key={ti}>
                  <td style={{ padding: "4px 8px" }}>{ti === 0 ? "Base" : `${ti}.º`}</td>
                  <td style={{ padding: "4px 8px" }}><input aria-label={`Mínimo NN escalão ${ti}`} style={cell} disabled={ti === 0} defaultValue={dec(t.minNN)} onChange={(e) => edit((l) => { l[pi]!.tiers[ti]!.minNN = parseDec(e.target.value); return l; })} /> €</td>
                  {MULT_KINDS.map((k) => <td key={k} style={{ padding: "4px 8px" }}><input aria-label={`${k} escalão ${ti}`} style={cell} defaultValue={dec(t.m[k])} onChange={(e) => edit((l) => { l[pi]!.tiers[ti]!.m[k] = parseDec(e.target.value); return l; })} /></td>)}
                  <td style={{ padding: "4px 8px" }}>{ti > 0 && <button style={{ ...btn, height: 30 }} onClick={() => edit((l) => { l[pi]!.tiers.splice(ti, 1); return l; })}>Remover</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div><button style={{ ...btn, height: 30 }} onClick={() => edit((l) => { const last = l[pi]!.tiers.at(-1)!; l[pi]!.tiers.push({ minNN: last.minNN + 250, m: { ...last.m } }); return l; })}>Acrescentar escalão</button></div>
        </div>
      ))}
      <div><button style={{ ...btn, height: 30, marginTop: 8 }} onClick={() => edit((l) => [...l, { fromCycle: "", tiers: [{ minNN: 0, m: { ...flat } }] }])}>Novo plano por escalões</button></div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end", paddingTop: 12 }}>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado e registado na auditoria.</span>}
        <ErrorText>{error}</ErrorText>
        <button style={btnDark} onClick={save}>Guardar</button>
      </div>
    </section>
  );
}
