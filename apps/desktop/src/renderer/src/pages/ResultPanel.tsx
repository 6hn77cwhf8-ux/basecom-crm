import { callbackLimit, FOLLOW_UPS, type FollowUp, operatorRefusalNote, quickCallbackAt, renderMessage, saleTypesError, type QuickCallback } from "@basecom/shared";
import { useEffect, useMemo, useState } from "react";
import { api, type Catalogs, type Outcome, type Reason, type ResultInput } from "../api";
import { btn, btnDark, btnLink, c, card, ErrorText, Field, input, nameCase, segItem, segWrap } from "../ui";
import { OpField, opValid, SaleTypesPicker, typesToNumbers, type TypesDraft } from "./ClientWork";
import { DatePicker } from "./DatePicker";
import { emptyL2B, L2BFields, l2bReady, l2bValue, type L2BDraft } from "./L2BFields";

export const GROUPS = [
  { id: "refuse", label: "Recusa", key: "1" }, { id: "callback", label: "Callback", key: "2" }, { id: "noanswer", label: "Não atende", key: "3" },
  { id: "proposal", label: "Proposta", key: "4" }, { id: "sale", label: "Venda", key: "5" }, { id: "other", label: "Outro", key: "6" },
] as const;
export type Group = (typeof GROUPS)[number]["id"];
const OPERATORS = ["NOS", "MEO", "Vodafone", "DIGI", "NOWO", "Outra", "NS/NR"];

/** Data local «AAAA-MM-DDTHH:MM» → instante ISO. */
const toIso = (local: string) => (local ? new Date(local).toISOString() : undefined);
const pad2 = (n: number) => String(n).padStart(2, "0");
/** Data no formato do calendário (hora do computador). */
const toLocal = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const QUICK: [QuickCallback, string][] = [["1h", "1 hora"], ["1d", "1 dia"], ["1w", "1 semana"], ["1m", "1 mês"]];

/**
 * Ecrã do resultado (maquetas «Resultado»): botões do grupo, opções, motivo, comentários e feedback de outra operadora.
 * Mostra o tempo que falta para registar (15 s por omissão); ultrapassar não bloqueia, mas fica registado.
 */
export function ResultPanel({ cat, group, company, endedAt, busy, error, hidden, needsKind, walletKind, live, backLabel, onGroup, onBack, onSave, onOpenCompany, triedSms, onSms }: {
  /** Botão «Abrir ficha» ao lado do nome (18 nov). */
  onOpenCompany?: () => void;
  /** SMS «Tentámos ligar» no 1.º não atende (18 nov): telemóvel do cliente e campos do modelo. */
  triedSms?: { to: string; mode?: "new" | "current"; vars: { decisor?: string; empresa?: string; comercial?: string; telemovel?: string } };
  onSms?: (text: string, templateId?: string) => void;
  /** NC/FC da empresa (FC conta 50 % na previsão de pontos). */
  walletKind?: "NC" | "FC";
  backLabel?: string;
  /** Resultado aberto com a chamada ainda a decorrer no telemóvel: só grava quando a chamada acabar. */
  live?: { secs: number; queued: boolean; onHangUp: () => void };
  hidden?: boolean; needsKind?: boolean; cat: Catalogs; group: Group; company: { id?: string; name: string; nif: string; phone?: string; decisor?: string };
  endedAt: number; busy: boolean; error: string; onGroup: (g: Group) => void; onBack: () => void; onSave: (r: ResultInput) => void;
}) {
  const options = useMemo(() => cat.catalogs.outcomes.filter((o) => o.active && o.group === group), [cat, group]);
  const [outcome, setOutcome] = useState<Outcome | null>(options.length === 1 ? options[0]! : null);
  const [reason, setReason] = useState<Reason | null>(null);
  const [comment, setComment] = useState("");
  const [date, setDate] = useState("");
  const [at, setAt] = useState("");
  const [services, setServices] = useState("");
  const [decisorName, setDecisorName] = useState("");
  const [comp, setComp] = useState<{ operator?: string; text?: string }>({});
  const [kind, setKind] = useState<"NC" | "FC" | "NN" | null>(null);
  const [followUp, setFollowUp] = useState<FollowUp | null>(null);
  const [smsText, setSmsText] = useState("");
  const [smsTemplate, setSmsTemplate] = useState("tried_call");
  const [op, setOp] = useState("");
  // Tipos de venda e valor de cada um (€/mês): até 2 (FID + XSell ou FID + Upsell; NN sozinho).
  const [types, setTypes] = useState<TypesDraft>({});
  // 25 nov: informação do cliente (L2B) na recusa depois de proposta e em «Fidelizado recentemente».
  const [l2b, setL2b] = useState<L2BDraft>(emptyL2B());
  const [oppStage, setOppStage] = useState<string | null>(null);
  // 30 nov: NN (cliente novo) não tem L2B — a recusa depois de proposta não o pede.
  // 07/12: cliente com oportunidade em curso — o CRM reconhece-o e traz a OP, os tipos, os valores e os serviços (não se pedem de novo).
  const [openOpp, setOpenOpp] = useState<{ stageLabel: string; nosOp: string | null; saleTypes?: Record<string, number> | null; services: string | null } | null>(null);
  useEffect(() => {
    if (!company.id) return;
    api.companyOpportunities(company.id).then((l) => {
      const o = l.find((x) => x.stage !== "won" && x.stage !== "lost");
      setOppStage(o && !(o as { nn?: boolean }).nn ? o.stage : null);
      if (!o) return;
      setOpenOpp(o);
      if (o.nosOp) setOp((v) => v || o.nosOp!);
      if (o.saleTypes) setTypes((t) => (Object.keys(t).length ? t : Object.fromEntries(Object.entries(o.saleTypes!).map(([k, v]) => [k, Number(v).toFixed(2).replace(".", ",")])) as TypesDraft));
      if (o.services) setServices((v) => v || o.services!);
    }).catch(() => undefined);
  }, [company.id]);
  // 07/12/2026: «Agendar reunião (comercial de rua)» — reunião ou pedido para ligar, na Agenda do comercial de rua.
  const [mt, setMt] = useState<{ mode: "meeting" | "call"; at: string; address: string; decisor: string; phone: string; kind: "NC" | "NN" | "FC" | null; note: string }>(
    { mode: "meeting", at: "", address: "", decisor: company.decisor ?? "", phone: company.phone ?? "", kind: null, note: "" });
  const isMeeting = outcome?.effect === "field_meeting";
  useEffect(() => {
    if (!isMeeting || !company.id || mt.address) return;
    api.company(company.id).then((d) => {
      const a = [d.company.address, [d.company.postalCode, d.company.locality].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      if (a) setMt((m) => (m.address ? m : { ...m, address: a }));
    }).catch(() => undefined);
  }, [isMeeting, company.id]);
  const meetingReady = !!mt.at && new Date(mt.at) > new Date() && !!mt.address.trim() && !!mt.decisor.trim() && !!mt.phone.trim() && !!mt.kind;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { setOutcome(options.length === 1 ? options[0]! : null); setReason(null); }, [group]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const limit = cat.timeLimits.resultSeconds;
  const secs = Math.max(0, Math.floor((now - endedAt) / 1000));

  const eff = outcome?.effect;
  /** Recusa por outro operador: operadora obrigatória e nova abordagem na data que o cliente sugerir (não automática). */
  const byOperator = reason?.effect === "loyalty_end" || reason?.effect === "new_contract";
  const recentNos = outcome?.effect === "not_interested" && reason?.effect === "recent_nos";
  const afterProposal = outcome?.effect === "not_interested" && !!oppStage && ["proposal", "negotiation", "documents"].includes(oppStage);
  const askL2B = recentNos || afterProposal;
  // NC/FC só quando houve conversa (num «Não atendeu» não se pede) e não nas recusas simples (25 nov: sem ir ao programa).
  const askKind = needsKind && !!outcome && !["no_answer", "busy", "voicemail", "wrong_number"].includes(outcome.effect) && (outcome.effect !== "not_interested" || askL2B);
  // Proposta enviada e Venda (17 nov): só a OP; o resto pede-se no «Guardar e fechar» do Em cliente.
  const needsAt = eff === "call_later" || eff === "interested" || eff === "negotiating" || reason?.effect === "other";
  // Proposta enviada e Venda fechada: OP obrigatória e, ao guardar, começa o tempo «Em cliente».
  const workKind = eff === "proposal_sent" ? "proposal" : eff === "sale" ? "sale" : null;
  // Em negociação: tipos e valor obrigatórios (sem valor não se contabiliza).
  const withTypes = eff === "negotiating";
  const saleTypes = typesToNumbers(types);
  const typesErr = withTypes ? saleTypesError(saleTypes) : null;
  const ready = (!askL2B || l2bReady(l2b, { contract: recentNos, left: true })) && !typesErr && (!workKind || opValid(op)) && (!askKind || !!kind) && (!byOperator || (!!comp.operator && !!date)) && !!outcome && (eff !== "not_interested" || !!reason) && (reason?.effect !== "other" || comment.trim().length > 0)
    && (eff !== "field_meeting" || meetingReady) && (eff !== "call_later" || !!at) && (!["interested", "negotiating"].includes(eff ?? "") || (!!at && !!followUp));
  // SMS «Tentámos ligar»: só no «Não atendeu» do 1.º não atende, para telemóveis.
  const showSms = !!triedSms && eff === "no_answer" && /^9\d{8}$/.test(triedSms.to.replace(/\D/g, ""));
  useEffect(() => {
    if (!showSms || smsText) return;
    // 27 nov: SMS por tipo de campanha — Clientes atuais usa a sua (se ativa); senão, a de Novos clientes.
    api.messageTemplates().then((t) => { const m = (triedSms!.mode === "current" ? t.find((x) => x.id === "tried_call_current") : undefined) ?? t.find((x) => x.id === "tried_call"); if (m) { setSmsText(renderMessage(m.text, triedSms!.vars)); setSmsTemplate(m.id); } }).catch(() => undefined);
  }, [showSms]);

  const nextContact = useMemo(() => {
    if (!reason) return null;
        if (reason.effect === "cooldown") return `Pode voltar a uma campanha daqui a ${reason.days} dias`;
    if (reason.effect === "followup_task") return `Tarefa de seguimento daqui a ${reason.days} dias`;
    if (reason.effect === "company_closed") return "Empresa marcada como encerrada e retirada de todas as campanhas";
    if (reason.effect === "loyalty_end" || reason.effect === "new_contract" || reason.effect === "recent_nos") return null;
    return "Defina a data da nova abordagem (opcional)";
  }, [reason, date]);

  function save(withSms = false) {
    if (!ready || !outcome) return;
    if (withSms && smsText.trim()) onSms?.(smsText.trim(), smsTemplate);
    onSave({
      outcomeId: outcome.id, reasonId: reason?.id, comment: comment.trim() || undefined, date: date || undefined, at: toIso(at),
      services: services.trim() || undefined,
      decisorName: decisorName.trim() || undefined, followUp: followUp ?? undefined, competitor: comp.operator || comp.text ? comp : undefined, walletKind: askKind && kind ? kind : undefined,
      opCode: workKind ? op : undefined,
      saleTypes: withTypes ? saleTypes : undefined,
      l2b: askL2B ? l2bValue(l2b) : undefined,
      meeting: eff === "field_meeting" ? { mode: mt.mode, at: toIso(mt.at)!, address: mt.address.trim(), decisor: mt.decisor.trim(), phone: mt.phone.trim(), kind: mt.kind!, note: mt.note.trim() || undefined } : undefined,
    });
  }
  useEffect(() => {
    if (hidden) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey || (e.target as HTMLElement).tagName !== "TEXTAREA")) { e.preventDefault(); save(showSms && !!smsText.trim()); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  // Guia v2: pílulas de escolha (a selecionada fica preta); resultado e grupo em controlo segmentado.
  const pill = (on: boolean) => ({ ...btn, height: 36, fontSize: 14, fontWeight: on ? 700 : 500, background: on ? c.button : c.fill, color: on ? c.onInk : c.ink });
  const over = secs > limit;
  return (
    <section style={{ padding: "2px 0 0", display: hidden ? "none" : "flex", flexDirection: "column", gap: 18, flex: 1, minHeight: 0, overflow: "auto" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: live ? c.ok : c.muted }}>{live ? "Em chamada" : "Chamada terminada"}</span>
          <h2 style={{ margin: 0, fontSize: 32, lineHeight: "38px", fontWeight: 800, letterSpacing: "-0.8px" }}>{nameCase(company.name)}</h2>
          <span style={{ fontSize: 15, color: c.muted }}>NIF {company.nif}{company.phone ? ` · ${company.phone}` : ""}{company.decisor ? ` · ${company.decisor}` : ""}
            {onOpenCompany && <button type="button" onClick={onOpenCompany} style={{ ...btnLink, fontSize: 15, marginLeft: 8 }}>Ver ficha</button>}</span>
        </div>
        {live ? (
          <span style={{ fontSize: 28, fontWeight: 800, fontVariantNumeric: "tabular-nums", color: c.ok, display: "inline-flex", alignItems: "center", gap: 8 }}><span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 999, background: c.ok }} />{String(Math.floor(live.secs / 60)).padStart(2, "0")}:{String(live.secs % 60).padStart(2, "0")}</span>
        ) : (
          // Contador dos 15 s: anel laranja que passa a vermelho quando excede.
          <div role="timer" style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
              <span style={{ fontSize: 13, color: c.muted }}>Tempo para registar</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}><b style={{ fontSize: 26, color: over ? c.danger : c.ink }}>{secs}</b><span style={{ fontSize: 14, color: c.muted }}> / {limit} s</span></span>
            </span>
            <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true" style={{ transform: "rotate(-90deg)" }}>
              <circle cx="24" cy="24" r="19" fill="none" stroke={c.fill} strokeWidth="5" />
              <circle cx="24" cy="24" r="19" fill="none" stroke={over ? c.danger : c.accent} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${Math.min(1, secs / Math.max(1, limit)) * 119.4} 119.4`} />
            </svg>
          </div>
        )}
      </header>

      <div role="group" aria-label="Resultado da chamada" style={{ display: "grid", gridTemplateColumns: `repeat(${GROUPS.length}, 1fr)`, gap: 2, padding: 4, borderRadius: 16, background: c.fill }}>
        {GROUPS.map((g) => <button key={g.id} style={{ ...segItem(g.id === group), height: 44, borderRadius: 12, fontSize: 15.5 }} onClick={() => onGroup(g.id)}>{g.label}</button>)}
      </div>

      {options.length > 1 && (
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: c.muted }}>Resultado</span>
          <div style={segWrap}>{options.map((o) => <button key={o.id} style={segItem(outcome?.id === o.id)} onClick={() => setOutcome(o)}>{o.label}</button>)}</div>
        </div>
      )}

      {eff === "not_interested" && (
        <Field label="Motivo da recusa">
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{cat.catalogs.reasons.filter((r) => r.active).map((r) => <button key={r.id} style={pill(reason?.id === r.id)} onClick={() => setReason(r)}>{r.label}</button>)}</div>
        </Field>
      )}
      {byOperator && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 16, background: c.fill, borderRadius: 18 }}>
          <Field label="Operadora atual (obrigatório)"><div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{OPERATORS.map((o) => <button key={o} style={{ ...pill(comp.operator === o), height: 30, fontSize: 12 }} onClick={() => setComp({ ...comp, operator: o })}>{o}</button>)}</div></Field>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field label="Fim de fidelização (obrigatório)"><DatePicker value={date === "NS/NR" ? "" : date} onChange={setDate} disabled={date === "NS/NR"} width={200} ariaLabel="Fim de fidelização" min={tomorrow()} /></Field>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, fontWeight: 600, alignSelf: "flex-end", height: 40 }}><input type="checkbox" checked={date === "NS/NR"} onChange={(e) => setDate(e.target.checked ? "NS/NR" : "")} /> Cliente não refere (NS/NR)</label>
          </div>
          {comp.operator && date && <div style={{ fontSize: 14, color: c.muted }}>{operatorRefusalNote(comp.operator, date, reason?.monthsBefore ?? 4, reason?.unknownMonths ?? 6)}</div>}
        </div>
      )}
      {nextContact && <div style={{ fontSize: 14, color: c.muted }}><b style={{ color: c.ink }}>Próximo contacto (automático):</b> {nextContact}</div>}
      {askL2B && <L2BFields value={l2b} onChange={setL2b} need={{ contract: recentNos, left: true }} recent={recentNos} contactAfterMonths={reason?.contactAfterMonths ?? 8}
        title={recentNos ? "Fidelizado recentemente: informação do cliente" : "Recusa depois de proposta: informação do cliente"} />}

      {eff === "decisor_absent" && <Field label="Nome do decisor (se souber)"><input style={input} value={decisorName} onChange={(e) => setDecisorName(e.target.value)} /></Field>}
      {needsAt && (
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
          {/* Próxima ação (18 nov): só a lista de follow-ups, com a data ao lado. */}
          {["interested", "negotiating"].includes(eff ?? "") && <Field label="Próxima ação">
            <div role="radiogroup" aria-label="Próxima ação" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{FOLLOW_UPS.map((f) => <button key={f.id} type="button" role="radio" aria-checked={followUp === f.id} style={pill(followUp === f.id)} onClick={() => setFollowUp(f.id)}>{f.label}</button>)}</div>
          </Field>}
          {/* Callback (17 nov): atalhos e calendário só até ao limite (1 mês, configurável). */}
          {eff === "call_later" && (
            <div role="group" aria-label="Atalhos" style={{ display: "grid", gridTemplateColumns: `repeat(${QUICK.length}, minmax(0, 1fr))`, gap: 10, flexBasis: "100%" }}>
              {QUICK.map(([k, l]) => {
                const v = toLocal(quickCallbackAt(k, new Date()));
                const on = at === v;
                return <button key={k} type="button" onClick={() => setAt(v)} style={{ height: 62, borderRadius: 16, padding: "0 16px", cursor: "pointer", fontFamily: "inherit", color: c.ink, textAlign: "left", flexDirection: "column", display: "flex", alignItems: "flex-start", justifyContent: "center", gap: 2, border: on ? `2px solid ${c.accent}` : "2px solid transparent", background: on ? c.brandSoft : c.fill }}>
                  <b style={{ fontSize: 15 }}>{l}</b><span style={{ fontSize: 13, color: c.muted, fontWeight: 500 }}>{v.slice(8, 10)}/{v.slice(5, 7)} · {v.slice(11)}</span>
                </button>;
              })}
            </div>
          )}
          <Field label={eff === "call_later" ? "Voltar a ligar em" : reason?.effect === "other" ? "Nova abordagem em (opcional)" : "Data da próxima ação"}>
            <DatePicker withTime workdaysOnly value={at} onChange={setAt} width={260} ariaLabel="Data e hora"
              min={toLocal(new Date()).slice(0, 10)} max={eff === "call_later" ? toLocal(callbackLimit(new Date(), cat.timeLimits.callbackMaxMonths ?? 1)).slice(0, 10) : undefined} />
          </Field>
          {eff === "call_later" && <span style={{ fontSize: 13, color: c.muted, paddingBottom: 10 }}>Volta à sua fila de chamadas à hora marcada (não vai para a Agenda).</span>}
        </div>
      )}
      {openOpp && (eff === "negotiating" || workKind || afterProposal) && (
        <div role="note" style={{ background: c.brandSoft, borderRadius: 14, padding: "10px 14px", fontSize: 14 }}>
          <b>Oportunidade em curso ({openOpp.stageLabel})</b>{openOpp.nosOp ? ` · OP ${openOpp.nosOp}` : ""}
          {openOpp.saleTypes ? ` · ${Object.entries(openOpp.saleTypes).map(([k, v]) => `${k} ${Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`).join(" + ")}` : ""}
          <span style={{ color: c.muted }}> · os valores já vêm preenchidos; altere só o que mudou.</span>
        </div>
      )}
      {eff === "field_meeting" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, background: c.fill, borderRadius: 18 }}>
          <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
            <Field label="Tipo">
              <div role="radiogroup" aria-label="Tipo" style={{ display: "flex", gap: 6 }}>{([["meeting", "Reunião"], ["call", "Pedido para ligar"]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={mt.mode === k} style={pill(mt.mode === k)} onClick={() => setMt({ ...mt, mode: k })}>{l}</button>)}</div>
            </Field>
            <Field label={mt.mode === "meeting" ? "Data e hora da reunião" : "Data e hora para ligar"}>
              <DatePicker withTime value={mt.at} onChange={(v) => setMt({ ...mt, at: v })} width={260} ariaLabel="Data e hora da reunião" min={toLocal(new Date()).slice(0, 10)} />
            </Field>
            <Field label="Tipologia">
              <div role="radiogroup" aria-label="Tipologia" style={{ display: "flex", gap: 6 }}>{(["NC", "NN", "FC"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={mt.kind === k} style={pill(mt.kind === k)} onClick={() => setMt({ ...mt, kind: k })}>{k}</button>)}</div>
            </Field>
          </div>
          <Field label="Morada da reunião"><input style={{ ...input, background: c.card }} value={mt.address} onChange={(e) => setMt({ ...mt, address: e.target.value })} placeholder="Rua, n.º, código postal, localidade" /></Field>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 220px" }}><Field label="Decisor (pessoa a contactar)"><input style={{ ...input, background: c.card }} value={mt.decisor} onChange={(e) => setMt({ ...mt, decisor: e.target.value })} /></Field></div>
            <div style={{ flex: "1 1 180px" }}><Field label="Contacto direto"><input style={{ ...input, background: c.card }} value={mt.phone} onChange={(e) => setMt({ ...mt, phone: e.target.value })} inputMode="tel" /></Field></div>
          </div>
          <Field label="Nota para o comercial (opcional)"><textarea style={{ ...input, background: c.card, height: 56, padding: 10, resize: "vertical" }} value={mt.note} onChange={(e) => setMt({ ...mt, note: e.target.value })} /></Field>
          <span style={{ fontSize: 13, color: c.muted }}>Vai para a Agenda do Comercial de rua. A oportunidade e a carteira ficam como estão.</span>
        </div>
      )}
      {eff === "negotiating" && <Field label="Serviços propostos"><input style={input} value={services} onChange={(e) => setServices(e.target.value)} placeholder="Ex.: 4 linhas móveis + internet fixa" /></Field>}
      {withTypes && <SaleTypesPicker types={types} setTypes={setTypes} walletKind={kind === "NN" ? "NC" : kind ?? walletKind ?? "NC"} />}
      {workKind && (
        <div style={{ background: c.fill, borderRadius: 18, padding: "16px 18px", display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap" }}>
          <OpField value={op} onChange={setOp} />
          <span style={{ flex: "1 1 260px", fontSize: 14, lineHeight: "21px" }}>Só precisa da OP agora. Fica logo em pausa («Em cliente»); os tipos, o valor{workKind === "proposal" ? ", o canal e a próxima ação" : ""} preenchem-se no fim, em «Guardar e fechar».</span>
        </div>
      )}
      {eff === "sale" && <p style={{ margin: 0, fontSize: 14, color: c.muted }}>A empresa passa para a sua carteira (se ainda não tiver responsável).</p>}

      {showSms && (
        <div style={{ borderRadius: 18, padding: 16, display: "flex", flexDirection: "column", gap: 8, background: c.fill }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}><b style={{ fontSize: 14 }}>SMS «Tentámos ligar» · 1.º não atende desta empresa</b><span style={{ fontSize: 12, color: c.muted }}>Para {triedSms!.to} · pelo telemóvel BASECOM</span></div>
          <textarea aria-label="Texto da SMS" style={{ ...input, background: c.card, height: 110, padding: 10, resize: "vertical", lineHeight: "20px" }} value={smsText} onChange={(e) => setSmsText(e.target.value)} />
          <span style={{ fontSize: 12, color: c.muted }}>Pode alterar o texto. O modelo muda-se em Configurações → Mensagens rápidas.</span>
        </div>
      )}
      {!workKind && eff !== "field_meeting" && <Field label={reason?.effect === "other" ? "Comentários (obrigatório no motivo «Outro»)" : "Comentários"}>
        <textarea style={{ ...input, height: 64, padding: 10, resize: "vertical" }} value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>}

      {askKind && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "12px 16px", background: c.fill, borderRadius: 16 }}>
          <b style={{ fontSize: 13 }}>Cliente NOS sem NC/FC: identifique (obrigatório)</b>
          {(["NC", "FC", "NN"] as const).map((k) => <button key={k} style={pill(kind === k)} onClick={() => setKind(k)}>{k}</button>)}
          {kind === "NN" && <span style={{ fontSize: 12, color: c.muted }}>Já não é cliente NOS: passa a ex-cliente (sai da base de clientes atuais).</span>}
        </div>
      )}

      {!byOperator && !workKind && <details>
        <summary style={{ cursor: "pointer", fontSize: 14, fontWeight: 700, color: c.muted }}>Feedback de outra operadora</summary>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", marginTop: 8 }}>
          <Field label="Operadora atual"><div style={{ display: "flex", gap: 4 }}>{OPERATORS.map((o) => <button key={o} style={{ ...pill(comp.operator === o), height: 30, fontSize: 12 }} onClick={() => setComp({ ...comp, operator: comp.operator === o ? undefined : o })}>{o}</button>)}</div></Field>
          <Field label="Fim de fidelização"><DatePicker value={date} onChange={setDate} width={180} ariaLabel="Fim de fidelização" min={tomorrow()} /></Field>
        </div>
        <Field label="O que diz da operadora atual"><input style={{ ...input, marginTop: 6 }} value={comp.text ?? ""} onChange={(e) => setComp({ ...comp, text: e.target.value || undefined })} placeholder="Ex.: paga 120 €/mês por 4 linhas e internet" /></Field>
      </details>}
      {byOperator && <Field label="O que diz da operadora atual"><input style={input} value={comp.text ?? ""} onChange={(e) => setComp({ ...comp, text: e.target.value || undefined })} placeholder="Ex.: paga 120 €/mês por 4 linhas e internet" /></Field>}

      <ErrorText>{error}</ErrorText>
      <footer style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "auto" }}>
        <button style={{ ...btn, background: "transparent", color: c.muted, fontSize: 15 }} onClick={onBack}>‹ {backLabel ?? "Voltar ao script"}</button>
        <span style={{ display: "flex", gap: 12, alignItems: "center" }}>
          {live && <button style={{ ...btnDark, height: 44, background: c.danger, color: "#FFFFFF" }} onClick={live.onHangUp}>Desligar</button>}
          {showSms && !live && <button style={{ ...btn, height: 44 }} disabled={!ready || busy} onClick={() => save(false)}>Guardar sem SMS</button>}
          <button style={{ ...btnDark, height: 44, padding: "0 22px", fontSize: 15 }} disabled={!ready || busy} onClick={() => save(showSms && !!smsText.trim())}>{busy ? "A guardar…" : showSms && smsText.trim() ? `${live ? "Desligar · " : ""}Não atende + SMS ⏎` : live ? "Desligar e guardar ⏎" : workKind ? `Começar ${workKind === "sale" ? "venda" : "proposta"} · fica em pausa ⏎` : "Guardar resultado ⏎"}</button>
        </span>
      </footer>
    </section>
  );
}

/** O fim de fidelização é sempre uma data futura (a partir de amanhã). */
function tomorrow() { const d = new Date(); d.setDate(d.getDate() + 1); return toLocal(d).slice(0, 10); }
