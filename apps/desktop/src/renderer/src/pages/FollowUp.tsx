import { useEffect, useState } from "react";
import { api } from "../api";
import { btn, btnDark, c, ErrorText, Field, input } from "../ui";
import { Modal } from "./Wallet";
import { DatePicker } from "./DatePicker";

const pad = (n: number) => String(n).padStart(2, "0");
const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * Follow-up (15/12/2026, o Leonardo: «coloca um botão de follow-up para ir para a agenda»): cria uma tarefa na Agenda de quem
 * o faz — tipo (lista das Configurações), data e hora e nota. Vindo da oportunidade, fica ligada a ela.
 */
export function FollowUpDialog({ companyId, company, opportunityId, onClose, onDone }: { companyId: string; company: string; opportunityId?: string; onClose: () => void; onDone: () => void }) {
  const [types, setTypes] = useState<string[]>([]);
  const [type, setType] = useState("");
  const [at, setAt] = useState(() => { const d = new Date(Date.now() + 86400_000); d.setHours(10, 0, 0, 0); return local(d); });
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.catalogs().then((k) => { setTypes(k.catalogs.taskTypes); setType((t) => t || (k.catalogs.taskTypes.includes("Ligar") ? "Ligar" : k.catalogs.taskTypes[0] ?? "")); }).catch((e) => setErr(e.message)); }, []);
  const ready = !!type && !!at && new Date(at) > new Date() && note.trim().length >= 3;
  return (
    <Modal title={`Follow-up · ${company}`} onClose={onClose} width={520}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="Tipo de tarefa"><select style={input} value={type} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Data e hora"><DatePicker withTime value={at} onChange={setAt} width={250} ariaLabel="Data e hora do follow-up" /></Field>
        <Field label="Nota (obrigatória)"><textarea style={{ ...input, height: 72, padding: 10, resize: "vertical", fontFamily: "inherit" }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: confirmar se recebeu a proposta" /></Field>
        <span style={{ fontSize: 12.5, color: c.muted }}>Fica na sua Agenda{opportunityId ? " e aparece como «Próxima tarefa» da oportunidade" : ""}.</span>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={!ready || busy} onClick={() => { setBusy(true); setErr(""); api.createTask({ companyId, type, dueAt: new Date(at).toISOString(), description: note.trim(), opportunityId }).then(onDone).catch((e) => setErr(e.message)).finally(() => setBusy(false)); }}>Pôr na Agenda</button>
        </div>
      </div>
    </Modal>
  );
}
