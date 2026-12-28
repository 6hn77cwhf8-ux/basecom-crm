import { DEFAULT_SIGNATURE } from "@basecom/shared";
import { useEffect, useState } from "react";
import { api, type AuditEntry, type Settings as S } from "../api";
import { btn, btnDark, c, card, ErrorText, fmtDateTime, input, PageHeader } from "../ui";
import { Campaigns } from "./Campaigns";
import { CatalogSettings } from "./CatalogSettings";
import { TeamsSettings } from "./TeamsSettings";
import { SalesSettings } from "./SalesSettings";
import { HolidaySettings } from "./HolidaySettings";
import { CommissionPlanSettings, NosRevenueSettings, NosRulesSettings } from "./PlanSettings";
import { EmailCampaignSettings } from "./EmailCampaignSettings";

type Section = "timeLimits" | "alerts" | "tickets" | "plans" | "nosRules" | "nosRevenue" | "meetings" | "tags" | "catalogs" | "messages" | "emailCampaign" | "campaigns" | "teams" | "sales" | "holidays" | "auth" | "audit";
const SECTIONS: { id: Section; label: string }[] = [
  { id: "timeLimits", label: "Limites de tempo" },
  { id: "alerts", label: "Avisos de dados" },
  { id: "tickets", label: "Tickets" },
  { id: "plans", label: "Planos comissionais" },
  { id: "nosRules", label: "Processos NOS (correspondência)" },
  { id: "nosRevenue", label: "Receita NOS (multiplicadores)" },
  { id: "tags", label: "Tags de campanha" },
  { id: "meetings", label: "Marcações (estados)" },
  { id: "catalogs", label: "Catálogos (resultados, motivos, prazos)" },
  { id: "messages", label: "Mensagens (WhatsApp, SMS, email)" },
  { id: "emailCampaign", label: "Emails da campanha (prospeção)" },
  { id: "campaigns", label: "Campanhas e scripts" },
  { id: "teams", label: "Equipas" },
  { id: "sales", label: "Vendas (produtos, motivos, pendências)" },
  { id: "holidays", label: "Feriados (dias úteis)" },
  { id: "auth", label: "Segurança e entrada" },
  { id: "audit", label: "Histórico de auditoria" },
];

type NumericKey = "timeLimits" | "auth" | "alerts";
const FIELDS: { [K in NumericKey]: { key: keyof S[K]; label: string; unit: string; note?: string; step?: number }[] } = {
  timeLimits: [
    { key: "resultSeconds", label: "Registar o resultado após a chamada", unit: "s", note: "Se ultrapassar, o Chefe de Equipa é avisado" },
    { key: "nextCallSeconds", label: "Espera até marcar a empresa seguinte", unit: "s" },
    { key: "campaignSwitchMinutes", label: "Pausa para mudar de campanha", unit: "min/dia" },
    { key: "officeMinutes", label: "Office (WhatsApp, SMS, emails, contratos)", unit: "min/dia", note: "No limite, o tempo fecha e passa sozinho a «A trabalhar»" },
    { key: "callbackMaxMonths", label: "Callback: no máximo", unit: "mês", note: "Mais do que isso é Recusa; o calendário não deixa escolher depois" },
    { key: "resultAlertSeconds", label: "Aviso de resultado tarde a partir de", unit: "s", note: "O Chefe de Equipa/Administrador só é avisado acima disto" },
    { key: "shortCallSeconds", label: "Chamadas curtas: menos de", unit: "s", note: "Não contam como chamada (ex.: iniciar e desligar logo)" },
    { key: "idleReturnMinutes", label: "Parado fora do Ligar (sem mexer): volta sozinho ao Ligar ao fim de", unit: "min", note: "Só para quem está «A trabalhar» (não em chamada, Em cliente, Office ou Intervalo). 0 = desligado" },
    { key: "nextCallLockSeconds", label: "Depois de guardar o resultado, «Iniciar chamada» fica inativo", unit: "s", note: "Evita ligar logo à empresa seguinte por engano" },
    { key: "meetingMinutes", label: "Reunião do Gestor Comercial: duração", unit: "min", note: "Tamanho da reunião no calendário da Agenda" },
    { key: "colleagueOppDays", label: "Oportunidade aberta de um colega tira a empresa do Ligar dos outros durante", unit: "dias", note: "Contados desde a última atividade na oportunidade; depois disso a empresa volta ao Ligar de todos" },
    { key: "clientAlertMinutes", label: "Em cliente: alerta ao Chefe de Equipa a cada", unit: "min", note: "O tempo em cliente não tem limite" },
    { key: "breakMinutes", label: "Intervalo", unit: "min/dia", note: "Se ultrapassar, o Administrador é avisado" },
    { key: "dailyMinutes", label: "Horas previstas (segunda a sexta)", unit: "min/dia", note: "Para o saldo do ponto (480 = 8 h). O almoço não conta" },
    { key: "saturdayMinutes", label: "Horas previstas ao sábado", unit: "min", note: "255 = 4 h 15 (08:45–13:00)" },
  ],
  alerts: [
    { key: "l2bJumpFactor", label: "L2B que muda de repente: avisar a partir de", unit: "× ou ÷", step: 0.5, note: "Na importação e ao corrigir na ficha (ex.: 3 = de 60 € para 180 € ou mais, ou para 20 € ou menos)" },
  ],
  auth: [
    { key: "maxFailedLogins", label: "Tentativas erradas antes de bloquear", unit: "vezes" },
    { key: "lockMinutes", label: "Tempo de bloqueio", unit: "min" },
    { key: "sessionHours", label: "Duração de uma sessão", unit: "horas" },
  ],
};

export function Settings() {
  const [section, setSection] = useState<Section>("timeLimits");
  return (
    <>
      <PageHeader eyebrow="Tudo configurável pelo Administrador" title="Configurações" />
      <div className="bc-stack" style={{ display: "grid", gridTemplateColumns: "240px minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <nav aria-label="Secções de configuração" style={{ ...card, padding: 8, display: "flex", flexDirection: "column", gap: 1 }}>
          {SECTIONS.map((s) => (
            <button key={s.id} onClick={() => setSection(s.id)} style={{ fontFamily: "inherit", textAlign: "left", border: 0, padding: "8px 12px", borderRadius: 8, fontSize: 13, cursor: "pointer", color: c.ink, background: section === s.id ? c.brandSoft : "transparent", fontWeight: section === s.id ? 600 : 400, boxShadow: section === s.id ? `inset 3px 0 0 ${c.brand}` : "none" }}>{s.label}</button>
          ))}
        </nav>
        {section === "audit" ? <Audit /> : section === "plans" ? <CommissionPlanSettings /> : section === "nosRules" ? <NosRulesSettings /> : section === "nosRevenue" ? <NosRevenueSettings /> : section === "meetings" ? <MeetingSettings /> : section === "tickets" ? <TicketSettings /> : section === "tags" ? <TagSettingsSection /> : section === "catalogs" ? <CatalogSettings /> : section === "messages" ? <MessageSettings /> : section === "emailCampaign" ? <EmailCampaignSettings /> : section === "teams" ? <TeamsSettings /> : section === "campaigns" ? <Campaigns /> : section === "sales" ? <SalesSettings /> : section === "holidays" ? <HolidaySettings /> : <Limits key={section} kind={section as NumericKey} />}
      </div>
    </>
  );
}

/** Marcações (10/12/2026): estados das reuniões, um por linha. O primeiro é o de omissão; «Cancelada» cancela a tarefa na Agenda. */
function MeetingSettings() {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { api.settings().then((s) => setText((s.meetings?.statuses ?? []).join("\n"))).catch((e) => setError(e.message)); }, []);
  if (text === null) return <section style={{ ...card, padding: 24 }}>{error ? <ErrorText>{error}</ErrorText> : "A carregar…"}</section>;
  const list = [...new Set(text.split("\n").map((x) => x.trim()).filter(Boolean))];
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
      <b style={{ fontSize: 16 }}>Estados das marcações</b>
      <span style={{ fontSize: 13, color: c.muted }}>Um por linha, pela ordem em que aparecem. O primeiro é o de omissão numa marcação nova. Um estado começado por «Cancelad» cancela a reunião na Agenda do Gestor Comercial.</span>
      <textarea aria-label="Estados das marcações" value={text} onChange={(e) => { setText(e.target.value); setSaved(false); }} style={{ ...input, height: 170, padding: 10, fontFamily: "inherit", lineHeight: 1.5, resize: "vertical", maxWidth: 420 }} />
      <ErrorText>{error}</ErrorText>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button style={btnDark} disabled={!list.length} onClick={() => { setError(""); api.saveSetting("meetings", { statuses: list }).then(() => setSaved(true)).catch((e) => setError(e.message)); }}>Guardar estados</button>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado.</span>}
      </div>
    </section>
  );
}

/** Solicitações (16/12/2026): tipos (um por linha, sem subtipos) e dias úteis sem movimento até avisar. */
function TicketSettings() {
  const [text, setText] = useState<string | null>(null);
  const [days, setDays] = useState(2);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { api.settings().then((s) => { setText((s.tickets?.types ?? []).join("\n")); setDays(s.tickets?.staleBusinessDays ?? 2); }).catch((e) => setError(e.message)); }, []);
  if (text === null) return <section style={{ ...card, padding: 24 }}>{error ? <ErrorText>{error}</ErrorText> : "A carregar…"}</section>;
  const list = [...new Set(text.split("\n").map((x) => x.trim()).filter(Boolean))];
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
      <b style={{ fontSize: 16 }}>Tipos de ticket</b>
      <span style={{ fontSize: 13, color: c.muted }}>Um por linha. Não há subtipos: quem cria escreve o que o cliente pretende. «Reclamação» e «Cancelamento» avisam logo o responsável e o Administrador. Mudar o nome de um tipo não muda os tickets já criados.</span>
      <textarea aria-label="Tipos de ticket" value={text} onChange={(e) => { setText(e.target.value); setSaved(false); }} style={{ ...input, height: 170, padding: 10, fontFamily: "inherit", lineHeight: 1.5, resize: "vertical", maxWidth: 420 }} />
      <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
        Sem movimento: avisar o responsável e o Administrador ao fim de
        <input aria-label="Dias úteis sem movimento" type="number" min={1} max={30} value={days} onChange={(e) => { setDays(Number(e.target.value)); setSaved(false); }} style={{ ...input, width: 80 }} />
        dias úteis
      </label>
      <ErrorText>{error}</ErrorText>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button style={btnDark} disabled={!list.length || days < 1} onClick={() => { setError(""); api.saveSetting("tickets", { types: list, staleBusinessDays: days }).then(() => setSaved(true)).catch((e) => setError(e.message)); }}>Guardar</button>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado.</span>}
      </div>
    </section>
  );
}

/** Tags de campanha (23 nov): grupos e tags (separadas por vírgula) e mínimo de empresas para usar numa campanha. */
function TagSettingsSection() {
  const [groups, setGroups] = useState<{ name: string; text: string }[] | null>(null);
  const [min, setMin] = useState(250);
  const [prio, setPrio] = useState("");
  // 03 dez: quantas empresas têm cada tag (para avisar quando a tag prioritária não bate com a da base).
  const [tagCounts, setTagCounts] = useState<{ v: string; n: number }[] | null>(null);
  useEffect(() => { api.filterOptions().then((o) => setTagCounts(o.tags ?? [])).catch(() => undefined); }, []);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { api.settings().then((s) => { setGroups(s.tags.groups.map((g) => ({ name: g.name, text: g.tags.join(", ") }))); setMin(s.tags.minCompanies); setPrio((s.tags.priorityTags ?? []).join(", ")); }).catch((e) => setError(e.message)); }, []);
  if (!groups) return <ErrorText>{error}</ErrorText>;
  const edit = (i: number, patch: Partial<{ name: string; text: string }>) => { setSaved(false); setGroups(groups.map((g, j) => (j === i ? { ...g, ...patch } : g))); };
  async function save() {
    setError(""); setSaved(false);
    const value = { minCompanies: min, priorityTags: [...new Set(prio.split(",").map((t) => t.trim()).filter(Boolean))], groups: groups!.filter((g) => g.name.trim()).map((g) => ({ name: g.name.trim(), tags: [...new Set(g.text.split(",").map((t) => t.trim()).filter(Boolean))] })) };
    try { await api.saveSetting("tags", value); setSaved(true); } catch (e) { setError((e as Error).message); }
  }
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
      <b style={{ fontSize: 16 }}>Tags de campanha</b>
      <span style={{ fontSize: 13, color: c.muted }}>As tags vêm na coluna «Tags» do ficheiro da base. Ao importar, as tags desta lista passam a ser as do ficheiro; as outras (ex.: «Nome via nif.pt») ficam como informação. Na campanha, entra quem tiver qualquer uma das tags escolhidas.</span>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "6px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
        <span>Mínimo de empresas para usar uma tag numa campanha<span style={{ display: "block", fontSize: 12, color: c.muted }}>Abaixo disto, a tag aparece como «só informação»</span></span>
        <input type="number" min={0} aria-label="Mínimo de empresas por tag" style={{ ...input, width: 100, textAlign: "right" }} value={min} onChange={(e) => { setSaved(false); setMin(Number(e.target.value)); }} />
      </div>
      {/* 03 dez: tags prioritárias — passam à frente de tudo no Ligar. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "6px 0 10px", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
        <span>Tags prioritárias<span style={{ display: "block", fontSize: 12, color: c.muted }}>As empresas com uma destas tags passam à frente de tudo no Ligar (incluindo callbacks), para todas as comerciais em «A trabalhar», seja qual for a campanha onde estão. A empresa tem de estar numa campanha ativa (ex.: MJ, pelo filtro de tags). As tentativas seguintes continuam prioritárias; quando a empresa fecha na campanha (Recusa, Venda, Proposta, tentativas esgotadas…), a tag sai sozinha da ficha e fica registado no histórico.</span></span>
        <input style={input} aria-label="Tags prioritárias" placeholder="Ex.: Empresa nova" value={prio} onChange={(e) => { setSaved(false); setPrio(e.target.value); }} />
        {tagCounts && prio.split(",").map((t) => t.trim()).filter(Boolean).map((t) => {
          const key = (x: string) => x.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-PT");
          const n = tagCounts.filter((x) => key(x.v) === key(t)).reduce((a, x) => a + x.n, 0);
          const close = n ? [] : tagCounts.filter((x) => key(x.v).includes(key(t).slice(0, 6)) || key(t).includes(key(x.v).slice(0, 6))).slice(0, 3).map((x) => `«${x.v}» (${x.n})`);
          return (
            <span key={t} role={n ? undefined : "alert"} style={{ fontSize: 12.5, color: n ? c.muted : c.danger, fontWeight: n ? 400 : 600 }}>
              «{t}»: {n ? `${n.toLocaleString("pt-PT")} empresa${n === 1 ? "" : "s"} com esta tag.` : `nenhuma empresa tem esta tag — confirme a escrita.${close.length ? ` Parecidas na base: ${close.join(", ")}.` : ""}`}
            </span>
          );
        })}
      </div>
      {groups.map((g, i) => (
        <div key={i} style={{ display: "grid", gridTemplateColumns: "160px 1fr auto", gap: 8, alignItems: "start" }}>
          <input style={input} aria-label="Grupo" value={g.name} onChange={(e) => edit(i, { name: e.target.value })} />
          <textarea style={{ ...input, height: 60, padding: 8, resize: "vertical" }} aria-label={`Tags do grupo ${g.name}`} value={g.text} onChange={(e) => edit(i, { text: e.target.value })} placeholder="Tags separadas por vírgula" />
          <button style={{ ...btn, height: 34, fontSize: 12 }} onClick={() => { setSaved(false); setGroups(groups.filter((_, j) => j !== i)); }}>Tirar</button>
        </div>
      ))}
      <div><button style={btn} onClick={() => setGroups([...groups, { name: "", text: "" }])}>+ Grupo</button></div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end", paddingTop: 4 }}>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado e registado na auditoria.</span>}
        <ErrorText>{error}</ErrorText>
        <button style={btnDark} onClick={save}>Guardar alterações</button>
      </div>
    </section>
  );
}

function Limits({ kind }: { kind: NumericKey }) {
  const [value, setValue] = useState<Record<string, number> | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { api.settings().then((s) => setValue({ ...s[kind] })).catch((e) => setError(e.message)); }, [kind]);
  if (!value) return <ErrorText>{error}</ErrorText>;

  async function save() {
    setError(""); setSaved(false);
    try { await api.saveSetting(kind, value as never); setSaved(true); } catch (e) { setError((e as Error).message); }
  }
  return (
    <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 4 }}>
      <b style={{ fontSize: 16 }}>{SECTIONS.find((s) => s.id === kind)!.label}</b>
      {FIELDS[kind].map((f) => (
        <div key={String(f.key)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
          <span>{f.label}{f.note && <span style={{ display: "block", fontSize: 12, color: c.muted }}>{f.note}</span>}</span>
          <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="number" min={0} step={f.step ?? 1} aria-label={f.label} style={{ ...input, width: 80, textAlign: "right" }} value={value[f.key as string]} onChange={(e) => { setSaved(false); setValue({ ...value, [f.key]: Number(e.target.value) }); }} />
            <span style={{ fontSize: 12, color: c.muted, width: 56 }}>{f.unit}</span>
          </span>
        </div>
      ))}
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end", paddingTop: 12 }}>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado e registado na auditoria.</span>}
        <ErrorText>{error}</ErrorText>
        <button style={btnDark} onClick={save}>Guardar alterações</button>
      </div>
    </section>
  );
}

const ACTIONS: Record<string, string> = {
  importacao_carregada: "Importação: ficheiro carregado", importacao_gravada: "Importação gravada", importacao_anulada: "Importação anulada", importacao_cancelada: "Importação cancelada",
  carteira_nc_fc_alterada: "NC/FC alterado", carteira_nc_fc_identificada: "NC/FC identificado", contacto_estado_alterado: "Contacto: estado alterado", contacto_acrescentado: "Contacto acrescentado",
  campanha_criada: "Campanha criada", campanha_alterada: "Campanha alterada", campanha_do_comercial: "Campanha do comercial", consulta_outra_carteira: "Consultou empresa de outra carteira",
  nao_contactar_marcado: "Marcou «Não contactar»", nao_contactar_retirado: "Retirou «Não contactar»",
  login: "Entrou", login_falhado: "Entrada falhada", conta_bloqueada: "Conta bloqueada", codigo_2fa_errado: "Código 2FA errado",
  "2fa_ativada": "Ativou a 2FA", palavra_passe_alterada: "Alterou a palavra-passe", utilizador_criado: "Criou utilizador",
  utilizador_alterado: "Alterou utilizador", palavra_passe_reposta: "Repôs palavra-passe", "2fa_reposta": "Repôs 2FA",
  sessao_terminada: "Terminou sessão", configuracao_alterada: "Alterou configuração",
  empresa_criada: "Empresa criada no CRM", dialer_parado: "Ligar parado no 0",
};

const GROUPS: [string, string][] = [["", "Tudo"], ["imports", "Importações"], ["wallet", "Carteiras"], ["contacts", "Contactos"], ["campaigns", "Campanhas"], ["access", "Entradas e segurança"], ["admin", "Utilizadores e configurações"]];

function Audit() {
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [imports, setImports] = useState<AuditEntry[]>([]);
  const [group, setGroup] = useState("");
  const [error, setError] = useState("");
  const load = () => {
    api.audit(group || undefined).then(setRows).catch((e) => setError(e.message));
    api.audit("imports", 6).then(setImports).catch(() => undefined);
  };
  useEffect(() => { load(); }, [group]);
  const isImport = (a: string) => a.startsWith("importacao");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Importações sempre em destaque, por mais registos que haja. */}
      <section style={{ ...card, padding: "14px 16px", borderColor: c.brand }}>
        <b style={{ fontSize: 14 }}>Últimas importações</b>
        {imports.length === 0 && <p style={{ margin: "6px 0 0", fontSize: 13, color: c.muted }}>Ainda não há importações.</p>}
        {imports.map((r) => (
          <div key={r.id} style={{ display: "grid", gridTemplateColumns: "130px 160px 200px 1fr", gap: 12, padding: "7px 0", borderBottom: `1px solid ${c.line}`, fontSize: 13 }}>
            <span style={{ whiteSpace: "nowrap" }}>{fmtDateTime(r.at)}</span><span>{r.userName}</span><b>{ACTIONS[r.action] ?? r.action}</b><span style={{ color: c.muted }}>{r.details ?? ""}</span>
          </div>
        ))}
      </section>
      <section style={{ ...card, overflow: "hidden" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 16px", borderBottom: `1px solid ${c.line}`, gap: 12, flexWrap: "wrap" }}>
          <b>Histórico de auditoria</b>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", flex: 1 }}>
            {GROUPS.map(([id, label]) => <button key={id} onClick={() => setGroup(id)} style={{ ...btn, height: 28, fontSize: 12, padding: "0 10px", background: group === id ? c.ink : c.card, color: group === id ? c.onInk : c.ink, borderColor: group === id ? c.ink : c.line }}>{label}</button>)}
          </div>
          <button style={{ ...btn, height: 30, fontSize: 12 }} onClick={load}>Atualizar</button>
        </div>
        <ErrorText>{error}</ErrorText>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr style={{ background: c.sunken, color: c.muted, textAlign: "left" }}>{["Quando", "Quem", "O quê", "Sobre", "Detalhe"].map((h) => <th key={h} style={{ padding: "10px 12px", fontWeight: 600 }}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} style={{ borderTop: `1px solid ${c.line}`, background: isImport(r.action) ? c.brandSoft : undefined, fontWeight: isImport(r.action) ? 600 : 400 }}>
              <td style={{ padding: "8px 12px", whiteSpace: "nowrap" }}>{fmtDateTime(r.at)}</td>
              <td style={{ padding: "8px 12px" }}>{r.userName}</td>
              <td style={{ padding: "8px 12px" }}>{ACTIONS[r.action] ?? r.action}</td>
              <td style={{ padding: "8px 12px" }}>{r.targetName ?? "—"}</td>
              <td title={r.details ?? ""} style={{ padding: "8px 12px", color: c.muted, maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.details ?? ""}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>
    </div>
  );
}

/** Modelos das mensagens rápidas: o Administrador muda nomes e textos. Campos automáticos: {decisor} {empresa} {op} {comercial}. */
function MessageSettings() {
  const [list, setList] = useState<S["messages"]["templates"] | null>(null);
  const [signature, setSignature] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { api.settings().then((s) => { setList(s.messages.templates); setSignature((s.messages as { signature?: string }).signature ?? DEFAULT_SIGNATURE); }).catch((e) => setError(e.message)); }, []);
  if (!list) return <section style={{ ...card, padding: 24 }}>{error ? <ErrorText>{error}</ErrorText> : "A carregar…"}</section>;
  const upd = (i: number, p: Partial<S["messages"]["templates"][number]>) => { setList(list.map((x, j) => (j === i ? { ...x, ...p } : x))); setSaved(false); };
  return (
    <section style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 15 }}>Mensagens rápidas</h2>
      <span style={{ fontSize: 13, color: c.muted }}>Campos automáticos: {"{saudacao}"} {"{decisor}"} {"{empresa}"} {"{op}"} {"{comercial}"} {"{telemovel}"}. Sem OP, a «(referência …)» desaparece sozinha.</span>
      {list.map((t, i) => (
        <div key={t.id} style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: `1px solid ${c.line}`, paddingTop: 10 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <input style={{ ...input, height: 34, flex: 1 }} value={t.label} onChange={(e) => upd(i, { label: e.target.value })} />
            <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={t.active} onChange={(e) => upd(i, { active: e.target.checked })} /> Ativo</label>
          </div>
          <textarea style={{ ...input, minHeight: 72, padding: "8px 10px", lineHeight: "20px", resize: "vertical" }} value={t.text} onChange={(e) => upd(i, { text: e.target.value })} />
        </div>
      ))}
      <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: `1px solid ${c.line}`, paddingTop: 10 }}>
        <b style={{ fontSize: 14 }}>Assinatura (WhatsApp e email)</b>
        <span style={{ fontSize: 12, color: c.muted }}>Campos: {"{comercial}"} {"{cargo}"} {"{telemovel}"} {"{email}"}. O cargo, o telemóvel e o email de cada pessoa preenchem-se em Equipa comercial → «assinatura».</span>
        <textarea style={{ ...input, minHeight: 110, padding: "8px 10px", lineHeight: "20px", resize: "vertical" }} value={signature} onChange={(e) => { setSignature(e.target.value); setSaved(false); }} />
      </div>
      <button style={{ ...btn, height: 32, fontSize: 13, alignSelf: "flex-start" }} onClick={() => { setList([...list, { id: `modelo_${Date.now().toString(36)}`, label: "Novo modelo", text: "Bom dia, {decisor}. Fala {comercial}, da BASECOM.", active: true }]); setSaved(false); }}>+ Acrescentar modelo</button>
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end" }}>
        <ErrorText>{error}</ErrorText>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado.</span>}
        <button style={btnDark} onClick={() => api.saveSetting("messages", { templates: list, signature }).then(() => setSaved(true)).catch((e) => setError(e.message))}>Guardar mensagens</button>
      </div>
    </section>
  );
}
