import { useEffect, useState } from "react";
import { api, WORK_EVENT, type DaySummary, type Role, type WorkState } from "../api";
import { c, tone } from "../ui";
import { StartClientDialog } from "./ClientWork";

export const STATE_LABEL: Record<WorkState, string> = {
  working: "A trabalhar", training: "Formação", break: "Intervalo", switch: "Mudança de campanha",
  office: "Office", client: "Em cliente", support: "Apoio",
};
export const mmss = (s: number) => `${s < 0 ? "-" : ""}${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, "0")}`;
const LEADS: Role[] = ["admin", "team_lead"];
/** Ponto de cor de cada estado (desenho 18). */
export const STATE_DOT: Record<WorkState, string> = { working: tone.sage, office: tone.blue, break: tone.sand, training: tone.plum, support: tone.teal, switch: tone.slate, client: tone.orange };

/**
 * Estados (decisões de 16 nov 2026).
 * Comercial: A trabalhar · Office (limite do dia; no fim passa sozinho a A trabalhar) · Intervalo · + Em cliente.
 * Chefe de Equipa e Administrador: A trabalhar · Apoio (sem limite) · Formação · Intervalo · + Em cliente.
 * Fora de «A trabalhar» não são marcadas chamadas.
 */
export function WorkStates({ role, onChange, disabled }: { role: Role; onChange?: (s: DaySummary) => void; disabled?: boolean }) {
  const [d, setD] = useState<DaySummary | null>(null);
  const [at, setAt] = useState(Date.now());
  const [starting, setStarting] = useState(false);
  const apply = (x: DaySummary) => { setD(x); setAt(Date.now()); onChange?.(x); };
  const load = () => api.today().then(apply).catch(() => undefined);
  // Volta a ler logo a seguir ao primeiro sinal de presença (ao entrar, o estado ainda pode não existir).
  useEffect(() => {
    load(); const first = setTimeout(load, 2500); const t = setInterval(load, 30_000);
    window.addEventListener(WORK_EVENT, load);
    return () => { clearTimeout(first); clearInterval(t); window.removeEventListener(WORK_EVENT, load); };
  }, []);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const extra = d ? Math.floor((Date.now() - at) / 1000) : 0;
  const live = (s: WorkState) => (d?.state === s ? extra : 0);
  const officeLeft = d ? d.limits.officeSeconds - d.seconds.office - live("office") : 1;
  // Office no limite: o tempo fecha e passa sozinho a «A trabalhar».
  useEffect(() => { if (d?.state === "office" && officeLeft <= 0) api.setWorkState("working").then(apply).catch(() => undefined); }, [d?.state, officeLeft <= 0]);
  if (!d) return null;
  const breakLeft = d.limits.breakSeconds - d.used.break - live("break");
  const lead = LEADS.includes(role);
  const inClient = d.state === "client";
  const set = (s: WorkState) => api.setWorkState(s).then(apply).catch(() => undefined);
  // Design v2 (guia, secção 4): controlo segmentado na barra de topo; o selecionado fica branco com sombra leve.
  const wrap = { display: "inline-flex", alignItems: "center", gap: 2, padding: 3, borderRadius: 11, background: c.fill } as const;
  const seg = (on: boolean, warn = false) => ({ height: 30, padding: "0 14px", borderRadius: 8, border: 0, background: on ? c.card : "transparent", boxShadow: on ? "0 1px 3px rgba(0,0,0,.12)" : "none", color: warn ? c.danger : c.ink, fontWeight: on ? 700 : 500, fontSize: 13.5, fontFamily: "inherit", fontVariantNumeric: "tabular-nums" as const, display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" as const });
  // Formação marcada pelo responsável: o comercial não sai sozinho (o responsável termina em Equipa comercial).
  if (!lead && d.state === "training") return (
    <div role="group" aria-label="Estado" style={{ display: "flex", gap: 10, alignItems: "center" }}>
      <span style={{ fontSize: 12.5, color: c.muted }}>O responsável termina a formação.</span>
      <span style={wrap}><span style={seg(true)}>Em formação</span></span>
    </div>
  );
  const chip = (s: WorkState, text: string, warn = false, off = false) => {
    const on = d.state === s;
    return (
      <button key={s} disabled={(disabled && !on) || inClient || off} onClick={() => !on && set(s)} aria-pressed={on} title={text}
        style={{ ...seg(on, warn), cursor: on ? "default" : "pointer", opacity: off ? 0.45 : 1 }}>{text}</button>
    );
  };
  return (
    <div role="group" aria-label="Estado" style={wrap}>
      {chip("working", "A trabalhar")}
      {lead ? <>
        {chip("support", d.state === "support" ? `Apoio · ${mmss(d.seconds.support + live("support"))}` : "Apoio")}
        {chip("training", "Formação")}
      </> : chip("office", d.state === "office" ? `Office · ${mmss(Math.max(0, officeLeft))}` : "Office", false, officeLeft <= 0 && d.state !== "office")}
      {chip("break", breakLeft < 0 ? `Intervalo · +${mmss(-breakLeft)}` : d.state === "break" ? `Intervalo · ${mmss(breakLeft)}` : "Intervalo", breakLeft < 0)}
      {inClient
        ? <span style={seg(true)}><span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 999, background: c.accent }} />Em cliente</span>
        : <button disabled={disabled} onClick={() => setStarting(true)} style={{ ...seg(false), cursor: "pointer" }}>Em cliente</button>}
      {starting && <StartClientDialog onClose={() => setStarting(false)} onStarted={(x) => { setStarting(false); apply(x); }} />}
    </div>
  );
}
