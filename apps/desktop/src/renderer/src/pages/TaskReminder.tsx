import { useEffect, useRef, useState } from "react";
import { api, type AgendaTask } from "../api";
import { btn, btnDark, c } from "../ui";

/**
 * Avisos das tarefas da Agenda (24 nov): à hora marcada aparece um banner laranja no topo (em qualquer ecrã, mesmo em
 * chamada, sem a cortar), com «Abrir» e «Daqui a 10 min», e um som curto (que não toca durante uma chamada). Enquanto
 * houver tarefas em atraso, uma caixa vermelha fica por cima de «Terminar sessão».
 */
export function useDueTasks(userId: string) {
  const [due, setDue] = useState<AgendaTask[]>([]);
  useEffect(() => {
    let stop = false;
    const load = () => api.agenda().then((l) => { if (!stop) setDue(l.filter((t) => t.assignedTo === userId && t.status === "open" && new Date(t.dueAt).getTime() <= Date.now())); }).catch(() => undefined);
    load();
    const t = setInterval(load, 30_000);
    return () => { stop = true; clearInterval(t); };
  }, [userId]);
  return due;
}

/** Som curto e discreto (Web Audio), só fora de chamada. */
function ding() {
  if (document.body.dataset.inCall === "1") return;
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = "sine"; o.frequency.value = 880; g.gain.value = 0.08;
    o.connect(g); g.connect(ctx.destination); o.start();
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.stop(ctx.currentTime + 0.4);
  } catch { /* sem som */ }
}

export function TaskBanner({ due, onOpenCompany }: { due: AgendaTask[]; onOpenCompany: (id: string) => void }) {
  const [snoozed, setSnoozed] = useState<Record<string, number>>({});
  const [, tick] = useState(0);
  const seen = useRef(new Set<string>());
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 15_000); return () => clearInterval(t); }, []);
  const show = [...due].sort((a, b) => b.dueAt.localeCompare(a.dueAt)).find((t) => (snoozed[t.id] ?? 0) < Date.now());
  useEffect(() => { if (show && !seen.current.has(show.id)) { seen.current.add(show.id); ding(); } }, [show?.id]);
  if (!show) return null;
  const at = new Date(show.dueAt).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
  // Design v2 (guia, secção 6): aviso no canto inferior direito, 440 px, com ícone, texto e botão principal.
  return (
    <div role="alert" style={{ position: "fixed", right: 24, bottom: 24, zIndex: 130, width: 440, maxWidth: "92vw", boxSizing: "border-box", background: c.card, color: c.ink, borderRadius: 18, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, boxShadow: c.shadow }}>
      <span aria-hidden="true" style={{ width: 38, height: 38, flex: "0 0 38px", borderRadius: 999, background: c.brandSoft, color: c.accent, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" style={{ fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" }}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <b style={{ fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Às {at} · {show.type}</b>
        <span style={{ fontSize: 13, color: c.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{show.company}{show.description ? ` · ${show.description}` : ""}</span>
      </span>
      <button style={{ ...btn, height: 34, fontSize: 13, background: "transparent" }} onClick={() => setSnoozed((s) => ({ ...s, [show.id]: Date.now() + 10 * 60_000 }))}>Adiar 10 min</button>
      <button style={{ ...btnDark, height: 34, fontSize: 13 }} onClick={() => { setSnoozed((s) => ({ ...s, [show.id]: Date.now() + 10 * 60_000 })); onOpenCompany(show.companyId); }}>Abrir</button>
    </div>
  );
}

/** Caixa vermelha por cima de «Terminar sessão»: tarefas em atraso, até serem feitas. */
export function LateTasksBox({ due, open, onAgenda }: { due: AgendaTask[]; open: boolean; onAgenda: () => void }) {
  if (!due.length) return null;
  const oldest = [...due].sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0]!;
  // Design v2: tarefas em atraso como linha discreta (ponto e texto vermelhos), até serem feitas.
  return (
    <button type="button" onClick={onAgenda} title="Abrir a Agenda" style={{ marginBottom: 4, border: 0, borderRadius: 8, background: "transparent", color: c.danger, padding: "6px 10px", cursor: "pointer", fontFamily: "inherit", textAlign: "left", display: "flex", alignItems: "flex-start", gap: 10 }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, marginTop: 5, flex: "0 0 8px", borderRadius: 999, background: c.danger }} />
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <b style={{ fontSize: 13.5 }}>{due.length} tarefa{due.length === 1 ? "" : "s"} em atraso</b>
        {open && <span style={{ fontSize: 12, color: c.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{oldest.type} · {oldest.company}</span>}
      </span>
    </button>
  );
}
