import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, type FieldMeeting, type FieldSalesList } from "../api";
import { btn, btnDark, c, ErrorText, Field, input } from "../ui";
import { DatePicker } from "./DatePicker";
import { MeetingForm } from "./Meetings";

/**
 * «Agendar reunião (Gestor Comercial)» (07/12/2026): reunião ou pedido para ligar, na Agenda do Gestor Comercial.
 * Dá em qualquer chamada e em qualquer fase: no Ligar, na ficha, durante a chamada, na oportunidade e no Em cliente.
 * Só cria a tarefa (e a nota na ficha); a oportunidade e a carteira ficam como estão.
 */
export type MeetingDraft = { mode: "meeting" | "call"; at: string; address: string; decisor: string; phone: string; kind: "NC" | "NN" | "FC" | null; note: string; userId: string };
export const emptyMeeting = (p: { phone?: string; decisor?: string } = {}): MeetingDraft => ({ mode: "meeting", at: "", address: "", decisor: p.decisor ?? "", phone: p.phone ?? "", kind: null, note: "", userId: "" });
export const meetingReady = (m: MeetingDraft) => !!m.at && new Date(m.at) > new Date() && !!m.address.trim() && !!m.decisor.trim() && !!m.phone.trim() && !!m.kind;
export const meetingValue = (m: MeetingDraft): FieldMeeting => ({ mode: m.mode, at: new Date(m.at).toISOString(), address: m.address.trim(), decisor: m.decisor.trim(), phone: m.phone.trim(), kind: m.kind!, note: m.note.trim() || undefined, userId: m.userId || undefined });

const pad2 = (n: number) => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

/** Campos da reunião; a morada vem da ficha e o decisor dos contactos (podem ser alterados). */
export function MeetingFields({ value: m, onChange, companyId }: { value: MeetingDraft; onChange: (m: MeetingDraft) => void; companyId?: string }) {
  useEffect(() => {
    if (!companyId || (m.address && m.decisor)) return;
    api.company(companyId).then((d) => {
      const a = [d.company.address, [d.company.postalCode, d.company.locality].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      const p = d.contacts.find((x) => x.kind === "person" && x.isPrimary) ?? d.contacts.find((x) => x.kind === "person");
      const dec = p ? `${p.salutation ? p.salutation + " " : ""}${p.personName ?? p.value}` : "";
      onChange({ ...m, address: m.address || a, decisor: m.decisor || dec });
    }).catch(() => undefined);
  }, [companyId]);
  // Por zona (07/12/2026): com mais de um Gestor Comercial, vem escolhido o da zona da empresa; pode mudar-se.
  const [field, setField] = useState<FieldSalesList | null>(null);
  useEffect(() => { if (companyId) api.fieldSales(companyId).then(setField).catch(() => undefined); }, [companyId]);
  useEffect(() => { if (field?.suggestedId && !m.userId) onChange({ ...m, userId: field.suggestedId }); }, [field]);
  const pill = (on: boolean) => ({ ...btn, height: 36, fontSize: 14, fontWeight: on ? 700 : 500, background: on ? c.button : c.card, color: on ? c.onInk : c.ink });
  const field_ = { ...input, background: c.card };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, background: c.fill, borderRadius: 18 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
        <Field label="Tipo">
          <div role="radiogroup" aria-label="Tipo" style={{ display: "flex", gap: 6 }}>{([["meeting", "Reunião"], ["call", "Pedido para ligar"]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={m.mode === k} style={pill(m.mode === k)} onClick={() => onChange({ ...m, mode: k })}>{l}</button>)}</div>
        </Field>
        <Field label={m.mode === "meeting" ? "Data e hora da reunião" : "Data e hora para ligar"}>
          <DatePicker withTime value={m.at} onChange={(v) => onChange({ ...m, at: v })} width={250} ariaLabel="Data e hora da reunião" min={today()} />
        </Field>
        <Field label="Tipologia">
          <div role="radiogroup" aria-label="Tipologia" style={{ display: "flex", gap: 6 }}>{(["NC", "NN", "FC"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={m.kind === k} style={pill(m.kind === k)} onClick={() => onChange({ ...m, kind: k })}>{k}</button>)}</div>
        </Field>
      </div>
      {field && field.users.length > 1 && (
        <Field label="Gestor Comercial">
          <select aria-label="Gestor Comercial" style={field_} value={m.userId} onChange={(e) => onChange({ ...m, userId: e.target.value })}>
            <option value="">Escolher…</option>
            {field.users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.zones.length ? ` · ${u.zones.join(", ")}` : ""}{u.id === field.suggestedId ? " (zona da empresa)" : ""}</option>)}
          </select>
        </Field>
      )}
      <Field label="Morada da reunião"><input style={field_} value={m.address} onChange={(e) => onChange({ ...m, address: e.target.value })} placeholder="Rua, n.º, código postal, localidade" /></Field>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px" }}><Field label="Decisor (pessoa a contactar)"><input style={field_} value={m.decisor} onChange={(e) => onChange({ ...m, decisor: e.target.value })} /></Field></div>
        <div style={{ flex: "1 1 180px" }}><Field label="Contacto direto"><input style={field_} value={m.phone} onChange={(e) => onChange({ ...m, phone: e.target.value })} inputMode="tel" /></Field></div>
      </div>
      <Field label="Nota para o comercial (opcional)"><textarea style={{ ...field_, height: 56, padding: 10, resize: "vertical" }} value={m.note} onChange={(e) => onChange({ ...m, note: e.target.value })} /></Field>
      <span style={{ fontSize: 13, color: c.muted }}>Vai para a Agenda do Gestor Comercial. A oportunidade e a carteira ficam como estão.</span>
    </div>
  );
}

/**
 * Janela «Agendar reunião», por cima de tudo (ficha, chamada, oportunidade, Em cliente).
 * 10/12/2026: é o mesmo formulário do painel de Marcações (NIF, estado, morada separada, duplo clique nos números).
 */
export function FieldMeetingDialog({ companyId, company, phone, decisor, callId, onClose, onDone }: {
  companyId: string; company: string; phone?: string; decisor?: string; callId?: string; onClose: () => void; onDone?: (summary: string) => void;
}) {
  const [done, setDone] = useState("");
  if (done) return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Reunião agendada" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 95, display: "grid", placeItems: "center", background: "rgba(0,0,0,0.28)" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: c.card, borderRadius: 22, width: 460, maxWidth: "94vw", padding: "22px 24px", display: "flex", flexDirection: "column", gap: 14, boxShadow: c.shadow }}>
        <div role="status" style={{ background: c.brandSoft, borderRadius: 14, padding: "12px 14px", fontSize: 15, fontWeight: 600 }}>✓ {done}.</div>
        <button style={{ ...btnDark, alignSelf: "flex-end" }} onClick={onClose}>Fechar</button>
      </div>
    </div>, document.body);
  return <MeetingForm companyId={companyId} phone={phone} decisor={decisor} callId={callId} title={`Agendar reunião · ${company}`} onClose={onClose} onSaved={(s) => { setDone(s); onDone?.(s); }} />;
}
