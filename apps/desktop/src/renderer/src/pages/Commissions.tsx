import { useEffect, useState } from "react";
import { api, type CommissionPerson, type CommissionPlan, type CommissionsReport, type User , type CommissionDiscount } from "../api";
import { c, card, Chip, ErrorText, fmtDate, fmtEur, fmtInt, input, Kpi, PageHeader, segItem, segWrap, td, th } from "../ui";

const KINDS = ["NN", "XSell", "FID", "Upsell"] as const;
const KIND_LABEL: Record<(typeof KINDS)[number], string> = { NN: "Novo Negócio", XSell: "Cross-sell", FID: "Fidelização", Upsell: "Upsell" };
const pts = (n: number) => fmtInt(Math.floor(n)) + (n % 1 ? `,${String(Math.round((n % 1) * 100)).padStart(2, "0").replace(/0$/, "")}` : "");
const STATUS: Record<string, [string, "warn" | "brand" | "ok", string]> = {
  estimated: ["Estimada", "warn", "o ciclo ainda está aberto"],
  provisional: ["Provisória", "brand", "a aguardar as confirmações da NOS"],
  final: ["Apurada", "ok", "valores fechados"],
};

/** Barra dos escalões: onde a pessoa está e quanto falta para o próximo. */
function TierBar({ p, plan }: { p: CommissionPerson; plan: CommissionPlan }) {
  // Escala por troços iguais (0 → Nível 1 → … → topo → além), para os valores não se sobreporem.
  const marks = [0, ...plan.tiers.map(([t]) => t)];
  const top = marks[marks.length - 1]!;
  marks.push(Math.max(top * 1.2, p.points));
  const seg = 100 / (marks.length - 1);
  const pos = (v: number) => {
    for (let i = 1; i < marks.length; i++) if (v <= marks[i]!) return seg * (i - 1 + (v - marks[i - 1]!) / (marks[i]! - marks[i - 1]!));
    return 100;
  };
  const next = plan.tiers.find(([t]) => t > p.points);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ position: "relative", height: 12, borderRadius: 999, background: c.fill }}>
        <div style={{ position: "absolute", inset: 0, width: `${pos(p.points)}%`, borderRadius: 999, background: c.accent }} />
        {plan.tiers.map(([t], i) => <span key={t} title={`Nível ${i + 1}`} style={{ position: "absolute", left: `${pos(t)}%`, top: -3, width: 2, height: 18, background: c.ink, opacity: 0.35 }} />)}
      </div>
      <div style={{ position: "relative", height: 32, fontSize: 12, color: c.muted }}>
        {plan.tiers.map(([t, v], i) => (
          <span key={t} style={{ position: "absolute", left: `${pos(t)}%`, transform: "translateX(-50%)", textAlign: "center", whiteSpace: "nowrap", fontWeight: p.level === i + 1 ? 800 : 500, color: p.level === i + 1 ? c.ink : c.muted }}>
            {fmtInt(t)}<br />{fmtEur(v)}
          </span>
        ))}
      </div>
      <div style={{ fontSize: 14 }}>
        {next ? <>Faltam <b>{pts(next[0] - p.points)} pontos</b> para o Nível {plan.tiers.indexOf(next) + 1} ({fmtEur(next[1])}).</>
          : plan.perPointAbove > 0 ? <>Acima do topo: cada ponto extra vale {fmtEur(plan.perPointAbove)}.</> : <>Chegou ao último escalão: é o máximo do plano.</>}
      </div>
    </div>
  );
}

/** 12 dez: «Confirmada» (só Ativas) ao lado da «Previsão» (com as vendas ainda por ativar). */
function ForecastCard({ p, plan }: { p: CommissionPerson; plan: CommissionPlan }) {
  const f = p.forecast!;
  return (
    <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, padding: 20, display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.6fr)", gap: 24, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: c.muted }}>Confirmada</span>
        <b style={{ fontSize: 28 }}>{fmtEur(p.total)}</b>
        <span style={{ fontSize: 13, color: c.muted }}>{pts(p.points)} pontos · {p.level ? `Nível ${p.level}` : "sem nível"}<br />só linhas Ativas</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: c.accent }}>Previsão</span>
        <b style={{ fontSize: 28, color: c.accent }}>{fmtEur(f.total)}</b>
        <span style={{ fontSize: 13, color: c.muted }}>{pts(f.points)} pontos · {f.level ? `Nível ${f.level}` : "sem nível"}{f.penalized && f.pendingLines + p.lines > 0 ? " · abaixo da RAA" : ""}<br />
          {f.pendingLines ? `inclui ${f.pendingLines} ${f.pendingLines === 1 ? "linha" : "linhas"} por ativar (${fmtEur(f.pendingValue)})` : "sem vendas por ativar"}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: c.muted }}>Se as vendas por ativar ativarem neste ciclo</span>
        <TierBar p={{ ...p, points: f.points, level: f.level }} plan={plan} />
        <span style={{ fontSize: 12, color: c.muted }}>A previsão conta as vendas Vendida e Em ativação no ciclo em curso. Se não ativarem até ao fim do ciclo, passam para o seguinte. Pode mudar com a ativação da NOS.</span>
      </div>
    </section>
  );
}

const raaLabel = (plan: CommissionPlan) => {
  const k = plan.raaKinds ?? ["NN", "XSell"];
  return k.length === 1 && k[0] === "NN" ? "Novo Negócio" : `RAA (${k.map((x) => (x === "XSell" ? "Cross-sell" : x)).join(" + ")})`;
};

/** 15 dez: aba «Plano» — o plano comissional explicado, com os valores das Configurações. */
function PlanView({ plan, title, who }: { plan: CommissionPlan; title: string; who: string }) {
  const kinds = plan.raaKinds ?? ["NN", "XSell"];
  const kindsTxt = kinds.map((k) => KIND_LABEL[k]).join(" + ");
  const top = plan.tiers[plan.tiers.length - 1]!;
  const ex = 100 * plan.pointsPerEuro.NN;
  const rules: [string, string][] = [
    ...(plan.zeroBelow ? [[`Mínimo para receber`, `Sem ${fmtEur(plan.zeroBelow)} de ${kindsTxt} no ciclo, não há comissão.`] as [string, string]] : []),
    [plan.zeroBelow ? "Comissão inteira" : "RAA mínima", `Abaixo de ${fmtEur(plan.raaMin)} de ${kindsTxt}, recebe ${plan.penaltyPct} % da comissão; a partir daí, recebe a comissão inteira.`],
    ["Máximo", plan.perPointAbove > 0 ? `Acima de ${fmtInt(top[0])} pontos, cada ponto extra vale ${fmtEur(plan.perPointAbove)}.` : `${fmtEur(top[1])} por ciclo (${fmtInt(top[0])} pontos ou mais).`],
    ["Fora de carteira (FC)", `Conta ${Math.round(plan.fcFactor * 100)} % no valor, nos pontos e no mínimo.`],
    ["Campeão de NIFs", `+${plan.championPct} % para quem tiver mais NIFs no ciclo (mínimo ${plan.championMinNifs}; empate: mais ${kindsTxt}).`],
    ["Base de cálculo", "Vendas concluídas (ativadas), sem IVA. Conta no ciclo da data de ativação."],
    ["Pagamento", "60 dias depois do fecho do ciclo (N+60). Ciclos de 4 semanas, 13 por ano."],
    ["Cancelamentos", "Um cancelamento (chargeback) recalcula o ciclo da venda; a diferença é descontada no pagamento seguinte."],
  ];
  return (
    <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, padding: 20, display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
      <div><b style={{ fontSize: 17 }}>{title}</b><div style={{ fontSize: 13, color: c.muted }}>{who}</div></div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 24 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: c.muted }}>Pontos por cada € de mensalidade</span>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <tbody>
              {(["NN", "XSell", "Upsell", "FID"] as const).map((k) => (
                <tr key={k}><td style={td}>{KIND_LABEL[k]}</td><td style={{ ...td, textAlign: "right", fontWeight: 800 }}>{String(plan.pointsPerEuro[k]).replace(".", ",")}</td></tr>
              ))}
            </tbody>
          </table>
          <span style={{ fontSize: 12, color: c.muted }}>Exemplo: um cliente novo de 100 €/mês vale {fmtInt(ex)} pontos.</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: c.muted }}>Escalões por ciclo</span>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr><th style={th}>Nível</th><th style={{ ...th, textAlign: "right" }}>Pontos</th><th style={{ ...th, textAlign: "right" }}>Comissão</th></tr></thead>
            <tbody>
              {plan.tiers.map(([t, v], i) => (
                <tr key={t}><td style={td}>Nível {i + 1}</td><td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtInt(t)}{i === plan.tiers.length - 1 && plan.perPointAbove === 0 ? " ou mais" : ""}</td><td style={{ ...td, textAlign: "right", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{fmtEur(v)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: c.muted }}>Regras</span>
        {rules.map(([l, t]) => (
          <div key={l} style={{ display: "flex", gap: 16, padding: "10px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
            <b style={{ width: 190, flexShrink: 0 }}>{l}</b><span>{t}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Detail({ p, plan, discounts = [] }: { p: CommissionPerson; plan: CommissionPlan; discounts?: CommissionDiscount[] }) {
  const zero = p.raa < (plan.zeroBelow ?? 0);
  const steps: [string, string, string?][] = [
    [`Escalão${p.level ? ` · Nível ${p.level}` : " · sem nível"}`, fmtEur(p.base), plan.perPointAbove > 0 && p.points > plan.tiers[plan.tiers.length - 1]![0] ? `inclui ${pts(p.points - plan.tiers[plan.tiers.length - 1]![0])} pontos × ${fmtEur(plan.perPointAbove)}` : undefined],
    zero
      ? [`${raaLabel(plan)} ${fmtEur(p.raa)}`, "sem comissão", `abaixo do mínimo de ${fmtEur(plan.zeroBelow ?? 0)} para receber`]
      : [`${raaLabel(plan)} ${fmtEur(p.raa)}`, p.penalized ? `× ${plan.penaltyPct} %` : "cumpre", p.penalized ? `abaixo de ${fmtEur(plan.raaMin)}: recebe ${plan.penaltyPct} %` : `mínimo ${fmtEur(plan.raaMin)}`],
    [`Campeão de NIFs · ${p.nifs} NIFs`, p.champion ? `+ ${fmtEur(p.bonus)}` : "—", p.champion ? `+${plan.championPct} % sobre o valor depois da RAA` : `precisa de pelo menos ${plan.championMinNifs} NIFs e de ser o primeiro (empate: mais RAA, depois mais NN)`],
  ];
  return (
    <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, padding: 20, display: "grid", gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 1fr)", gap: 28 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <b style={{ fontSize: 17 }}>{p.name}</b>
          {p.champion && <Chip tone="ok">Campeão de NIFs</Chip>}
          {p.field && <Chip tone="brand">Plano do vendedor de rua</Chip>}
        </div>
        <TierBar p={p} plan={plan} />
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr><th style={th}>Tipo</th><th style={{ ...th, textAlign: "right" }}>Valor concluído</th><th style={{ ...th, textAlign: "right" }}>Pontos por €</th><th style={{ ...th, textAlign: "right" }}>Pontos</th></tr></thead>
          <tbody>
            {KINDS.map((k) => (
              <tr key={k}>
                <td style={td}>{KIND_LABEL[k]}</td>
                <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtEur(p.value[k])}</td>
                <td style={{ ...td, textAlign: "right", color: c.muted }}>{String(plan.pointsPerEuro[k]).replace(".", ",")}</td>
                <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{pts(p.value[k] * plan.pointsPerEuro[k])}</td>
              </tr>
            ))}
            <tr><td style={{ ...td, fontWeight: 700, borderBottom: 0 }}>Total</td><td style={{ ...td, borderBottom: 0 }} /><td style={{ ...td, borderBottom: 0 }} /><td style={{ ...td, borderBottom: 0, textAlign: "right", fontWeight: 800 }}>{pts(p.points)}</td></tr>
          </tbody>
        </table>
        <span style={{ fontSize: 12, color: c.muted }}>Linhas fora de carteira (FC) contam {Math.round(plan.fcFactor * 100)} % no valor, nos pontos e na RAA.</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: c.muted }}>Como se chega à comissão</span>
        {steps.map(([l, v, h], i) => (
          <div key={i} style={{ display: "flex", gap: 12, padding: "12px 0", borderBottom: `1px solid ${c.line}` }}>
            <span style={{ width: 24, height: 24, borderRadius: 999, background: c.fill, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800, flexShrink: 0 }}>{i + 1}</span>
            <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{l}</div>{h && <div style={{ fontSize: 12, color: c.muted }}>{h}</div>}</div>
            <b style={{ whiteSpace: "nowrap", color: i === 1 && (p.penalized || zero) ? c.danger : c.ink }}>{v}</b>
          </div>
        ))}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", paddingTop: 14 }}>
          <span style={{ fontWeight: 700 }}>Comissão do ciclo</span>
          <b style={{ fontSize: 26 }}>{fmtEur(p.total)}</b>
        </div>
        {(discounts.length > 0 || (p.carried ?? 0) > 0) && (
          <>
            <span style={{ fontSize: 13, fontWeight: 700, color: c.muted, marginTop: 14 }}>Descontos de chargeback neste pagamento</span>
            {discounts.map((d) => (
              <div key={d.id} style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{d.company ?? d.nif} · {d.kind} · CB {d.type === "partial" ? "Parcial" : "Total"}</div>
                  <div style={{ fontSize: 12, color: c.muted }}>Venda de {d.originCycle}: {pts(d.lostPoints)} de {pts(d.cyclePoints)} pontos ({Math.round((d.lostPoints / d.cyclePoints) * 1000) / 10} %) × comissão de {fmtEur(d.cycleTotal)}</div>
                </div>
                <b style={{ whiteSpace: "nowrap", color: c.danger }}>− {fmtEur(d.amount)}</b>
              </div>
            ))}
            {(p.carried ?? 0) > 0 && (
              <div style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
                <div style={{ flex: 1, fontWeight: 600 }}>Desconto que transitou do pagamento anterior</div>
                <b style={{ whiteSpace: "nowrap", color: c.danger }}>− {fmtEur(p.carried!)}</b>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", paddingTop: 14 }}>
              <span style={{ fontWeight: 700 }}>A receber neste pagamento</span>
              <b style={{ fontSize: 26, color: c.ink }}>{fmtEur(p.toPay ?? p.total)}</b>
            </div>
            {(p.carryOut ?? 0) > 0 && <span style={{ fontSize: 13, color: c.danger }}>Faltam descontar {fmtEur(p.carryOut!)}: passam para o pagamento seguinte.</span>}
          </>
        )}
      </div>
    </section>
  );
}

export function Commissions({ me }: { me: User }) {
  const [cycle, setCycle] = useState<string>("");
  const [data, setData] = useState<(CommissionsReport & { cycles: string[] }) | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"results" | "plan">("results");
  useEffect(() => {
    api.commissions(cycle || undefined).then((d) => { setData(d); setErr(""); }).catch((e: Error) => setErr(e.message));
  }, [cycle]);
  if (!data) return <div style={{ display: "flex", flexDirection: "column", gap: 20 }}><PageHeader eyebrow="Pontos, escalão e comissão por ciclo" title="Comissões" /><ErrorText>{err}</ErrorText></div>;
  const [stLabel, stTone, stHint] = STATUS[data.status]!;
  const single = data.people.length === 1;
  const current = data.people.find((p) => p.userId === sel) ?? data.people[0];
  const total = data.people.reduce((a, p) => a + p.total, 0);
  const champ = data.people.find((p) => p.champion);
  const planOf = (p: CommissionPerson) => (p.field ? data.fieldPlan : data.plan);
  const tabs = data.myPlan && (
    <div style={segWrap} role="tablist">
      <button role="tab" aria-selected={tab === "results"} style={segItem(tab === "results")} onClick={() => setTab("results")}>Resultados</button>
      <button role="tab" aria-selected={tab === "plan"} style={segItem(tab === "plan")} onClick={() => setTab("plan")}>Plano</button>
    </div>
  );
  if (tab === "plan" && data.myPlan) return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader eyebrow="Como se calcula a comissão" title="Comissões" actions={tabs} />
      {data.myPlan === "field" ? <PlanView plan={data.fieldPlan} title="O seu plano comissional" who="Vendedor de rua" />
        : <PlanView plan={data.plan} title="O seu plano comissional" who="Comercial" />}
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader eyebrow="Pontos, escalão e comissão por ciclo" title="Comissões" actions={<div style={{ display: "flex", gap: 10, alignItems: "center" }}>{tabs}
        <select aria-label="Ciclo" style={input} value={data.cycle} onChange={(e) => setCycle(e.target.value)}>
          {data.cycles.map((x) => <option key={x} value={x}>{x}</option>)}
        </select></div>
      } />
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, flexWrap: "wrap" }}>
        <Chip tone={stTone}>{stLabel}</Chip>
        <span style={{ color: c.muted }}>{data.cycle}: {fmtDate(data.start)} a {fmtDate(data.end)} · {data.frozenAt ? `congelada a ${fmtDate(data.frozenAt.slice(0, 10))} (o que mudar depois entra como acerto)` : stHint} · pagamento a {fmtDate(data.payOn)} (N+60)</span>
      </div>
      {!single && (
        <div style={{ display: "flex", gap: 12 }}>
          <Kpi label="Comissões do ciclo" value={fmtEur(total)} hint={`${data.people.filter((p) => p.total > 0).length} de ${data.people.length} com comissão`} />
          <Kpi label="Abaixo do mínimo" value={data.people.filter((p) => p.penalized && p.lines > 0).length} hint="pagos a 50 % ou sem comissão" />
          <Kpi label="Campeão de NIFs" value={champ ? champ.name.split(" ")[0] : "—"} hint={champ ? `${champ.nifs} NIFs · +${fmtEur(champ.bonus)}` : data.champion === "other" ? "de outra equipa" : `ninguém com ${data.plan.championMinNifs} NIFs`} />
          {data.showRevenue && <Kpi label="Receita NOS (só gerência)" value={fmtEur(data.people.reduce((a, p) => a + (p.nosRevenue ?? 0), 0))} hint={data.nos?.tier != null ? `${data.nos.tier === 0 ? "escalão base" : `${data.nos.tier}.º escalão`} · NN da empresa ${fmtEur(data.nos.companyNN)} · NN ×${String(data.nos.m.NN).replace(".", ",")}` : "valor concluído × multiplicador"} />}
        </div>
      )}
      {!single && (
        <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr>
              <th style={th}>Comercial</th>{KINDS.map((k) => <th key={k} style={{ ...th, textAlign: "right" }}>{k}</th>)}
              <th style={{ ...th, textAlign: "right" }}>Pontos</th><th style={th}>Nível</th><th style={{ ...th, textAlign: "right" }}>RAA</th><th style={{ ...th, textAlign: "right" }}>NIFs</th>
              <th style={{ ...th, textAlign: "right" }}>Comissão</th><th style={{ ...th, textAlign: "right" }}>Descontos CB</th><th style={{ ...th, textAlign: "right" }}>A receber</th>{data.forecast && <th style={{ ...th, textAlign: "right", color: c.accent }}>Previsão</th>}{data.showRevenue && <th style={{ ...th, textAlign: "right" }}>Receita NOS</th>}
            </tr></thead>
            <tbody>
              {data.people.map((p) => (
                <tr key={p.userId} onClick={() => setSel(p.userId)} style={{ cursor: "pointer", background: current?.userId === p.userId ? c.brandSoft : undefined }}>
                  <td style={{ ...td, fontWeight: 700 }}>{p.name}</td>
                  {KINDS.map((k) => <td key={k} style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", color: p.value[k] ? c.ink : c.muted }}>{fmtEur(p.value[k])}</td>)}
                  <td style={{ ...td, textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{pts(p.points)}</td>
                  <td style={td}>{p.level ? `Nível ${p.level}` : <span style={{ color: c.muted }}>—</span>}</td>
                  <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", color: p.penalized && p.lines ? c.danger : c.ink }}>{fmtEur(p.raa)}</td>
                  <td style={{ ...td, textAlign: "right" }}>{p.nifs}{p.champion && " 🏆"}</td>
                  <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{fmtEur(p.total)}</td>
                  <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", color: p.discount ? c.danger : c.muted }}>{p.discount ? `− ${fmtEur(p.discount)}` : "—"}</td>
                  <td style={{ ...td, textAlign: "right", fontWeight: 800, whiteSpace: "nowrap" }}>{fmtEur(p.toPay ?? p.total)}</td>
                  {data.forecast && <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", color: c.accent, fontWeight: 700 }}>{p.forecast ? fmtEur(p.forecast.total) : "—"}</td>}
                  {data.showRevenue && <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", color: c.muted }}>{fmtEur(p.nosRevenue ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {current?.forecast && <ForecastCard p={current} plan={planOf(current)} />}
      {current && <Detail p={current} plan={planOf(current)} discounts={(data.discounts ?? []).filter((d) => d.userId === current.userId)} />}
      {!current && <section style={{ ...card, padding: 24, color: c.muted }}>Sem comerciais para mostrar.</section>}
      <span style={{ fontSize: 12, color: c.muted }}>
        Conta o valor concluído das linhas Ativas com data de ativação neste ciclo{me.role === "sales" ? "" : " (os descontos de chargeback entram com os ficheiros RUN/CB da NOS, na comissão seguinte a receber)"}.
      </span>
    </div>
  );
}
