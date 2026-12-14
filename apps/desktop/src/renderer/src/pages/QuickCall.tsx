import { useEffect, useRef, useState } from "react";
import { formatPhone } from "@basecom/shared";
import { api, type Catalogs, type ResultInput } from "../api";
import { btn, btnDark, c, ErrorText, dialOnComputer, nameCase } from "../ui";
import { CallFeedback } from "./CallFeedback";
import { GROUPS, ResultPanel, type Group } from "./ResultPanel";
import { useCallEnd } from "./Phone";
import { MuteButton } from "./FloatingCall";
import { FieldMeetingDialog } from "./FieldMeeting";

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

/**
 * Ligar a partir da ficha (ou de um número da ficha): marca no telemóvel BASECOM emparelhado, como no ecrã Ligar.
 * O resultado pode abrir durante a chamada sem desligar; só grava quando a chamada acabar.
 */
export function QuickCall({ company, contact, needsKind, onClose, onSaved, received }: {
  company: { id: string; name: string; nif: string; walletKind?: "NC" | "FC" }; contact: { id?: string; value: string }; needsKind: boolean;
  onClose: () => void; onSaved: () => void;
  /** Chamada recebida já atendida no telemóvel (desenho 17): não marca, só regista. */
  received?: boolean;
}) {
  const [muted, setMuted] = useState(false);
  // «Fechar sem registar» (18 nov): só enquanto a chamada não foi atendida.
  const [answered, setAnswered] = useState<boolean | null>(null);
  const [cat, setCat] = useState<Catalogs | null>(null);
  const [call, setCall] = useState<{ id: string; startedAt: number; viaPhone: boolean } | null>(null);
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  // «Outro resultado»: o resultado de campanha completo (no fim, o normal é o feedback de contacto).
  const [full, setFull] = useState(false);
  const [group, setGroup] = useState<Group>("noanswer");
  const [queued, setQueued] = useState(false);
  const pending = useRef<ResultInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [meeting, setMeeting] = useState(false);
  const [error, setError] = useState("");
  const [, tick] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; started.current = true;
    api.catalogs().then(setCat).catch((e) => setError(e.message));
    api.startCall(received ? { companyId: company.id, source: "recebida", phone: contact.value } : { companyId: company.id, contactId: contact.id, source: "ficha" })
      .then((r) => { if (!r.viaPhone && !received) dialOnComputer(contact.value); setCall({ id: r.id, startedAt: Date.now(), viaPhone: r.viaPhone }); })
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  async function save(r: ResultInput) {
    if (!call) return;
    if (endedAt === null) { pending.current = r; setQueued(true); hangUp(); return; }
    setBusy(true); setError("");
    try { await api.saveResult(call.id, r); onSaved(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (endedAt !== null && pending.current) { const r = pending.current; pending.current = null; setQueued(false); saveRef.current(r); }
  }, [endedAt]);

  useCallEnd(call?.id ?? null, !!call && endedAt === null, (end, answered) => {
    setEndedAt(end); setAnswered(answered);
    if (!resultOpen) { setGroup(answered === false ? "noanswer" : "refuse"); setResultOpen(true); }
  });
  async function hangUp() {
    if (!call) return;
    await api.endCall(call.id).catch(() => undefined);
    setEndedAt(Date.now()); setResultOpen(true);
  }
  function openResult(g: Group) {
    setGroup(g); setResultOpen(true);
    // Sem telemóvel, o resultado marca o fim da chamada (como antes).
    if (call && !call.viaPhone && endedAt === null) hangUp();
  }

  const live = endedAt === null;
  const secs = call ? Math.floor((Date.now() - call.startedAt) / 1000) : 0;
  // 02 dez: barra em baixo, sem fundo escuro — a ficha continua a dar para consultar durante e depois da chamada.
  // No fim abre o feedback de contacto (nota, Ganha/Perdida); o resultado de campanha fica em «Outro resultado».
  // 14/12/2026: centrada sem «transform» — com transform, as janelas abertas daqui (Ganha: valores e serviços) ficavam
  // presas dentro da barra, minúsculas e desformatadas.
  const dock = { position: "fixed" as const, left: 0, right: 0, marginLeft: "auto", marginRight: "auto", bottom: 20, zIndex: 70, width: 880, maxWidth: "94vw", maxHeight: "80vh", overflow: "auto", background: c.card, borderRadius: 22, boxShadow: c.shadow, boxSizing: "border-box" as const };
  if (resultOpen && cat && call && endedAt !== null && !full) return (
    <div role="dialog" aria-modal="false" aria-label={`Feedback · ${company.name}`} style={{ ...dock, padding: 10 }}>
      <CallFeedback callId={call.id} companyId={company.id} company={nameCase(company.name)} cat={cat} onDone={onSaved} onFullResult={() => setFull(true)} />
    </div>
  );
  return (
    <div role="dialog" aria-modal="false" aria-label={`Chamada para ${company.name}`} style={{ ...dock, padding: resultOpen ? 20 : "16px 20px" }}>
        {(!resultOpen || !cat) && (
          <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: c.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{received ? "Chamada recebida" : "Chamada"} · {nameCase(company.name)}</span>
                <span style={{ fontSize: 26, fontWeight: 800, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.4px" }}>{formatPhone(contact.value)}</span>
                <span style={{ fontSize: 12.5, color: c.muted }}>
                  {!call ? "A preparar…" : received ? "Atendida no telemóvel. A ficha continua disponível; no fim abre o feedback." : call.viaPhone ? "O telemóvel está a marcar. Pode consultar a ficha; no fim abre o feedback." : "Telemóvel BASECOM sem ligação: marque o número no telemóvel."}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flex: "0 0 auto" }}>
                {!call && error && <button style={btn} onClick={onClose}>Fechar</button>}
                {call && !received && answered !== true && <button style={{ ...btn, background: "transparent" }} title="Marcada por engano ou não atendeu: fecha sem registar resultado (não conta no dia)" onClick={() => api.discardCall(call.id).then(onClose).catch((e) => setError((e as Error).message))}>Fechar sem registar</button>}
                {call && <button style={btn} title="Reunião ou pedido para ligar, na Agenda do Gestor Comercial" onClick={() => setMeeting(true)}>Agendar reunião</button>}
                {call && call.viaPhone && live && <MuteButton muted={muted} onClick={() => api.phoneMute(!muted).then((r) => setMuted(r.on)).catch((e) => setError((e as Error).message))} />}
                {call && <button style={{ ...btnDark, height: 46, padding: "0 22px", background: "var(--red)", color: "#FFFFFF" }} onClick={hangUp}>Desligar · {mmss(secs)}</button>}
              </div>
            </div>
            {call && (
              <div role="group" aria-label="Resultado de campanha" style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 2, padding: 3, borderRadius: 12, background: c.fill }}>
                {GROUPS.map((g) => <button key={g.id} style={{ height: 34, border: 0, borderRadius: 9, background: "transparent", color: c.muted, cursor: "pointer", fontFamily: "inherit", fontSize: 13.5, fontWeight: 600 }} onClick={() => { setFull(true); openResult(g.id); }}>{g.label}</button>)}
              </div>
            )}
            <ErrorText>{error}</ErrorText>
            {meeting && call && <FieldMeetingDialog companyId={company.id} company={nameCase(company.name)} phone={formatPhone(contact.value)} callId={call.id} onClose={() => setMeeting(false)} />}
          </section>
        )}
        {resultOpen && cat && call && (
          <ResultPanel walletKind={company.walletKind} cat={cat} group={group} onGroup={setGroup} busy={busy} error={error} endedAt={endedAt ?? Date.now()} needsKind={needsKind}
            live={live ? { secs, queued, onHangUp: () => { hangUp(); } } : undefined}
            company={{ id: company.id, name: company.name, nif: company.nif, phone: formatPhone(contact.value) }}
            backLabel={live ? "Voltar à chamada" : "Voltar ao feedback"} onBack={() => { if (live) { setResultOpen(false); setFull(false); } else setFull(false); }} onSave={save} />
        )}
    </div>
  );
}
