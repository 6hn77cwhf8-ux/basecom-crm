import { useEffect, useState } from "react";
import { api, type AgendaTask, type Catalogs, type Opportunity } from "../api";
import { btn, btnDark, btnLink, c, card, Field, input } from "../ui";
import { DatePicker } from "./DatePicker";
import { Lose, Win } from "./Opportunities";
import { RegisterSale } from "./Sales";
import { FieldMeetingDialog } from "./FieldMeeting";

/**
 * Feedback de contacto (02 dez): no fim de uma chamada da Agenda ou da ficha, em vez do resultado de campanha.
 * Nota (opcional), data do próximo contacto (Agenda: reagenda a tarefa) e, havendo oportunidade em curso, «Ganha» e
 * «Perdida». Os resultados de campanha (Recusa, Callback…) continuam em «Outro resultado».
 */
export function CallFeedback({ callId, companyId, company, task, cat, onDone, onFullResult }: {
  callId: string; companyId: string; company: string; task?: AgendaTask; cat: Catalogs | null;
  onDone: () => void; onFullResult: () => void;
}) {
  const [note, setNote] = useState("");
  const [at, setAt] = useState("");
  const [opp, setOpp] = useState<Opportunity | null>(null);
  const [dialog, setDialog] = useState<"win" | "lose" | null>(null);
  const [register, setRegister] = useState<{ id: string; company: string; nosOp: string | null; soldTypes: Record<string, number> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [meeting, setMeeting] = useState(false);
  const [err, setErr] = useState("");
  // Oportunidade em curso desta empresa (a da tarefa, se houver).
  useEffect(() => {
    api.opportunities({}).then((l) => setOpp(l.find((o) => o.id === task?.opportunityId) ?? l.find((o) => o.companyId === companyId) ?? null)).catch(() => undefined);
  }, [companyId]);

  /** Guarda a chamada (com a nota) e a tarefa: reagendada para a data escolhida ou concluída. */
  async function save(then?: "win" | "lose") {
    setBusy(true); setErr("");
    try {
      const text = note.trim();
      await api.callNoResult(callId, text || undefined, opp?.id);
      if (task) {
        if (at) await api.rescheduleTask(task.id, new Date(at).toISOString(), text.length >= 5 ? text : `Novo contacto marcado na chamada${text ? `: ${text}` : ""}`);
        else await api.closeTask(task.id, "done", text || "Chamada feita");
      }
      if (then) setDialog(then); else onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <section aria-label="Feedback de contacto" style={{ ...card, padding: "20px 22px", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <b style={{ fontSize: 18 }}>Chamada terminada · feedback de contacto</b>
        <span style={{ fontSize: 14, color: c.muted }}>{company}{task ? ` · tarefa «${task.type}»` : ""}{opp ? ` · oportunidade: ${opp.stageLabel}${opp.nosOp ? ` · OP ${opp.nosOp}` : ""}` : ""}</span>
      </div>
      <textarea autoFocus aria-label="Nota de feedback" placeholder="Ex.: falei com o decisor; vai analisar a proposta e dá resposta na sexta" value={note} onChange={(e) => setNote(e.target.value)}
        style={{ ...input, background: c.card, height: 88, padding: 12, resize: "vertical", lineHeight: "20px" }} />
      {task && (
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
          <Field label="Próximo contacto · opcional">
            <DatePicker withTime workdaysOnly value={at} onChange={setAt} width={260} ariaLabel="Próximo contacto" min={new Date().toISOString().slice(0, 10)} />
          </Field>
          <span style={{ fontSize: 13, color: c.muted, paddingBottom: 10 }}>{at ? "A tarefa passa para esta data, com a nota." : "Sem data, a tarefa fica concluída."}</span>
        </div>
      )}
      {err && <span role="alert" style={{ fontSize: 13, color: c.danger }}>{err}</span>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button style={{ ...btnDark, height: 42, padding: "0 20px" }} disabled={busy} onClick={() => save()}>{busy ? "A guardar…" : task && at ? "Guardar e reagendar" : "Guardar"}</button>
        {opp && <button style={{ ...btn, height: 42, background: c.card, color: c.ok, fontWeight: 700 }} disabled={busy} onClick={() => save("win")}>Ganha</button>}
        {opp && <button style={{ ...btn, height: 42, background: c.card, color: c.danger, fontWeight: 700 }} disabled={busy} onClick={() => save("lose")}>Perdida</button>}
        <button style={{ ...btn, height: 42, background: c.card }} disabled={busy} onClick={() => setMeeting(true)}>Agendar reunião</button>
        <span style={{ flex: 1 }} />
        {meeting && <FieldMeetingDialog companyId={companyId} company={company} callId={callId} onClose={() => setMeeting(false)} />}
        <button style={{ ...btnLink, fontSize: 14, color: c.muted }} disabled={busy} onClick={onFullResult}>Outro resultado (Recusa, Callback…)</button>
      </div>
      {!opp && <span style={{ fontSize: 12.5, color: c.faint }}>Sem oportunidade em curso nesta empresa: «Ganha» e «Perdida» aparecem quando houver.</span>}
      {dialog === "win" && opp && !register && <Win o={opp} onClose={onDone} onDone={(sold) => (sold ? setRegister({ id: opp.id, company: opp.company, ...sold }) : onDone())} />}
      {register && <RegisterSale opp={register} onClose={onDone} onDone={onDone} />}
      {dialog === "lose" && opp && cat && <Lose o={opp} reasons={cat.catalogs.reasons.filter((r) => r.active)} onClose={onDone} onDone={onDone} />}
    </section>
  );
}
