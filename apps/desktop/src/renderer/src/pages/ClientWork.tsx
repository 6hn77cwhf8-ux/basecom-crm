import { useEffect, useState } from "react";
import { orderPhones, formatPhone, DEFAULT_PROPOSAL_CHANNELS, FOLLOW_UPS, type FollowUp, DEFAULT_COMMISSION_PLAN, DEFAULT_FIELD_COMMISSION_PLAN, planProposalPoints, RGU_SERVICES, saleTypesError, SALE_KINDS, type SaleKind } from "@basecom/shared";
import { api, WORK_EVENT, type ClientWork, type DaySummary, type SearchHit, type User, type WorkKind } from "../api";
import { btn, btnDark, c, card, CopyButton, dialOnComputer, ErrorText, Field, input, nameCase } from "../ui";
import { DatePicker } from "./DatePicker";
import { Modal } from "./Wallet";
import { MessageDialog } from "./MessageDialog";
import { FieldMeetingDialog } from "./FieldMeeting";
import { Lose } from "./Opportunities";
import { useCallEnd } from "./Phone";
import { emptyL2B, L2BFields, l2bReady, l2bValue, type L2BDraft } from "./L2BFields";
import type { Reason } from "../api";

/**
 * Em cliente (decisões de 16 nov 2026): trabalho de proposta ou venda num cliente concreto, com o código
 * da oportunidade na NOS (7 algarismos). O tempo não tem limite; o Chefe de Equipa recebe um alerta a cada 10 min.
 */
export const KIND_LABEL: Record<WorkKind, string> = { proposal: "Proposta", sale: "Venda" };
export const opValid = (s: string) => /^\d{7}$/.test(s.trim());
const clock = (secs: number) => {
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 2, "0")}:${String(s).padStart(2, "0")}`;
};
const eyebrow = { fontSize: 13, fontWeight: 700, color: c.muted };

/** Campo da OP: só algarismos, 7. */
export function OpField({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const bad = value.length > 0 && !opValid(value);
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>
      Código da oportunidade (OP) · obrigatório
      <input aria-label="OP" inputMode="numeric" maxLength={7} autoFocus={autoFocus} value={value} placeholder="0000000"
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 7))}
        style={{ ...input, height: 48, width: 220, fontSize: 22, fontWeight: 800, letterSpacing: ".12em", fontVariantNumeric: "tabular-nums", borderColor: bad ? "var(--red)" : c.ink }} />
      <span style={{ fontSize: 12, fontWeight: 400, color: bad ? "var(--red)" : c.muted }}>{bad ? "A OP tem 7 algarismos." : "7 algarismos, como no programa da NOS."}</span>
    </label>
  );
}

/** Começar trabalho em cliente sem chamada (ex.: o cliente pediu proposta por email). */
export function StartClientDialog({ onClose, onStarted, initial }: { onClose: () => void; onStarted: (d: DaySummary) => void; initial?: { id: string; name: string; nif: string } }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [co, setCo] = useState<{ id: string; name: string; nif: string } | null>(initial ?? null);
  const [kind, setKind] = useState<WorkKind>("proposal");
  const [op, setOp] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (co || q.trim().length < 3) { setHits([]); return; }
    const t = setTimeout(() => api.search(q.trim()).then((r) => setHits(r.filter((h) => !h.foreign).slice(0, 6))).catch(() => setHits([])), 250);
    return () => clearTimeout(t);
  }, [q, co]);
  const pill = (on: boolean) => ({ ...btn, flex: 1, height: 40, background: on ? c.ink : c.card, color: on ? c.onInk : c.ink, borderColor: on ? c.ink : c.line });
  return (
    <Modal title="Começar trabalho em cliente" onClose={onClose} width={560}>
      <span style={{ fontSize: 13, color: c.muted }}>Sem chamada: por exemplo, o cliente pediu proposta por email.</span>
      {!co ? (
        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>Empresa (NIF, nome ou telefone)
          <input style={input} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Escreva pelo menos 3 caracteres" />
          {hits.map((h) => (
            <button key={h.id} onClick={() => setCo({ id: h.id, name: h.name, nif: h.nif })} style={{ ...btn, height: "auto", padding: "8px 12px", display: "flex", justifyContent: "space-between", gap: 12, textAlign: "left", fontWeight: 600 }}>
              <span>{h.name}</span><span style={{ color: c.muted, fontWeight: 400 }}>NIF {h.nif}</span>
            </button>
          ))}
        </label>
      ) : (
        <div style={{ border: `1px solid ${c.line}`, borderRadius: 10, padding: "10px 12px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, fontSize: 14 }}>
          <span><b style={{ fontWeight: 600 }}>{co.name}</b> <span style={{ color: c.muted }}>· NIF {co.nif}</span></span>
          {!initial && <button style={{ ...btn, height: 30, fontSize: 12 }} onClick={() => { setCo(null); setQ(""); }}>Mudar</button>}
        </div>
      )}
      <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        <legend style={{ fontSize: 13, fontWeight: 600, padding: "0 0 6px" }}>Tipo</legend>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={pill(kind === "proposal")} aria-pressed={kind === "proposal"} onClick={() => setKind("proposal")}>Proposta</button>
          <button style={pill(kind === "sale")} aria-pressed={kind === "sale"} onClick={() => setKind("sale")}>Venda</button>
        </div>
      </fieldset>
      <OpField value={op} onChange={setOp} />
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button style={btn} onClick={onClose}>Cancelar</button>
        <button style={btnDark} disabled={!co || !opValid(op) || busy} onClick={() => {
          setBusy(true); setErr("");
          api.startClient({ companyId: co!.id, kind, opCode: op }).then(onStarted).catch((e) => setErr(e.message)).finally(() => setBusy(false));
        }}>Começar</button>
      </div>
    </Modal>
  );
}

/** Ecrã «Em cliente» (no Ligar): nome, NIF, OP e tempo a contar, sem limite. «Terminar» volta a A trabalhar. */
export function ClientWorkCard({ me, work, onEnded, onChanged, onOpenCompany }: {
  me: User; work: ClientWork; onEnded: (d: DaySummary) => void; onChanged: (d: DaySummary) => void; onOpenCompany: (id: string) => void;
}) {
  const [, tick] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(false);
  const [meeting, setMeeting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [givingUp, setGivingUp] = useState(false);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const secs = Math.max(0, Math.floor((Date.now() - new Date(work.since).getTime()) / 1000));
  const since = new Date(work.since).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
  const big = { margin: 0, fontSize: 22, fontWeight: 800, fontVariantNumeric: "tabular-nums" as const };
  const other: WorkKind = work.kind === "sale" ? "proposal" : "sale";
  // Design v2 (maqueta «Em cliente»): estado em ponto laranja, cronómetro de 96 px, empresa, NIF/OP/Tipo e ações.
  const lab = { fontSize: 14, fontWeight: 700, color: c.muted };
  const ghost = { ...btn, height: 44, background: "transparent", fontSize: 15, display: "inline-flex", alignItems: "center", gap: 8 };
  return (
    <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "flex-start" }}>
      <section style={{ ...card, flex: "999 1 560px", minWidth: 0, padding: "36px 40px", display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 15, fontWeight: 700, color: c.accent }}><span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: c.accent }} />Em cliente · {KIND_LABEL[work.kind]}</span>
        <div role="timer" aria-label="Tempo neste cliente" style={{ fontSize: 96, lineHeight: "100px", fontWeight: 800, letterSpacing: "-4px", fontVariantNumeric: "tabular-nums" }}>{clock(secs)}</div>
        <span style={{ fontSize: 15, color: c.muted }}>sem limite · começou às {since} · {me.name}</span>
        <b style={{ marginTop: 22, fontSize: 24, letterSpacing: "-0.4px", paddingBottom: 18, borderBottom: `1px solid ${c.line}` }}>{nameCase(work.company)}</b>
        <dl style={{ margin: "8px 0 0", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 }}>
          <div><dt style={lab}>NIF</dt><dd style={{ ...big, fontSize: 26, display: "flex", gap: 8, alignItems: "center", margin: "4px 0 0" }}>{work.nif ?? "—"}{work.nif && <CopyButton text={work.nif} />}</dd></div>
          <div><dt style={lab}>OP</dt><dd style={{ ...big, fontSize: 26, display: "flex", gap: 8, alignItems: "center", margin: "4px 0 0" }}>{work.opCode ?? "—"}{work.opCode && <CopyButton text={work.opCode} />}</dd></div>
          <div><dt style={lab}>Tipo</dt><dd style={{ ...big, fontSize: 26, margin: "4px 0 0" }}>{KIND_LABEL[work.kind]}</dd></div>
        </dl>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 18 }}>
          <button style={{ ...btnDark, height: 44, padding: "0 22px", fontSize: 15 }} disabled={busy} onClick={() => setClosing(true)}>Guardar e fechar</button>
          {work.companyId && work.opCode && <button style={ghost} disabled={busy} onClick={() => api.startClient({ companyId: work.companyId!, kind: other, opCode: work.opCode! }).then(onChanged).catch((e) => setErr(e.message))}>Mudar para {KIND_LABEL[other].toLowerCase()}</button>}
          {work.companyId && <CallClient companyId={work.companyId} onError={setErr} />}
          {work.companyId && <button style={ghost} onClick={() => setMsg(true)}>Mensagem</button>}
          {work.companyId && <button style={ghost} onClick={() => setMeeting(true)}>Agendar reunião</button>}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          {work.companyId ? <button style={ghost} onClick={() => onOpenCompany(work.companyId!)}>Ver ficha</button> : <span />}
          {work.companyId && work.opCode && <button style={{ ...ghost, color: c.danger, fontWeight: 700 }} disabled={busy} onClick={() => setGivingUp(true)}>Cliente desistiu</button>}
        </div>
        {closing && <CloseClientDialog work={work} onClose={() => setClosing(false)} onDone={(d) => { setClosing(false); onEnded(d); }} />}
        {givingUp && <GiveUpDialog work={work} onClose={() => setGivingUp(false)} onDone={(d) => { setGivingUp(false); onEnded(d); }} />}
        {meeting && work.companyId && <FieldMeetingDialog companyId={work.companyId} company={nameCase(work.company ?? "")} onClose={() => setMeeting(false)} />}
        {msg && work.companyId && <MessageDialog companyId={work.companyId} me={me} initialTemplate={work.kind === "sale" ? "docs" : "proposal"} onClose={() => setMsg(false)} />}
      </section>
      <aside style={{ ...card, flex: "1 1 300px", padding: "26px 28px", display: "flex", flexDirection: "column", gap: 12, fontSize: 15, lineHeight: "22px" }}>
        <b style={{ fontSize: 17 }}>Enquanto está em cliente</b>
        <ul style={{ margin: 0, paddingLeft: 18, color: c.muted, display: "flex", flexDirection: "column", gap: 10 }}>
          <li>Não entram chamadas.</li>
          <li>No fim, «Guardar e fechar» pede os dados {work.kind === "sale" ? "da venda (valor ao cêntimo)" : "da proposta"} e volta ao Ligar.</li>
          <li>Se o cliente desistir, carregue em «Cliente desistiu».</li>
          <li>Mudar entre Proposta e Venda não recomeça o tempo.</li>
          <li>Conta como trabalho no ponto, nunca como tempo morto.</li>
        </ul>
      </aside>
    </div>
  );
}

const menuItem = { border: 0, background: "transparent", textAlign: "left" as const, padding: "8px 10px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit", fontSize: 14, color: c.ink };

/** Faixa no topo, fora do ecrã Ligar: lembra que está em cliente e permite terminar. */
export function ClientBanner({ hidden, onOpenCompany }: { hidden: boolean; onOpenCompany: (id: string) => void }) {
  const [d, setD] = useState<DaySummary | null>(null);
  const [closing, setClosing] = useState(false);
  const [givingUp, setGivingUp] = useState(false);
  const [more, setMore] = useState(false);
  const [meeting, setMeeting] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const load = () => api.today().then(setD).catch(() => undefined);
    load(); const t = setInterval(load, 15_000); const k = setInterval(() => tick((x) => x + 1), 1000);
    window.addEventListener(WORK_EVENT, load);
    return () => { clearInterval(t); clearInterval(k); window.removeEventListener(WORK_EVENT, load); };
  }, []);
  const w = d?.client;
  if (hidden || !w) return null;
  const secs = Math.max(0, Math.floor((Date.now() - new Date(w.since).getTime()) / 1000));
  return (
    // Guia v2: pílula discreta ao centro da barra de topo, visível em todos os ecrãs.
    <div role="status" style={{ position: "fixed", top: 9, left: "50%", transform: "translateX(-50%)", zIndex: 55, background: c.fill, borderRadius: 999, padding: "3px 4px 3px 14px", display: "flex", gap: 10, alignItems: "center", fontSize: 13.5 }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: c.accent }} />
      <b style={{ fontWeight: 700 }}>Em cliente · {KIND_LABEL[w.kind]}</b>
      <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{clock(secs)}</span>
      <span style={{ color: c.muted }}>OP {w.opCode}</span>
      <button style={{ ...btnDark, height: 28, fontSize: 12.5, padding: "0 12px" }} onClick={() => setClosing(true)}>Guardar e fechar</button>
      <span style={{ position: "relative" }}>
        <button aria-label="Mais ações" title="Mais ações" style={{ ...btn, height: 28, width: 32, padding: 0, background: c.card, fontWeight: 800 }} onClick={() => setMore(!more)}>⋯</button>
        {more && (
          <div role="menu" onMouseLeave={() => setMore(false)} style={{ position: "absolute", right: 0, top: 34, width: 200, background: c.card, borderRadius: 14, boxShadow: c.shadow, padding: 6, display: "flex", flexDirection: "column" }}>
            {w.companyId && <button role="menuitem" style={menuItem} onClick={() => { setMore(false); onOpenCompany(w.companyId!); }}>Ver ficha</button>}
            {w.companyId && <button role="menuitem" style={menuItem} onClick={() => { setMore(false); setMeeting(true); }}>Agendar reunião</button>}
            <div style={{ height: 1, background: c.line, margin: "4px 6px" }} />
            <button role="menuitem" style={{ ...menuItem, color: c.danger }} onClick={() => { setMore(false); setGivingUp(true); }}>Cliente desistiu</button>
          </div>
        )}
      </span>
      {closing && <CloseClientDialog work={w} onClose={() => setClosing(false)} onDone={(x) => { setClosing(false); setD(x); }} />}
      {meeting && w.companyId && <FieldMeetingDialog companyId={w.companyId} company={nameCase(w.company ?? "")} onClose={() => setMeeting(false)} />}
      {givingUp && <GiveUpDialog work={w} onClose={() => setGivingUp(false)} onDone={(x) => { setGivingUp(false); setD(x); }} />}
    </div>
  );
}

/** Tipos de venda (até 2: FID + XSell ou FID + Upsell; NN sozinho) com o valor de cada um (€/mês). */
export type TypesDraft = Partial<Record<SaleKind, string>>;
/** 15 dez: o Gestor Comercial vê os pontos pelo plano do vendedor de rua (marcado pela App ao entrar). */
export const pointsPlan = { field: false };
export const typesToNumbers = (t: TypesDraft) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Number(String(v).replace(",", ".")) || 0])) as Partial<Record<SaleKind, number>>;
export function SaleTypesPicker({ types, setTypes, walletKind = "NC", weighted }: { types: TypesDraft; setTypes: (f: (t: TypesDraft) => TypesDraft) => void; walletKind?: "NC" | "FC"; weighted?: boolean }) {
  const nums = typesToNumbers(types);
  const err = saleTypesError(nums);
  const points = err ? 0 : planProposalPoints(nums, walletKind, pointsPlan.field ? DEFAULT_FIELD_COMMISSION_PLAN : DEFAULT_COMMISSION_PLAN);
  return (
    <div role="group" aria-label="Tipo de venda" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 600 }}>{weighted ? "Tipo de venda e valor ponderado (o que conta para os pontos; FID já proporcional)" : "Tipo de venda e valor"} · até 2 (FID + XSell ou FID + Upsell) · obrigatório</span>
      {SALE_KINDS.map((k) => {
        const on = types[k] !== undefined;
        const chosen = Object.keys(types) as SaleKind[];
        const blocked = !on && (chosen.length >= 2 || (k === "NN" && chosen.length > 0) || chosen.includes("NN") || (k === "XSell" && chosen.includes("Upsell")) || (k === "Upsell" && chosen.includes("XSell")) || (chosen.length === 1 && k !== "FID" && chosen[0] !== "FID"));
        const hint = k === "NN" ? "Cliente novo · sozinho" : k === "FID" ? "Renovação · mensalidade (€/mês)" : "Só o aumento da mensalidade (€/mês)";
        return (
          <div key={k} style={{ display: "grid", gridTemplateColumns: "110px 1fr 120px", gap: 10, alignItems: "center", padding: "5px 10px", borderRadius: 12, border: `1px solid ${on ? c.ink : "transparent"}`, background: on ? c.card : c.fill }}>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 700, color: blocked ? c.muted : c.ink }}>
              <input type="checkbox" checked={on} disabled={blocked} onChange={(e) => setTypes((t) => { const n = { ...t }; if (e.target.checked) n[k] = ""; else delete n[k]; return n; })} /> {k}
            </label>
            <span style={{ fontSize: 12, color: c.muted }}>{hint}</span>
            {on ? <input aria-label={`Valor ${k}`} inputMode="decimal" value={types[k]} onChange={(e) => setTypes((t) => ({ ...t, [k]: e.target.value.replace(/[^0-9,.]/g, "") }))} placeholder={weighted ? "ponderado" : "0,00 €"} style={{ ...input, height: 34, textAlign: "right", fontWeight: 700 }} /> : <span />}
          </div>
        );
      })}
      {points > 0 && <span role="status" style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 8, height: 30, padding: "0 12px", borderRadius: 999, background: c.okSoft, fontSize: 13, fontWeight: 800 }}>+ {points.toLocaleString("pt-PT")} pontos com esta proposta</span>}
    </div>
  );
}

/**
 * Serviços incluídos na venda (14/12/2026): caixas com as categorias do RGU e quantidade opcional (1 por omissão).
 * Não se pede preço por serviço: o valor é o global, por tipo. Quando a venda fica ativa, substituem o RGU da empresa.
 */
export type ServicesDraft = Record<string, string>;
export const servicesToNumbers = (s: ServicesDraft) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.max(1, Number(v) || 1)]));
export const servicesFrom = (s: Record<string, number> | null | undefined): ServicesDraft => Object.fromEntries(Object.entries(s ?? {}).map(([k, v]) => [k, String(v)]));
export function ServicesPicker({ value, onChange }: { value: ServicesDraft; onChange: (v: ServicesDraft) => void }) {
  return (
    <div role="group" aria-label="Serviços incluídos" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 600 }}>Serviços incluídos · obrigatório <span style={{ fontWeight: 400, color: c.muted }}>· passam para o RGU da ficha quando a venda ficar ativa</span></span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
        {RGU_SERVICES.map((x) => {
          const on = value[x.key] !== undefined;
          return (
            <div key={x.key} style={{ display: "flex", alignItems: "center", gap: 6, height: 38, padding: "0 8px 0 10px", borderRadius: 10, border: `1px solid ${on ? c.ink : "transparent"}`, background: on ? c.card : c.fill }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", flex: 1, fontSize: 13.5, fontWeight: on ? 700 : 500, cursor: "pointer", whiteSpace: "nowrap" }}>
                <input type="checkbox" checked={on} onChange={(e) => { const n = { ...value }; if (e.target.checked) n[x.key] = "1"; else delete n[x.key]; onChange(n); }} /> {x.label}
              </label>
              {on && <input aria-label={`Quantidade de ${x.label}`} title="Quantidade" inputMode="numeric" value={value[x.key]} onChange={(e) => onChange({ ...value, [x.key]: e.target.value.replace(/\D/g, "").slice(0, 3) })} style={{ ...input, width: 46, height: 28, padding: "0 6px", textAlign: "center", fontWeight: 700 }} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const toLocal = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

/** «Guardar e fechar» (desenho 16): os dados da proposta pedem-se só no fim. Ao guardar, volta ao Ligar normalmente. */
export function CloseClientDialog({ work, onClose, onDone }: { work: ClientWork; onClose: () => void; onDone: (d: DaySummary) => void }) {
  const isProposal = work.kind !== "sale";
  const [channels, setChannels] = useState<string[]>(DEFAULT_PROPOSAL_CHANNELS);
  const [types, setTypes] = useState<TypesDraft>({});
  // 23 nov: na venda, os valores vêm da proposta (mesma OP) e o comercial confirma ou corrige ao cêntimo.
  const [proposed, setProposed] = useState<number | null>(null);
  const [confirmed, setConfirmed] = useState(isProposal);
  const [l2b, setL2b] = useState<L2BDraft>(emptyL2B(36));
  const [services, setServices] = useState<ServicesDraft>({});
  useEffect(() => {
    if (isProposal || !work.companyId) return;
    api.companyOpportunities(work.companyId).then((list) => {
      const o = list.find((x) => x.nosOp === work.opCode && x.saleTypes) ?? list.find((x) => x.saleTypes && x.stage !== "lost");
      if (!o?.saleTypes) return;
      setTypes(Object.fromEntries(Object.entries(o.saleTypes).map(([k, v]) => [k, Number(v).toFixed(2).replace(".", ",")])) as TypesDraft);
      setProposed(Object.values(o.saleTypes).reduce((a, v) => a + Number(v), 0));
    }).catch(() => undefined);
  }, []);
  const [channel, setChannel] = useState("");
  const [followUp, setFollowUp] = useState<FollowUp | null>(null);
  const [at, setAt] = useState("");
  const [comment, setComment] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.catalogs().then((x) => x.catalogs.opportunities?.channels?.length && setChannels(x.catalogs.opportunities.channels)).catch(() => undefined); }, []);
  const nums = typesToNumbers(types);
  const typesErr = saleTypesError(nums);
  const ready = !typesErr && (!isProposal || (!!channel && !!at && !!followUp)) && confirmed && (isProposal || (l2bReady(l2b, { contract: true }) && Object.keys(services).length > 0));
  const total = Object.values(nums).reduce((a, v) => a + (v ?? 0), 0);
  const mins = Math.max(1, Math.round((Date.now() - new Date(work.since).getTime()) / 60_000));
  const pill = (on: boolean) => ({ ...btn, height: 34, fontSize: 13, background: on ? c.ink : c.card, color: on ? c.onInk : c.ink, borderColor: on ? c.ink : c.line });
  function save() {
    if (!ready || busy) return;
    setBusy(true); setErr("");
    api.endClient({ saleTypes: nums, channel: isProposal ? channel : undefined, followUp: followUp ?? undefined, at: at ? new Date(at).toISOString() : undefined, comment: comment.trim() || undefined, l2b: isProposal ? undefined : l2bValue(l2b), services: isProposal ? undefined : servicesToNumbers(services) })
      .then(onDone).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  }
  return (
    <Modal title={`Guardar ${isProposal ? "a proposta" : "a venda"} · OP ${work.opCode ?? ""}`} onClose={onClose} width={640}>
      <span style={{ fontSize: 13, color: c.muted }}>{work.company} · em cliente há {mins} min</span>
      {!isProposal && <span style={{ fontSize: 13, color: c.muted }}>{proposed != null ? `Proposta: ${proposed.toFixed(2).replace(".", ",")} ponderado. ` : ""}Confirme ou corrija os valores ponderados da venda, ao cêntimo.</span>}
      <SaleTypesPicker types={types} setTypes={(f) => { if (!isProposal) setConfirmed(false); setTypes(f); }} weighted />
      {!isProposal && <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, fontWeight: 600 }}>
        <input type="checkbox" checked={confirmed} disabled={!!typesErr} onChange={(e) => setConfirmed(e.target.checked)} /> Confirmo a venda: {total.toFixed(2).replace(".", ",")} ponderado
      </label>}
      {!isProposal && <ServicesPicker value={services} onChange={setServices} />}
      {!isProposal && <span style={{ fontSize: 12, color: c.muted }}>Ao guardar, a venda fica logo registada em «Vendas e ativações» com estes valores.</span>}
      {!isProposal && <L2BFields value={l2b} onChange={setL2b} need={{ contract: true }} title="Cliente depois da venda (atualiza a ficha)" />}
      {Object.keys(types).length > 0 && typesErr && <span style={{ fontSize: 12, color: c.muted }}>{typesErr}</span>}
      {isProposal && (
        <Field label="Canal de envio · obrigatório">
          <div role="radiogroup" aria-label="Canal de envio" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{channels.map((ch) => <button key={ch} role="radio" aria-checked={channel === ch} style={pill(channel === ch)} onClick={() => setChannel(ch)}>{ch}</button>)}</div>
        </Field>
      )}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Field label={`Próxima ação${isProposal ? " · obrigatório" : ""}`}>
          <div role="radiogroup" aria-label="Próxima ação" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{FOLLOW_UPS.map((f) => <button key={f.id} type="button" role="radio" aria-checked={followUp === f.id} style={pill(followUp === f.id)} onClick={() => setFollowUp(f.id)}>{f.label}</button>)}</div>
        </Field>
        <Field label={`Data${isProposal ? " · obrigatório" : ""}`}><DatePicker withTime workdaysOnly value={at} onChange={setAt} width={240} ariaLabel="Data da próxima ação" min={toLocal(new Date()).slice(0, 10)} /></Field>
      </div>
      <Field label="Comentários"><textarea style={{ ...input, height: 60, padding: 10, resize: "vertical" }} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button style={btn} onClick={onClose}>Cancelar</button>
        <button style={{ ...btnDark, height: 44, padding: "0 20px" }} disabled={!ready || busy} onClick={save}>{busy ? "A guardar…" : "Guardar e voltar a Ligar"}</button>
      </div>
    </Modal>
  );
}

/** «Cliente desistiu» (23 nov): motivo da recusa; a oportunidade fica Perdida e conta como recusa no dia. */
function GiveUpDialog({ work, onClose, onDone }: { work: ClientWork; onClose: () => void; onDone: (d: DaySummary) => void }) {
  const [reasons, setReasons] = useState<Reason[] | null>(null);
  useEffect(() => { api.catalogs().then((x) => setReasons(x.catalogs.reasons.filter((r) => r.active))).catch(() => setReasons([])); }, []);
  if (!reasons) return null;
  let result: DaySummary | null = null;
  return <Lose o={{ company: work.company ?? "" }} reasons={reasons} title={`Cliente desistiu · ${work.company ?? ""} · OP ${work.opCode ?? ""}`} button="Cliente desistiu"
    afterProposal={!work.nn} nn={!!work.nn}
    submit={(reasonId, comment, extra, l2b) => api.giveUpClient({ reasonId, comment, ...extra, l2b }).then((d) => { result = d; })}
    onClose={onClose} onDone={() => { if (result) onDone(result); }} />;
}

/**
 * «Ligar ao cliente» durante a proposta (24 nov): liga pelo telemóvel sem pedir resultado. No fim, nota opcional;
 * fica no histórico e não conta como chamada de campanha. O tempo Em cliente continua.
 */
function CallClient({ companyId, onError }: { companyId: string; onError: (m: string) => void }) {
  const [call, setCall] = useState<{ id: string; phone: string } | null>(null);
  const [ended, setEnded] = useState(false);
  const [note, setNote] = useState("");
  useCallEnd(call?.id ?? null, !!call && !ended, () => setEnded(true));
  async function start() {
    try {
      const co = await api.company(companyId);
      const valid = co.contacts.filter((x) => x.kind === "phone" && x.status === "valid").sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
        // 02 dez: telemóveis primeiro (regra configurável).
        const mf = await api.catalogs().then((x) => x.catalogs.attempts.mobileFirst !== false).catch(() => true);
        const ph = orderPhones(valid.map((x) => ({ ...x, phoneType: x.phoneType })), mf)[0];
      if (!ph) { onError("Esta empresa não tem telefone válido."); return; }
      const r = await api.startCall({ companyId, contactId: ph.id, source: "cliente" });
      if (!r.viaPhone) dialOnComputer(ph.value);
      setCall({ id: r.id, phone: ph.value }); setEnded(false); setNote("");
    } catch (e) { onError((e as Error).message); }
  }
  const finish = (withNote: boolean) => { if (!call) return; api.callNoResult(call.id, withNote ? note : undefined).then(() => setCall(null)).catch((e) => onError(e.message)); };
  if (!call) return <button style={{ ...btn, height: 44, background: "transparent", fontSize: 15 }} onClick={start}>Ligar ao cliente</button>;
  if (!ended) return <button style={{ ...btnDark, height: 44, background: c.danger, color: "#FFFFFF" }} onClick={() => api.endCall(call.id).then(() => setEnded(true)).catch((e) => onError(e.message))}>Desligar · {formatPhone(call.phone)}</button>;
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <input style={{ ...input, height: 52, width: 260 }} autoFocus placeholder="Nota (opcional): ex. já lhe enviei" value={note} onChange={(e) => setNote(e.target.value)} />
      <button style={{ ...btnDark, height: 44 }} onClick={() => finish(true)}>Guardar nota</button>
      <button style={{ ...btn, height: 44 }} onClick={() => finish(false)}>Fechar</button>
    </div>
  );
}
