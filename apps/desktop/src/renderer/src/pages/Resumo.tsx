import { useEffect, useState, type ReactNode } from "react";
import { cycleForDate } from "@basecom/shared";
import { api, type MyDay, type User } from "../api";
import { Avatar, btnDark, c, card, fmtEur, fmtInt, nameCase, sectionLabel } from "../ui";
import { STATE_LABEL } from "./WorkState";

type TeamRow = Awaited<ReturnType<typeof api.teamTime>>[number];

/**
 * Resumo (design v2, maqueta «Resumo»): saudação, a próxima tarefa, os pontos do ciclo num anel, os números de hoje,
 * «Equipa agora» (Administrador e Chefe de Equipa) e «Precisa de atenção». Atualiza a cada 30 segundos.
 */
export function Resumo({ me, onOpenCompany, onNavigate }: { me: User; onOpenCompany: (id: string) => void; onNavigate: (p: "agenda" | "oportunidades" | "recebidas") => void }) {
  const [d, setD] = useState<MyDay | null>(null);
  const [team, setTeam] = useState<TeamRow[] | null>(null);
  const [photos, setPhotos] = useState<Record<string, string | null>>({});
  const lead = me.role !== "sales";
  useEffect(() => {
    const load = () => {
      api.myDay().then(setD).catch(() => undefined);
      if (lead) api.teamTime().then(setTeam).catch(() => setTeam([]));
    };
    load(); const t = setInterval(load, 30_000);
    if (lead) api.agendaPeople().then((l) => setPhotos(Object.fromEntries(l.map((p) => [p.id, p.photo])))).catch(() => undefined);
    return () => clearInterval(t);
  }, [me.id]);

  const h = new Date().getHours();
  const hello = h < 13 ? "Bom dia" : h < 20 ? "Boa tarde" : "Boa noite";
  const today = (() => { const t = new Date().toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" }); return t.charAt(0).toUpperCase() + t.slice(1); })();
  const next = d?.next[0];
  const cyc = cycleForDate(new Date());
  const daysLeft = Math.max(0, Math.ceil((cyc.end.getTime() - Date.now()) / 86_400_000));
  const attention: [string, string, string, () => void][] = d ? [
    ...(d.late > 0 && me.role !== "admin" ? [[`${d.late} tarefa${d.late === 1 ? "" : "s"} atrasada${d.late === 1 ? "" : "s"} na agenda`, "red", "agora", () => onNavigate("agenda")] as [string, string, string, () => void]] : []),
    ...(d.oppsLate > 0 ? [[`${d.oppsLate} oportunidade${d.oppsLate === 1 ? "" : "s"} atrasada${d.oppsLate === 1 ? "" : "s"} · sem atividade`, "red", "hoje", () => onNavigate("oportunidades")] as [string, string, string, () => void]] : []),
    ...(d.oppsWarn > 0 ? [[`${d.oppsWarn} oportunidade${d.oppsWarn === 1 ? "" : "s"} em alerta`, "amber", "hoje", () => onNavigate("oportunidades")] as [string, string, string, () => void]] : []),
    ...(d.incoming.toReturn > 0 ? [[`${d.incoming.toReturn} chamada${d.incoming.toReturn === 1 ? "" : "s"} recebida${d.incoming.toReturn === 1 ? "" : "s"} por retribuir`, "amber", "hoje", () => onNavigate("recebidas")] as [string, string, string, () => void]] : []),
  ] : [];

  return (
    <>
      <div>
        <h1 style={{ margin: 0, fontSize: 40, lineHeight: "46px", fontWeight: 800, letterSpacing: "-1px" }}>{hello}, {me.name.split(" ")[0]}.</h1>
        <span style={{ fontSize: 16, color: c.muted }}>{today}</span>
      </div>
      {next && (
        <section style={{ ...card, padding: "14px 16px 14px 20px", display: "flex", alignItems: "center", gap: 14 }}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: "0 0 22px", fill: "none", stroke: new Date(next.dueAt) < new Date() ? c.danger : c.accent, strokeWidth: 1.8, strokeLinecap: "round" }}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
          <span style={{ flex: 1, fontSize: 16, minWidth: 0 }}><b>Às {new Date(next.dueAt).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}</b> {next.type} · {nameCase(next.company)}</span>
          <button style={{ ...btnDark, height: 36 }} onClick={() => onOpenCompany(next.companyId)}>Abrir</button>
        </section>
      )}
      {!d ? <span style={{ color: c.muted }}>A carregar…</span> : (
        <>
          {/* 15/12/2026 (o Leonardo): o painel do Administrador não mostra objetivo nem comissão. */}
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.6fr) minmax(0, 1fr)", gap: 18 }}>
            {/* 16/12/2026: no lugar do objetivo, o Administrador vê a faturação do ciclo (vendida e ativa). */}
            {me.role === "admin" && d.billing && <BillingCard b={d.billing} daysLeft={daysLeft} />}
            {me.role !== "admin" && (() => {
              const p = d.points, goal = p.next?.points ?? Math.max(1, p.confirmed + p.forecast);
              const R = 70, L = 2 * Math.PI * R, f1 = Math.min(1, p.confirmed / goal), f2 = Math.min(1 - f1, p.forecast / goal);
              return (
                <section style={{ ...card, padding: "26px 30px", display: "flex", alignItems: "center", gap: 30 }}>
                  <div style={{ position: "relative", width: 170, height: 170, flex: "0 0 170px" }}>
                    <svg width="170" height="170" viewBox="0 0 170 170" aria-hidden="true" style={{ transform: "rotate(-90deg)" }}>
                      <circle cx="85" cy="85" r={R} fill="none" stroke={c.selected} strokeWidth="14" />
                      {f2 > 0 && <circle cx="85" cy="85" r={R} fill="none" stroke={c.accent} strokeOpacity="0.3" strokeWidth="14" strokeDasharray={`${(f1 + f2) * L} ${L}`} />}
                      <circle cx="85" cy="85" r={R} fill="none" stroke={c.accent} strokeWidth="14" strokeLinecap={f1 > 0 ? "round" : "butt"} strokeDasharray={`${f1 * L} ${L}`} />
                    </svg>
                    <span style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                      <b style={{ fontSize: 34, letterSpacing: "-1px", fontVariantNumeric: "tabular-nums" }}>{fmtInt(p.confirmed)}</b>
                      {p.next && <span style={{ fontSize: 13, color: c.muted }}>de {fmtInt(p.next.points)} pontos</span>}
                    </span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                    <span style={{ ...sectionLabel, fontSize: 15 }}>Objetivo do ciclo {p.cycle}</span>
                    <b style={{ fontSize: 26, letterSpacing: "-0.5px" }}>{p.next ? `Faltam ${fmtInt(Math.max(0, p.next.points - p.confirmed))} pontos` : "Último escalão atingido"}</b>
                    <span style={{ fontSize: 15, color: c.muted }}>{p.next ? `para o próximo escalão · comissão de ${fmtEur(p.next.bonus).replace(",00", "")}.` : ""}{p.forecast > 0 ? ` +${fmtInt(p.forecast)} pontos em propostas abertas.` : ""}</span>
                    <div style={{ display: "flex", gap: 32, marginTop: 10 }}>
                      <Stat label="Faltam" value={`${daysLeft} dia${daysLeft === 1 ? "" : "s"}`} />
                      <Stat label="Propostas abertas" value={`${fmtInt(p.forecast)} pts`} />
                    </div>
                  </div>
                </section>
              );
            })()}
            <section style={{ ...card, padding: "22px 28px", display: "flex", flexDirection: "column", gap: 14 }}>
              <span style={{ ...sectionLabel, fontSize: 15 }}>Hoje</span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>
                <Big n={d.calls} label="chamadas" /><Big n={d.effective} label="atendidas" />
                <Big n={d.proposals} label={d.proposals === 1 ? "proposta" : "propostas"} /><Big n={d.sales} label={d.sales === 1 ? "venda" : "vendas"} />
              </div>
            </section>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: lead ? "1fr 1fr" : "1fr", gap: 18 }}>
            {lead && (
              <section style={{ ...card, padding: "22px 28px", display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ display: "flex", justifyContent: "space-between" }}><span style={{ ...sectionLabel, fontSize: 15 }}>Equipa agora</span><span style={{ fontSize: 13, color: c.faint }}>chamadas</span></span>
                {team === null ? <span style={{ color: c.muted, fontSize: 14 }}>A carregar…</span> : team.filter((p) => p.role !== "admin" || p.id === me.id).map((p, i) => {
                  const col = p.state === "working" ? c.ok : p.state === "client" ? c.accent : p.state ? c.warn : c.faint;
                  return (
                    <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 0", borderTop: i ? `1px solid ${c.line}` : "none" }}>
                      <Avatar name={p.name} photo={photos[p.id]} size={40} />
                      <span style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
                        <b style={{ fontSize: 15.5 }}>{p.name}</b>
                        <span style={{ fontSize: 13.5, color: c.muted, display: "inline-flex", alignItems: "center", gap: 6 }}><span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 999, background: col }} />{p.state ? STATE_LABEL[p.state] : "Sem sessão"}</span>
                      </span>
                      <b style={{ fontSize: 16, fontVariantNumeric: "tabular-nums" }}>{p.calls.calls}</b>
                    </div>
                  );
                })}
              </section>
            )}
            <section style={{ ...card, padding: "22px 28px", display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ ...sectionLabel, fontSize: 15 }}>Precisa de atenção</span>
              {attention.length === 0 && <span style={{ fontSize: 15, color: c.muted, padding: "8px 0" }}>Nada em atraso. Bom trabalho.</span>}
              {attention.map(([t, tone, when, fn], i) => (
                <button key={t} onClick={fn} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 0", border: 0, borderTop: i ? `1px solid ${c.line}` : "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 15, color: c.ink, textAlign: "left" }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: tone === "red" ? c.danger : c.warn }} />
                  <span style={{ flex: 1 }}>{t}</span><span style={{ fontSize: 13, color: c.faint }}>{when}</span>
                </button>
              ))}
            </section>
          </div>
        </>
      )}
    </>
  );
}

function Big({ n, label }: { n: number; label: string }) {
  return <span style={{ display: "flex", flexDirection: "column" }}><b style={{ fontSize: 40, lineHeight: "44px", letterSpacing: "-1px", fontVariantNumeric: "tabular-nums" }}>{n}</b><span style={{ fontSize: 15, color: c.muted }}>{label}</span></span>;
}
function Stat({ label, value }: { label: string; value: ReactNode }) {
  return <span style={{ display: "flex", flexDirection: "column" }}><span style={{ fontSize: 13.5, color: c.muted }}>{label}</span><b style={{ fontSize: 22, letterSpacing: "-0.3px" }}>{value}</b></span>;
}

const dmy = (iso: string) => iso.split("-").reverse().join("/");

function BillingCard({ b, daysLeft }: { b: NonNullable<MyDay["billing"]>; daysLeft: number }) {
  const part = (title: string, x: NonNullable<MyDay["billing"]>["sold"], hint: string) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <span style={{ fontSize: 14, color: c.muted, fontWeight: 600 }}>{title}</span>
      <b style={{ fontSize: 30, letterSpacing: "-0.8px", fontVariantNumeric: "tabular-nums" }}>{fmtEur(x.monthly)}<span style={{ fontSize: 15, color: c.muted, fontWeight: 600 }}> /mês</span></b>
      <span style={{ fontSize: 14, color: c.muted }}>Valor concluído {fmtEur(x.value)}</span>
      <span style={{ fontSize: 13, color: c.faint }}>{fmtInt(x.sales)} venda{x.sales === 1 ? "" : "s"} · {fmtInt(x.lines)} linha{x.lines === 1 ? "" : "s"} · {hint}</span>
    </div>
  );
  return (
    <section style={{ ...card, padding: "22px 28px", display: "flex", flexDirection: "column", gap: 14 }}>
      <span style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
        <span style={{ ...sectionLabel, fontSize: 15 }}>Faturação do ciclo {b.cycle}</span>
        <span style={{ fontSize: 13, color: c.faint }}>{dmy(b.start)} a {dmy(b.end)} · faltam {daysLeft} dia{daysLeft === 1 ? "" : "s"}</span>
      </span>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
        {part("Vendida", b.sold, "registadas no ciclo")}
        {part("Ativa", b.active, "ativadas no ciclo")}
      </div>
    </section>
  );
}
