import { useEffect, useState } from "react";
import { api, OPEN_TASKS_EVENT, type OpenTask } from "./api";
import { btn, btnDark, c, ErrorText } from "./ui";
import { Modal } from "./pages/Wallet";

const when = (iso: string) => new Date(iso).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * 14/12/2026 (o Leonardo): «temos contacto agendado para dia 10, mas o cliente ligou no dia 5 a dar recusa — tem de, no
 * mínimo, perguntar se é para fechar o agendamento seguinte». Aparece depois de guardar um resultado com conversa.
 */
export function OpenTasksPrompt() {
  const [data, setData] = useState<{ outcome: string; tasks: OpenTask[] } | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    const h = (e: Event) => { const d = (e as CustomEvent<{ outcome: string; tasks: OpenTask[] }>).detail; setData(d); setPick(new Set(d.tasks.map((t) => t.id))); setErr(""); };
    window.addEventListener(OPEN_TASKS_EVENT, h);
    return () => window.removeEventListener(OPEN_TASKS_EVENT, h);
  }, []);
  if (!data) return null;
  const close = async () => {
    setBusy(true); setErr("");
    try {
      const note = `Fechado depois do resultado «${data.outcome}» de ${new Date().toLocaleDateString("pt-PT")}`;
      for (const id of pick) await api.closeTask(id, "cancelled", note);
      setData(null);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Fechar o agendamento seguinte?" onClose={() => setData(null)} width={560}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontSize: 14, color: c.muted }}>Esta empresa ainda tem {data.tasks.length === 1 ? "um agendamento aberto" : `${data.tasks.length} agendamentos abertos`}. Escolha os que ficam fechados com este resultado («{data.outcome}»).</div>
        {data.tasks.map((t) => (
          <label key={t.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 12px", borderRadius: 12, background: c.fill, fontSize: 14, cursor: "pointer" }}>
            <input type="checkbox" style={{ marginTop: 3 }} checked={pick.has(t.id)} onChange={(e) => { const n = new Set(pick); if (e.target.checked) n.add(t.id); else n.delete(t.id); setPick(n); }} />
            <span><b>{t.type}</b> · {when(t.dueAt)}{t.description ? <span style={{ color: c.muted }}> · {t.description.slice(0, 140)}</span> : null}</span>
          </label>
        ))}
        {err && <ErrorText>{err}</ErrorText>}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button style={btn} disabled={busy} onClick={() => setData(null)}>Manter todos</button>
          <button style={btnDark} disabled={busy || pick.size === 0} onClick={close}>{busy ? "A fechar…" : `Fechar ${pick.size === 1 ? "o escolhido" : `os ${pick.size} escolhidos`}`}</button>
        </div>
      </div>
    </Modal>
  );
}
