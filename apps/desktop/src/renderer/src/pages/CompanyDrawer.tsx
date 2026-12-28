import { OpField, opValid, SaleTypesPicker, typesToNumbers, type TypesDraft } from "./ClientWork";
import { CompanyTickets, NewTicket } from "./Tickets";
import { CompanySales } from "./Sales";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatPhone, orderPhones, saleTypesError } from "@basecom/shared";
import { api, type CompanyDetail, type Contact, type User } from "../api";
import { btn, btnDark, btnLink, c, card, Chip, ContactAction, CopyButton, ErrorText, euroTyping, parseEuroText, fmtDate, foundedAgo, fmtDateTime, fmtEur, input, nameCase, RowMenu, sectionLabel, segItem, segWrap } from "../ui";
import { StatusChips } from "./Companies";
import { QuickCall } from "./QuickCall";
import { DeleteDialog, KIND_LABEL, Modal, ReasonDialog, StatusChip, TransferDialog } from "./Wallet";
import { MessageDialog } from "./MessageDialog";
import { FieldMeetingDialog } from "./FieldMeeting";

type Tab = "resumo" | "contactos" | "historico" | "oportunidades" | "vendas" | "tickets";
const TABS: { id: Tab; label: string; later?: string }[] = [
  { id: "resumo", label: "Resumo" }, { id: "contactos", label: "Contactos" }, { id: "historico", label: "Histórico" },
  { id: "oportunidades", label: "Oportunidades" }, { id: "vendas", label: "Vendas" }, { id: "tickets", label: "Tickets" },
];
const PORTAL: Record<string, string> = { CLIENTE: "Cliente", "EX-CLIENTE": "Ex-cliente", PROSPECT: "Prospeto" };
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const fmtMonth = (ym: string) => { const [y, m] = ym.split("-"); return m ? `${MONTHS[Number(m) - 1]} ${y}` : ym; };
/** Famílias de produto (Lista Famílias NOS). */
const RGU_LABEL: [string, string][] = [["VM", "Voz Móvel"], ["DM", "Dados Móveis"], ["IM", "Internet Móvel"], ["VF", "Voz Fixa"], ["DF", "Dados Fixos"], ["IF", "Internet Fixa"], ["TV", "TV"], ["IT", "IT"], ["Alarmes", "Alarmes"]];

function Rgu({ rgu }: { rgu: Record<string, number> | null }) {
  if (!rgu) return <Row k="RGU" v="—" />;
  const total = Object.values(rgu).reduce((a, b) => a + b, 0);
  return (
    <div style={{ padding: "10px 0 2px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, marginBottom: 8 }}><span style={{ color: c.muted }}>RGU</span><span style={{ fontWeight: 600 }}>{total} no total</span></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
        {RGU_LABEL.map(([k, label]) => {
          const n = rgu[k] ?? 0;
          return (
            <div key={k} title={label} style={{ border: `1px solid ${c.line}`, borderRadius: 10, padding: "6px 8px", background: n ? c.brandSoft : "transparent", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6 }}>
              <span style={{ fontSize: 12, color: n ? c.ink : c.muted }}><b>{k}</b> {label !== k ? label : ""}</span>
              <span style={{ fontSize: 16, fontWeight: 800, fontVariantNumeric: "tabular-nums", color: n ? c.ink : c.muted }}>{n}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const NOTE_KIND: Record<string, string> = { call: "Chamada", feedback: "Feedback importado", campaign: "Campanha", note: "Nota", wallet: "Carteira", client_work: "Em cliente", message: "Mensagem" };

/** Ficha da empresa em gaveta (maqueta «Ficha»): abre por cima do ecrã atual; «Voltar» fecha. */
export function CompanyDrawer({ id, me, onClose }: { id: string; me: User; onClose: () => void }) {
  const [d, setD] = useState<CompanyDetail | null>(null);
  const [tab, setTab] = useState<Tab>("resumo");
  const [error, setError] = useState("");

  // Ligar pela app BASECOM do telemóvel (botão «Ligar» e números da ficha).
  const [oppsKey, setOppsKey] = useState(0);
  const [calling, setCalling] = useState<{ id: string; value: string } | null>(null);
  const [mobileFirstOn, setMobileFirstOn] = useState(true);
  useEffect(() => { api.catalogs().then((x) => setMobileFirstOn(x.catalogs.attempts.mobileFirst !== false)).catch(() => undefined); }, []);
  // 02 dez: com uma chamada aberta (barra em baixo), a ficha não fecha — senão perdia-se o registo da chamada.
  const callingRef = useRef(calling); callingRef.current = calling;
  const safeClose = () => { if (!callingRef.current) onClose(); };
  const [ticketsKey, setTicketsKey] = useState(0);
  const [dialog, setDialog] = useState<"transfer" | "kind" | "dnc" | "undnc" | "opp" | "delete" | "address" | "message" | "former" | "l2b" | "data" | "meeting" | "lead" | "ticket" | null>(null);
  const load = () => api.company(id).then(setD).catch((e) => setError(e.message));
  useEffect(() => { setD(null); setTab("resumo"); load(); }, [id]);
  const after = () => { setDialog(null); load(); };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") safeClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const co = d?.company;
  // Contacto principal: só contactos válidos (um incorreto sai logo e entra o seguinte).
  const phones = d?.contacts.filter((x) => x.kind === "phone" && x.status === "valid") ?? [];
  const emails = d?.contacts.filter((x) => x.kind === "email" && x.status === "valid") ?? [];
  // 02 dez: «Ligar» usa o primeiro telemóvel válido (regra «telemóveis primeiro»); sem telemóvel, o principal.
  const main = (mobileFirstOn ? orderPhones([...phones].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)), true)[0] : undefined) ?? phones.find((p) => p.isPrimary) ?? phones[0];
  const mainEmail = emails.find((p) => p.isPrimary) ?? emails[0];
  // Decisor principal: o indicado numa chamada («Mudar de decisor») tem prioridade sobre o da importação.
  const decisor = d?.contacts.find((x) => x.kind === "person" && x.isPrimary) ?? d?.contacts.find((x) => x.isPrimary && x.personName && x.status === "valid") ?? d?.contacts.find((x) => x.personName && x.status === "valid");
  const later = "Chega na Fase 3, com o Power Dialer e as oportunidades.";
  const canEdit = !!co && (me.role === "admin" || (!!co.ownerId && co.ownerId === me.id));
  // Contactos: também quem trabalha empresas sem carteira.
  const canEditContacts = canEdit || (!!co && !co.ownerId);
  // 10 dez: dados da empresa e serviços NOS — o Administrador em todas; o comercial nas da sua carteira.
  const canEditData = !!co && (me.role === "admin" || co.ownerId === me.id);
  const needsKind = !!co && co.accountType === "client" && !co.ownerId && !co.walletKindConfirmed;

  return (
    <div role="dialog" aria-modal="true" aria-label={co?.name ?? "Ficha da empresa"} style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex" }}>
      <div onClick={safeClose} style={{ flex: 1, background: "rgba(0,0,0,0.28)" }} />
      {/* Design v2 (maqueta «Ficha da empresa»): painel lateral branco que entra pela direita. */}
      <aside className="bc-drawer" style={{ width: "min(1040px, 74vw)", background: c.card, boxShadow: c.shadow, overflow: "auto", padding: "26px 40px 32px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button onClick={safeClose} disabled={!!calling} title={calling ? "Termine primeiro a chamada" : undefined} style={{ ...btnLink, fontSize: 15 }}>‹ Voltar</button>
          <button onClick={safeClose} disabled={!!calling} aria-label="Fechar" style={{ width: 32, height: 32, borderRadius: 999, border: 0, background: c.fill, color: c.muted, cursor: "pointer", fontSize: 15 }}>✕</button>
        </div>
        <ErrorText>{error}</ErrorText>
        {!co ? <p style={{ color: c.muted }}>A carregar…</p> : (
          <>
            <header style={{ display: "flex", gap: 18, alignItems: "center" }}>
              <span aria-hidden="true" style={{ width: 64, height: 64, flex: "0 0 64px", borderRadius: 18, background: c.fill, color: c.muted, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                <svg width="28" height="28" viewBox="0 0 24 24" style={{ fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" }}><path d="M4 21V4h9v17M13 9h7v12M2 21h20M7 8h3M7 12h3M7 16h3M16 13h1M16 17h1" /></svg>
              </span>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                <h1 style={{ margin: 0, fontSize: 32, lineHeight: "37px", fontWeight: 800, letterSpacing: "-0.8px" }}>{nameCase(co.name)}</h1>
                <span style={{ fontSize: 15, color: c.muted, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>NIF {co.nif} <CopyButton text={co.nif} /> · {co.municipality ?? co.locality ?? "—"} · {co.owner ? `carteira de ${co.owner}` : "sem carteira"}</span>
              </div>
            </header>
            <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <Chip>{co.accountType === "client" ? `Cliente NOS${co.walletKind ? ` · ${co.walletKind}` : ""}` : co.portalStatus?.toUpperCase() === "EX-CLIENTE" ? "Ex-cliente NOS" : "NN · Prospeto"}</Chip>
              <StatusChips r={co} />
              {co.sector && <Chip>{co.sector}</Chip>}
              {co.district && <Chip>{co.district}</Chip>}
            </span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {main ? <button style={{ ...btnDark, height: 40, fontSize: 15 }} title="Liga pelo telemóvel BASECOM e regista o resultado" onClick={() => setCalling(main)}>Ligar {formatPhone(main.value)}</button>
                : <button style={{ ...btnDark, height: 40 }} disabled>Ligar</button>}
              <button style={{ ...btn, height: 40, fontSize: 15 }} onClick={() => setDialog("opp")}>+ Nova oportunidade</button>
              <button style={{ ...btn, height: 40, fontSize: 15 }} onClick={() => setDialog("message")}>Mensagem</button>
              <button style={{ ...btn, height: 40, fontSize: 15 }} title="Reunião ou pedido para ligar, na Agenda do Gestor Comercial" onClick={() => setDialog("meeting")}>Agendar reunião</button>
              {/* 07/12/2026: cliente da carteira de um colega — dá tratamento e, se for preciso, submete ao Chefe de Equipa. */}
              {me.role === "sales" && co.ownerId && co.ownerId !== me.id && <button style={{ ...btn, height: 40, fontSize: 15 }} title={`Empresa da carteira de ${co.owner ?? "outro comercial"}`} onClick={() => setDialog("lead")}>Submeter ao Chefe de Equipa</button>}
              <button style={{ ...btn, height: 40, fontSize: 15 }} onClick={() => setDialog("ticket")}>Novo ticket</button>
              <RowMenu label={co.name} items={[
                ...(me.role === "admin" ? [["Transferir carteira", () => setDialog("transfer")] as [string, () => void]] : []),
                ...(co.ownerId && (me.role === "admin" || co.ownerId === me.id) ? [[`Mudar para ${co.walletKind === "NC" ? "FC" : "NC"}`, () => setDialog("kind")] as [string, () => void]] : []),
                // 18 nov: a base pode estar desatualizada — qualquer perfil passa um cliente a ex-cliente, com justificação.
                ...(co.accountType === "client" ? [["Passar a ex-cliente", () => setDialog("former")] as [string, () => void]] : []),
                ...(!co.doNotContact ? [["Marcar «Não contactar»", () => setDialog("dnc")] as [string, () => void]] : []),
                ...(co.doNotContact && me.role === "admin" ? [["Retirar «Não contactar»", () => setDialog("undnc")] as [string, () => void]] : []),
                ...(me.role === "admin" ? [["-", () => undefined], ["Apagar empresa", () => setDialog("delete")]] as [string, () => void][] : []),
              ]} />
            </div>
            {dialog === "address" && <AddressDialog co={co} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
            {dialog === "delete" && <DeleteDialog ids={[co.id]} label={co.name} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onClose(); }} />}
            {calling && <QuickCall company={{ id: co.id, name: co.name, nif: co.nif, walletKind: co.walletKind }} contact={calling} needsKind={co.accountType === "client" && !co.ownerId && !co.walletKindConfirmed}
              onClose={() => setCalling(null)} onSaved={() => { setCalling(null); setTab("historico"); load(); }} />}
            {dialog === "lead" && <SubmitToLead companyId={co.id} owner={co.owner} onClose={() => setDialog(null)} onDone={load} />}
            {dialog === "meeting" && <FieldMeetingDialog companyId={co.id} company={nameCase(co.name)} phone={main ? formatPhone(main.value) : undefined} onClose={() => setDialog(null)} onDone={load} />}
            {dialog === "message" && <MessageDialog companyId={co.id} me={me} onClose={() => setDialog(null)} onSent={load} />}
            {dialog === "ticket" && <NewTicket company={{ id: co.id, name: co.name, nif: co.nif }} onClose={() => setDialog(null)} onDone={() => { setDialog(null); setTab("tickets"); setTicketsKey((k) => k + 1); }} />}
            {dialog === "opp" && <NewOpportunity companyId={co.id} walletKind={co.accountType === "client" && co.walletKind === "FC" ? "FC" : "NC"} onClose={() => setDialog(null)} onDone={() => { setDialog(null); setTab("oportunidades"); setOppsKey((k) => k + 1); load(); }} />}
            {dialog === "transfer" && <TransferDialog companyIds={[co.id]} label={co.name} onClose={() => setDialog(null)} onDone={after} />}
            {dialog === "kind" && <ReasonDialog title={`Mudar a carteira para ${co.walletKind === "NC" ? "FC" : "NC"}`} confirm="Confirmar"
              text={co.walletKind === "NC" ? "Em FC, a empresa conta 50 % em tudo (pontos, valor concluído). Só por alteração manual." : "Volta a contar 100 %."}
              onClose={() => setDialog(null)} onConfirm={async (r) => { await api.setWalletKind(co.id, co.walletKind === "NC" ? "FC" : "NC", r); after(); }} />}
            {dialog === "former" && <ReasonDialog title="Passar a ex-cliente" confirm="Passar a ex-cliente"
              text="Deixa de ser cliente NOS: perde a carteira (NC/FC), sai das campanhas de clientes atuais e entra nas de ex-clientes. As importações não voltam atrás. Indique o motivo."
              onClose={() => setDialog(null)} onConfirm={async (r) => { await api.formerClient(co.id, r); after(); }} />}
            {dialog === "l2b" && <L2BDialog co={co} onClose={() => setDialog(null)} onDone={after} />}
            {dialog === "data" && <DataDialog co={co} onClose={() => setDialog(null)} onDone={after} />}
            {dialog === "dnc" && <ReasonDialog title="Marcar «Não contactar»" danger confirm="Marcar" text="Oposição ao contacto (RGPD). A empresa sai das campanhas e nenhuma importação a reativa. Só o Administrador pode retirar."
              onClose={() => setDialog(null)} onConfirm={async (r) => { await api.setDoNotContact(co.id, true, r); after(); }} />}
            {dialog === "undnc" && <ReasonDialog title="Retirar «Não contactar»" confirm="Retirar" text="Use só com prova de que a oposição foi retirada (fica em auditoria)."
              onClose={() => setDialog(null)} onConfirm={async (r) => { await api.setDoNotContact(co.id, false, r); after(); }} />}
            {needsKind && (
              <div role="note" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "10px 14px", borderRadius: 10, background: c.warnSoft, color: c.warn, fontSize: 14 }}>
                <b>Cliente NOS sem NC/FC. Identifique:</b>
                {(["NC", "FC"] as const).map((k) => <button key={k} style={{ ...small, minWidth: 56 }} onClick={() => api.identifyKind(co.id, k).then(load).catch((e) => setError(e.message))}>{k}</button>)}
                <button style={{ ...small, minWidth: 56 }} title="Já não é cliente NOS: passa a ex-cliente" onClick={() => setDialog("former")}>NN</button>
                <span style={{ fontSize: 12 }}>Fica registado; depois só muda por alteração manual com justificação.</span>
              </div>
            )}
            {co.needsReview && <Notice tone="warn">{co.needsReview}</Notice>}
            {co.doNotContact && <Notice tone="bad">Empresa marcada «Não contactar» (RGPD). Não entra em campanhas e nenhuma importação a reativa.</Notice>}
            {co.doNotEmail && <Notice tone="bad">Não contactar por email: a empresa pediu para sair dos emails. Pode continuar a ligar-lhe.</Notice>}
            {co.dissatisfiedUntil && co.dissatisfiedUntil >= new Date().toISOString().slice(0, 10) && (
              <Notice tone="bad">Insatisfeito NOS até {fmtDate(co.dissatisfiedUntil)}: fora de todas as campanhas até essa data.{me.role === "admin" && <> <button style={{ ...small, height: 26, marginLeft: 8 }} onClick={() => api.liftDissatisfied(co.id).then(load).catch((e) => setError(e.message))}>Retirar antes do prazo</button></>}</Notice>
            )}

            <nav role="tablist" style={{ ...segWrap, alignSelf: "flex-start", maxWidth: "100%", overflowX: "auto", flexShrink: 0 }}>
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} title={t.later ? `Chega no ${t.later}` : undefined}
                  style={{ ...segItem(tab === t.id), cursor: "pointer", color: t.later && tab !== t.id ? c.muted : c.ink }}>{t.label}</button>
              ))}
            </nav>

            {tab === "resumo" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <Card title="Empresa" action={canEditData ? <button style={{ ...btnLink, fontSize: 14 }} onClick={() => setDialog("data")}>Editar</button> : undefined}>
                  <Row k="Tipo de conta" v={co.accountType === "client" ? "Cliente NOS" : "Prospeto (NN)"} />
                  <Row k="Data de constituição" v={co.foundedOn ? `${fmtDate(co.foundedOn)} · ${foundedAgo(co.foundedOn)}` : "—"} />
                  <Row k="Setor" v={co.sector ?? "—"} />
                  <Row k="Dimensão" v={[co.size, co.employeesBand && `${co.employeesBand} colaboradores`].filter(Boolean).join(" · ") || "—"} />
                  <Row k="Faturação anual" v={co.annualRevenue ? fmtEur(co.annualRevenue) : "—"} />
                  <Row k="Potencial de localizações" v={co.locationsPotential ?? "—"} />
                  <Row k="Grupo económico" v={co.economicGroup ?? "—"} />
                  {co.lastSourceYear && <Row k="Última atualização da informação" v={String(co.lastSourceYear)} />}
                </Card>
                <Card title="Contacto principal" action={canEditContacts ? <button style={{ ...btnLink, fontSize: 14 }} onClick={() => setDialog("address")}>Editar</button> : undefined}>
                  <Row k="Decisor" v={decisor?.personName ? `${decisor.salutation ? decisor.salutation + " " : ""}${decisor.personName}` : "—"} />
                  <Row k="Telefone" v={main ? <><ContactAction kind="phone" value={main.value} label={formatPhone(main.value)} onCall={() => setCalling(main)} /> · {main.phoneType === "mobile" ? "Móvel" : "Fixo"}</> : "—"} />
                  <Row k="Email" v={mainEmail ? <ContactAction kind="email" value={mainEmail.value} label={mainEmail.value} /> : "—"} />
                  <Row k="Morada" v={co.address ?? "—"} />
                  <Row k="Código postal" v={[co.postalCode, co.locality].filter(Boolean).join(" ") || "—"} />
                  <Row k="Concelho · Distrito" v={[co.municipality, co.district].filter(Boolean).join(" · ") || "—"} />
                  {co.addressEditedAt && <span style={{ fontSize: 11, color: c.muted }}>Morada editada no CRM a {fmtDate(co.addressEditedAt)}: as importações não a alteram.</span>}
                </Card>
                <Card title="Serviços NOS" action={canEditData ? <button style={{ ...btnLink, fontSize: 14 }} onClick={() => setDialog("data")}>Editar</button> : undefined}>
                  <Row k="Operadora atual" v={co.operator ?? "—"} />
                  <Row k="Valor L2B" v={<span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>{co.l2bMonthly ? `${fmtEur(co.l2bMonthly)}/mês` : "—"}{co.l2bEditedAt && <Chip>corrigido no CRM</Chip>}<button title="Corrigir o L2B e os meses de permanência" onClick={() => setDialog("l2b")} style={{ border: 0, background: "none", cursor: "pointer", color: c.muted, fontSize: 13, padding: 0 }}>✎</button></span>} />
                  <Row k="Fim de fidelização" v={fmtDate(co.loyaltyEnd)} />
                  <Row k="Meses de permanência" v={co.loyaltyMonths != null ? String(co.loyaltyMonths) : "—"} />
                  <Row k="Produto · Tecnologia" v={[co.product, co.technology].filter(Boolean).join(" · ") || "—"} />
                  <Rgu rgu={co.rgu} />
                </Card>
                <Card title="Portal NOS">
                  <Row k="Estado no portal" v={co.portalStatus ? <Chip tone={co.portalStatus === "CLIENTE" ? "ok" : co.portalStatus === "EX-CLIENTE" ? "warn" : "neutral"}>{PORTAL[co.portalStatus] ?? co.portalStatus}</Chip> : "—"} />
                  <Row k="Saída da NOS" v={co.nosExitMonth ? fmtMonth(co.nosExitMonth) : "—"} />
                  <Nbo value={co.nboCampaign} />
                  <TagsRow id={co.id} tags={co.tags ?? []} canEdit={me.role === "admin"} onSaved={load} />
                </Card>
                <div style={{ gridColumn: "1 / -1" }}><Contacts d={d!} canEdit={canEditContacts} onChange={load} onCall={setCalling} /></div>
                <div style={{ gridColumn: "1 / -1" }}><History d={d!} limit={5} onMore={() => setTab("historico")} /></div>
              </div>
            )}
            {tab === "contactos" && <Contacts d={d!} canEdit={canEditContacts} onChange={load} onCall={setCalling} />}
            {tab === "oportunidades" && <CompanyOpps key={oppsKey} id={co.id} onNew={() => setDialog("opp")} />}
            {tab === "vendas" && <CompanySales companyId={co.id} />}
            {tab === "tickets" && <CompanyTickets key={ticketsKey} companyId={co.id} onNew={() => setDialog("ticket")} />}
            {tab === "historico" && <><WalletHistory d={d!} /><History d={d!} /></>}
            {TABS.find((t) => t.id === tab)?.later && (
              <section style={{ ...card, padding: 32, textAlign: "center", color: c.muted }}>Chega no {TABS.find((t) => t.id === tab)!.later}, tal como nas maquetas aprovadas.</section>
            )}
          </>
        )}
      </aside>
    </div>
  );
}

function Notice({ tone, children }: { tone: "warn" | "bad"; children: ReactNode }) {
  return <p role="note" style={{ margin: 0, padding: "10px 14px", borderRadius: 10, fontSize: 13, background: tone === "bad" ? c.dangerSoft : c.warnSoft, color: tone === "bad" ? c.danger : c.warn }}>{children}</p>;
}

function Card({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    // Guia v2: rótulo da secção por fora e lista agrupada num cartão cinzento.
    <section style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 4px" }}>
        <h2 style={{ margin: 0, ...sectionLabel, fontSize: 15 }}>{title}</h2>
        {action}
      </div>
      <div className="glist" style={{ ...card, padding: "4px 22px" }}>{children}</div>
    </section>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grow" style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "12px 0", fontSize: 14.5 }}>
      <span style={{ color: c.muted }}>{k}</span><span style={{ textAlign: "right", fontWeight: 600 }}>{v}</span>
    </div>
  );
}

const small = { ...btn, height: 30, fontSize: 12 };
const link = { color: c.ink, textDecoration: "underline", textDecorationColor: c.brand, textUnderlineOffset: 3, fontWeight: 600 } as const;

function WalletHistory({ d }: { d: CompanyDetail }) {
  if (!d.wallet.length) return null;
  return (
    <Card title="Histórico de carteira">
      {d.wallet.map((w) => (
        <div key={w.id} style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "9px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
          <span><b>{KIND_LABEL[w.kind] ?? w.kind}</b> → {w.toOwner ?? "sem carteira"} <span style={{ color: c.muted }}>· {w.reason}</span></span>
          <span style={{ display: "flex", gap: 8, alignItems: "center", whiteSpace: "nowrap" }}><span style={{ color: c.muted }}>desde {fmtDate(w.effectiveFrom)}</span><StatusChip s={w.status} /></span>
        </div>
      ))}
    </Card>
  );
}

function Contacts({ d, canEdit, onChange, onCall }: { d: CompanyDetail; canEdit: boolean; onChange: () => void; onCall: (x: Contact) => void }) {
  const [adding, setAdding] = useState(false);
  const [showBad, setShowBad] = useState(false);
  const good = d.contacts.filter((x) => x.status !== "incorrect");
  const bad = d.contacts.filter((x) => x.status === "incorrect");
  const [editing, setEditing] = useState<string | null>(null);
  const [nm, setNm] = useState({ sal: "", name: "" });
  const row = (x: Contact) => (
    <div key={x.id} style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto auto", gap: 16, alignItems: "center", padding: "9px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
      {editing === x.id ? (
        <span style={{ display: "flex", gap: 6 }}>
          <select style={{ ...input, height: 30, width: 76 }} value={nm.sal} onChange={(e) => setNm({ ...nm, sal: e.target.value })}><option value="">—</option><option>Sr.</option><option>Srª</option><option>Dr.</option><option>Drª</option><option>Eng.</option><option>Engª</option></select>
          <input style={{ ...input, height: 30, flex: 1 }} autoFocus value={nm.name} onChange={(e) => setNm({ ...nm, name: e.target.value })} />
          <button style={{ ...small, height: 30 }} onClick={() => api.editContact(x.id, { personName: nm.name || null, salutation: nm.sal || null }).then(() => { setEditing(null); onChange(); })}>Guardar</button>
        </span>
      ) : (
        <span style={{ fontWeight: x.isPrimary ? 600 : 400, display: "flex", gap: 6, alignItems: "center" }}>
          {x.personName ? `${x.salutation ? x.salutation + " " : ""}${x.personName}` : <span style={{ color: c.muted }}>Contacto da empresa</span>}
          {canEdit && <button title="Editar o nome" onClick={() => { setEditing(x.id); setNm({ sal: x.salutation ?? "", name: x.personName ?? "" }); }} style={{ border: 0, background: "none", cursor: "pointer", color: c.muted, fontSize: 13, padding: 0 }}>✎</button>}
        </span>
      )}
      <span style={{ textDecoration: x.status === "incorrect" ? "line-through" : "none" }}>
        {x.kind === "phone" ? <>{x.status === "incorrect" ? formatPhone(x.value) : <ContactAction kind="phone" value={x.value} label={formatPhone(x.value)} onCall={() => onCall(x)} />} · {x.phoneType === "mobile" ? "Móvel" : x.phoneType === "landline" ? "Fixo" : "Outro"}</>
          : x.kind === "person" ? <span style={{ color: c.muted }}>Sem telefone nem email</span>
          : x.status === "incorrect" ? x.value : <ContactAction kind="email" value={x.value} label={x.value} />}
        {x.isPrimary && x.status !== "incorrect" && " · principal"}
      </span>
      {x.kind === "person" ? <Chip tone={x.isPrimary ? "brand" : "neutral"}>{x.isPrimary ? "Decisor principal" : "2.º decisor"}</Chip> : x.status === "incorrect" ? <Chip tone="bad">Incorreto</Chip> : x.status === "exhausted" ? <Chip tone="warn">{x.statusNote ?? "Em quarentena"}</Chip> : <Chip tone="ok">Válido</Chip>}
      {canEdit && x.kind !== "person" ? <button style={{ ...small, height: 26 }} onClick={() => api.setContactStatus(x.id, x.status === "incorrect" ? "valid" : "incorrect").then(onChange)}>{x.status === "incorrect" ? "Marcar válido" : "Marcar incorreto"}</button> : <span />}
    </div>
  );
  return (
    <section style={{ ...card, padding: "16px 18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <h2 style={{ margin: 0, fontSize: 13, lineHeight: "16px", fontWeight: 700, color: c.muted }}>Contactos</h2>
        {canEdit && !adding && <button style={small} onClick={() => setAdding(true)}>+ Acrescentar contacto</button>}
      </div>
      {d.company.contactsLockedAt && <p style={{ margin: "0 0 6px", fontSize: 12, color: c.muted }}>Contactos confirmados no CRM (editados ou já atendidos): as importações não os alteram.</p>}
      {adding && <AddContact companyId={d.company.id} onClose={() => setAdding(false)} onDone={() => { setAdding(false); onChange(); }} />}
      {good.length === 0 && <p style={{ fontSize: 14, color: c.muted }}>Sem contactos válidos.</p>}
      {/* 10 dez: um cartão por pessoa — nome, telefones e emails juntos. */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 10 }}>
        {people(good).map((g) => (
          <div key={g.key} style={{ background: c.card, borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8, boxShadow: "0 1px 2px rgba(0,0,0,.06)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {editing === g.key ? (
                <span style={{ display: "flex", gap: 6, flex: 1 }}>
                  <select style={{ ...input, height: 30, width: 76 }} value={nm.sal} onChange={(e) => setNm({ ...nm, sal: e.target.value })}><option value="">—</option><option>Sr.</option><option>Srª</option><option>Dr.</option><option>Drª</option><option>Eng.</option><option>Engª</option></select>
                  <input style={{ ...input, height: 30, flex: 1, minWidth: 0 }} autoFocus value={nm.name} onChange={(e) => setNm({ ...nm, name: e.target.value })} />
                  <button style={{ ...small, height: 30 }} onClick={() => Promise.all(g.items.map((x) => api.editContact(x.id, { personName: nm.name || null, salutation: nm.sal || null }))).then(() => { setEditing(null); onChange(); })}>Guardar</button>
                </span>
              ) : (
                <>
                  <b style={{ fontSize: 15, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{g.name ?? <span style={{ color: c.muted, fontWeight: 600 }}>Contacto da empresa</span>}</b>
                  {g.decisor && <Chip tone={g.decisor === "Decisor principal" ? "brand" : "neutral"}>{g.decisor}</Chip>}
                  {canEdit && <button title="Editar o nome" onClick={() => { setEditing(g.key); setNm({ sal: g.items[0]!.salutation ?? "", name: g.items[0]!.personName ?? "" }); }} style={{ border: 0, background: "none", cursor: "pointer", color: c.muted, fontSize: 13, padding: 0 }}>✎</button>}
                </>
              )}
            </div>
            {g.items.filter((x) => x.kind !== "person").sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "phone" ? -1 : 1)).map((x) => (
              <div key={x.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, flexWrap: "wrap" }}>
                <span style={{ color: c.muted, width: 52, fontSize: 12.5 }}>{x.kind === "phone" ? (x.phoneType === "mobile" ? "Móvel" : x.phoneType === "landline" ? "Fixo" : "Telefone") : "Email"}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {x.kind === "phone" ? <ContactAction kind="phone" value={x.value} label={formatPhone(x.value)} onCall={() => onCall(x)} /> : <ContactAction kind="email" value={x.value} label={x.value} />}
                  {x.isPrimary && <span style={{ color: c.muted }}> · principal</span>}
                </span>
                {x.status === "exhausted" && <Chip tone="warn">{x.statusNote ?? "Em quarentena"}</Chip>}
                {canEdit && <button title="Marcar incorreto" style={{ border: 0, background: "none", padding: "2px 4px", cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, color: c.muted, textDecoration: "underline" }} onClick={() => api.setContactStatus(x.id, "incorrect").then(onChange)}>Incorreto</button>}
              </div>
            ))}
            {g.items.every((x) => x.kind === "person") && <span style={{ fontSize: 13, color: c.muted }}>Sem telefone nem email</span>}
          </div>
        ))}
      </div>
      {bad.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <button style={{ border: 0, background: "none", padding: 0, cursor: "pointer", fontSize: 13, color: c.muted }} onClick={() => setShowBad(!showBad)}>{showBad ? "▾" : "▸"} Incorretos ({bad.length})</button>
          {showBad && bad.map(row)}
        </div>
      )}
    </section>
  );
}

/** Junta os contactos por pessoa (nome sem diferença de maiúsculas); sem nome = «Contacto da empresa». Decisores primeiro. */
function people(list: Contact[]) {
  const by = new Map<string, { key: string; name: string | null; decisor: string | null; items: Contact[] }>();
  for (const x of list) {
    const key = x.personName?.trim().toLowerCase() || "__empresa";
    const g = by.get(key) ?? { key, name: x.personName ? `${x.salutation ? x.salutation + " " : ""}${x.personName}` : null, decisor: null, items: [] };
    if (x.kind === "person") g.decisor = x.isPrimary ? "Decisor principal" : g.decisor ?? "2.º decisor";
    if (!g.name && x.personName) g.name = x.personName;
    g.items.push(x); by.set(key, g);
  }
  const rank = (g: { decisor: string | null; name: string | null }) => (g.decisor === "Decisor principal" ? 0 : g.decisor ? 1 : g.name ? 2 : 3);
  return [...by.values()].sort((a, b) => rank(a) - rank(b));
}

function AddContact({ companyId, onClose, onDone }: { companyId: string; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<"phone" | "email">("phone");
  const [value, setValue] = useState("");
  const [salutation, setSalutation] = useState("");
  const [personName, setPersonName] = useState("");
  const [primary, setPrimary] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true); setErr("");
    api.addContact(companyId, { kind, value, personName: personName || undefined, salutation: salutation || undefined, primary }).then(onDone).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  };
  const f = { ...input, height: 34 };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, margin: "6px 0 10px", border: `1px solid ${c.line}`, borderRadius: 12, background: c.surface }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <select style={{ ...f, width: 120 }} value={kind} onChange={(e) => setKind(e.target.value as "phone" | "email")}><option value="phone">Telefone</option><option value="email">Email</option></select>
        <input style={{ ...f, width: 220 }} autoFocus placeholder={kind === "phone" ? "912 345 678" : "nome@empresa.pt"} value={value} onChange={(e) => setValue(e.target.value)} />
        <select style={{ ...f, width: 90 }} value={salutation} onChange={(e) => setSalutation(e.target.value)}><option value="">—</option><option>Sr.</option><option>Srª</option><option>Dr.</option><option>Drª</option><option>Eng.</option><option>Engª</option></select>
        <input style={{ ...f, width: 220 }} placeholder="Nome da pessoa (opcional)" value={personName} onChange={(e) => setPersonName(e.target.value)} />
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={primary} onChange={(e) => setPrimary(e.target.checked)} /> Principal</label>
      </div>
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", gap: 8 }}>
        <button style={small} onClick={onClose}>Cancelar</button>
        <button style={{ ...btnDark, height: 30, fontSize: 12 }} disabled={busy || value.trim().length < 3} onClick={save}>Guardar contacto</button>
      </div>
    </div>
  );
}

/** Campanha NBO da NOS: «SOMA | Adicionar fixo — oferta 1 | oferta 2 …» mostrada organizada. */
function Nbo({ value }: { value: string | null }) {
  if (!value) return <Row k="Campanha NBO" v="—" />;
  const [head, rest] = value.includes(" — ") ? [value.slice(0, value.indexOf(" — ")), value.slice(value.indexOf(" — ") + 3)] : ["", value];
  const [campaign, ...type] = head.split("|").map((x) => x.trim());
  const offers = rest.split("|").map((x) => x.trim()).filter(Boolean);
  return (
    <div style={{ padding: "8px 0", fontSize: 14 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
        <span style={{ color: c.muted }}>Campanha NBO</span>
        {campaign && <Chip tone="brand">{campaign}</Chip>}
        {type.length > 0 && <Chip>{type.join(" · ")}</Chip>}
      </div>
      <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
        {offers.map((o, i) => <li key={i} style={{ lineHeight: "20px" }}>{o}</li>)}
      </ol>
    </div>
  );
}

function History({ d, limit, onMore }: { d: CompanyDetail; limit?: number; onMore?: () => void }) {
  const items = limit ? d.notes.slice(0, limit) : d.notes;
  return (
    <Card title="Histórico">
      {d.notes.length === 0 && <p style={{ fontSize: 14, color: c.muted }}>Sem histórico.</p>}
      {items.map((n) => (
        <div key={n.id} style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "9px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
          <span><b>{n.text}</b>{n.phone && <b> · {formatPhone(n.phone)}</b>} <span style={{ color: c.muted }}>· {NOTE_KIND[n.kind] ?? n.kind}{n.batchId ? " (base antiga)" : n.user ? ` · ${n.user}` : ""}</span></span>
          <span style={{ color: c.muted, whiteSpace: "nowrap" }}>{n.batchId ? `importado ${fmtDate(n.at)}` : fmtDateTime(n.at)}</span>
        </div>
      ))}
      {limit && d.notes.length > limit && <button style={{ ...btn, height: 30, marginTop: 10 }} onClick={onMore}>Ver todo o histórico ({d.notes.length})</button>}
    </Card>
  );
}

function CompanyOpps({ id, onNew }: { id: string; onNew: () => void }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.companyOpportunities>> | null>(null);
  useEffect(() => { api.companyOpportunities(id).then(setRows).catch(() => setRows([])); }, [id]);
  return (
    <Card title="Oportunidades" action={<button style={{ ...small, height: 26 }} onClick={onNew}>+ Nova oportunidade</button>}>
      {rows?.length === 0 && <p style={{ fontSize: 14, color: c.muted }}>Sem oportunidades. Crie com «Nova oportunidade» ou pelo resultado «Proposta» de uma chamada.</p>}
      {rows?.map((o) => (
        <div key={o.id} style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "9px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
          <span><Chip tone={o.stage === "won" ? "ok" : o.stage === "lost" ? "bad" : "brand"}>{o.stageLabel}</Chip> <span style={{ color: c.muted }}>{o.services ?? ""}</span></span>
          <span style={{ color: c.muted }}>criada {fmtDate(o.createdAt)}{o.closedAt ? ` · fechada ${fmtDate(o.closedAt)}` : ` · última atividade ${fmtDate(o.lastActivityAt)}`}</span>
        </div>
      ))}
    </Card>
  );
}

function NewOpportunity({ companyId, walletKind, onClose, onDone }: { companyId: string; walletKind: "NC" | "FC"; onClose: () => void; onDone: () => void }) {
  const [stage, setStage] = useState("interest");
  // 16/12/2026 (Leonardo): o valor é obrigatório (tipo de venda e €/mês, como na Proposta).
  const [types, setTypes] = useState<TypesDraft>({});
  const saleTypes = typesToNumbers(types);
  const typesErr = saleTypesError(saleTypes);
  const [services, setServices] = useState("");
  const [op, setOp] = useState("");
  const [err, setErr] = useState("");
  const stages = [["interest", "Interesse"], ["survey", "Levantamento"], ["proposal", "Proposta enviada"], ["negotiation", "Em negociação"], ["documents", "Aguarda docs"]];
  return (
    <Modal title="Nova oportunidade" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{stages.map(([id, l]) => <button key={id} onClick={() => setStage(id!)} style={{ ...btn, height: 32, fontSize: 13, background: stage === id ? c.ink : c.card, color: stage === id ? c.onInk : c.ink }}>{l}</button>)}</div>
        <OpField value={op} onChange={setOp} />
        <SaleTypesPicker types={types} setTypes={setTypes} walletKind={walletKind} />
        {typesErr && <span style={{ fontSize: 12, color: c.muted }}>Obrigatório: {typesErr}</span>}
        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>Serviços<input style={input} value={services} onChange={(e) => setServices(e.target.value)} placeholder="Ex.: 4 linhas móveis + internet fixa" /></label>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} disabled={!opValid(op) || !!typesErr} title={typesErr ?? undefined} onClick={() => api.createOpportunity({ companyId, stage, services: services || undefined, nosOp: op.trim(), saleTypes }).then(onDone).catch((e) => setErr(e.message))}>Criar</button>
        </div>
      </div>
    </Modal>
  );
}

/** Editar a morada (o CRM passa a mandar nela: as importações deixam de a alterar). */
function AddressDialog({ co, onClose, onDone }: { co: CompanyDetail["company"]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ address: co.address ?? "", postalCode: co.postalCode ?? "", locality: co.locality ?? "", municipality: co.municipality ?? "", district: co.district ?? "" });
  const [err, setErr] = useState("");
  const field = (k: keyof typeof f, label: string, ph = "") => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>{label}<input style={input} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );
  return (
    <Modal title="Editar morada" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {field("address", "Morada", "Rua, número, andar")}
        <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 10 }}>{field("postalCode", "Código postal", "4000-123")}{field("locality", "Localidade")}</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>{field("municipality", "Concelho")}{field("district", "Distrito")}</div>
        <span style={{ fontSize: 12, color: c.muted }}>Fica no histórico (antes → depois). A partir daqui, as importações não alteram a morada desta empresa.</span>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Voltar</button>
          <button style={btnDark} onClick={() => api.editAddress(co.id, f).then(onDone).catch((e) => setErr(e.message))}>Guardar</button>
        </div>
      </div>
    </Modal>
  );
}

/** 10 dez: editar os dados da empresa e dos serviços NOS (Administrador em todas; comercial nas da sua carteira). */
function DataDialog({ co, onClose, onDone }: { co: CompanyDetail["company"]; onClose: () => void; onDone: () => void }) {
  const eur = (v: string | number | null | undefined) => (v == null || v === "" ? "" : String(Number(v)).replace(".", ","));
  const [f, setF] = useState({
    accountType: co.accountType as "client" | "prospect", walletKind: (co.walletKindConfirmed || co.accountType !== "client" ? co.walletKind : "") as "NC" | "FC" | "",
    foundedOn: co.foundedOn ?? "", sector: co.sector ?? "", size: co.size ?? "", annualRevenue: eur(co.annualRevenue), locationsPotential: co.locationsPotential ?? "",
    economicGroup: co.economicGroup ?? "", operator: co.operator ?? "", loyaltyEnd: co.loyaltyEnd ?? "", product: co.product ?? "", technology: co.technology ?? "",
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const field = (k: keyof typeof f, label: string, type = "text") => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>{label}
      <input style={input} type={type} inputMode={k === "annualRevenue" ? "decimal" : undefined} value={f[k]} onChange={(e) => set(k, k === "annualRevenue" ? euroTyping(e.target.value) : e.target.value)} /></label>
  );
  const needKind = f.accountType === "client" && !f.walletKind;
  const save = () => {
    const rev = f.annualRevenue.trim() === "" ? null : parseEuroText(f.annualRevenue);
    if (rev != null && Number.isNaN(rev)) { setErr("Faturação anual inválida."); return; }
    const b: Record<string, unknown> = { accountType: f.accountType, ...(f.accountType === "client" && f.walletKind ? { walletKind: f.walletKind } : {}), annualRevenue: rev,
      foundedOn: f.foundedOn || null, loyaltyEnd: f.loyaltyEnd || null };
    for (const k of ["sector", "size", "locationsPotential", "economicGroup", "operator", "product", "technology"] as const) b[k] = f[k].trim() || null;
    setBusy(true); api.editCompanyData(co.id, b).then(onDone).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  };
  const seg = (on: boolean) => ({ ...segItem, border: 0, cursor: "pointer", fontFamily: "inherit", ...(on ? { background: c.card, fontWeight: 700, boxShadow: "0 1px 2px rgba(0,0,0,.08)" } : {}) });
  return (
    <Modal title="Editar dados da empresa" onClose={onClose} width={620}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>Tipo de conta
            <div style={segWrap}>
              <button style={seg(f.accountType === "prospect")} onClick={() => set("accountType", "prospect")}>Prospeto (NN)</button>
              <button style={seg(f.accountType === "client")} onClick={() => set("accountType", "client")}>Cliente NOS</button>
            </div></div>
          {f.accountType === "client" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>Carteira
              <div style={segWrap}>{(["NC", "FC"] as const).map((k) => <button key={k} style={seg(f.walletKind === k)} onClick={() => set("walletKind", k)}>{k}</button>)}</div></div>
          )}
        </div>
        {f.accountType === "client" && f.walletKind === "FC" && <span style={{ fontSize: 12, color: c.muted }}>Em FC, a empresa conta 50 % em tudo (pontos, valor concluído).</span>}
        <div className="bc-stack" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {field("foundedOn", "Data de constituição", "date")}{field("sector", "Setor")}
          {field("size", "Dimensão")}{field("annualRevenue", "Faturação anual (€)")}
          {field("locationsPotential", "Potencial de localizações")}{field("economicGroup", "Grupo económico")}
          {field("operator", "Operadora atual")}{field("loyaltyEnd", "Fim de fidelização", "date")}
          {field("product", "Produto")}{field("technology", "Tecnologia")}
        </div>
        <span style={{ fontSize: 12, color: c.muted }}>O L2B e os meses de permanência corrigem-se no lápis ao lado do Valor L2B. Fica no histórico (antes → depois) e as importações deixam de alterar estes dados.</span>
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button style={btn} onClick={onClose}>Cancelar</button>
          <button style={btnDark} disabled={busy || needKind} title={needKind ? "Escolha NC ou FC" : undefined} onClick={save}>Guardar</button>
        </div>
      </div>
    </Modal>
  );
}

/** Corrigir o L2B (18 nov): mensalidade e meses de permanência; a empresa troca logo de campanha. */
function L2BDialog({ co, onClose, onDone }: { co: CompanyDetail["company"]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(co.l2bMonthly ? String(Number(co.l2bMonthly)).replace(".", ",") : "");
  const [m, setM] = useState(co.loyaltyMonths != null ? String(co.loyaltyMonths) : "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const num = (x: string) => (x.trim() === "" ? null : parseEuroText(x));
  const bad = (num(v) != null && Number.isNaN(num(v))) || (num(m) != null && (!Number.isInteger(num(m)) || num(m)! < 0));
  // 16/12: L2B que muda de repente (× fator das Configurações): aviso e confirmação antes de guardar.
  const [factor, setFactor] = useState(3);
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => { api.catalogs().then((k) => k.alerts && setFactor(k.alerts.l2bJumpFactor)).catch(() => undefined); }, []);
  const before = Number(co.l2bMonthly ?? 0), after = num(v) ?? 0;
  const jump = before > 0 && after > 0 && (after / before >= factor || after / before <= 1 / factor);
  return (
    <Modal title="Corrigir o L2B" onClose={onClose} width={480}>
      <span style={{ fontSize: 13, color: c.muted }}>Ex.: o cliente paga 200 € mas o L2B em Vpro é 130 €. Fica no histórico e a empresa troca logo para as campanhas certas. As importações não apagam a correção.</span>
      <div style={{ display: "flex", gap: 12 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>Mensalidade L2B (€/mês)
          <input aria-label="Mensalidade L2B" inputMode="decimal" style={{ ...input, width: 180 }} value={v} onChange={(e) => setV(euroTyping(e.target.value))} /></label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 600 }}>Meses de permanência
          <input aria-label="Meses de permanência" inputMode="numeric" style={{ ...input, width: 140 }} value={m} onChange={(e) => setM(e.target.value.replace(/\D/g, ""))} /></label>
      </div>
      {jump && !bad && (
        <label role="alert" style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, color: c.warn, fontWeight: 600 }}>
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          O L2B muda de repente de {fmtEur(before)} para {fmtEur(after)}. Confirmo que o valor está certo.
        </label>
      )}
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button style={btn} onClick={onClose}>Cancelar</button>
        <button style={btnDark} disabled={bad || busy || (jump && !confirmed)} onClick={() => { setBusy(true); api.editL2B(co.id, { l2bMonthly: num(v), loyaltyMonths: num(m) }).then(onDone).catch((e) => setErr(e.message)).finally(() => setBusy(false)); }}>Guardar</button>
      </div>
    </Modal>
  );
}

/**
 * Tags na ficha (03 dez): o Administrador pode mudá-las. Uma tag que ele tira fica protegida contra a importação
 * (o Excel não a volta a pôr); uma que ele põe deixa de estar protegida.
 */
function TagsRow({ id, tags, canEdit, onSaved }: { id: string; tags: string[]; canEdit: boolean; onSaved: () => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (edit === null) return (
    <Row k="Tags" v={<span style={{ display: "flex", gap: 4, flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center" }}>
      {tags.length ? tags.map((t) => <Chip key={t}>{t}</Chip>) : "—"}
      {canEdit && <button title="Mudar as tags (só o Administrador)" onClick={() => { setErr(""); setEdit(tags.join(", ")); }} style={{ border: 0, background: "none", cursor: "pointer", color: c.muted, fontSize: 13, padding: 0 }}>✎</button>}
    </span>} />
  );
  async function save() {
    setBusy(true); setErr("");
    try { await api.setCompanyTags(id, edit!.split(",").map((t) => t.trim()).filter(Boolean)); setEdit(null); onSaved(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "8px 0" }}>
      <span style={{ fontSize: 13, color: c.muted }}>Tags, separadas por vírgula. As que tirar não voltam com a importação.</span>
      <input autoFocus aria-label="Tags" value={edit} onChange={(e) => setEdit(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEdit(null); }} style={{ ...input, background: c.card }} />
      {err && <span role="alert" style={{ fontSize: 12.5, color: c.danger }}>{err}</span>}
      <span style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button style={btn} disabled={busy} onClick={() => setEdit(null)}>Cancelar</button>
        <button style={btnDark} disabled={busy} onClick={save}>{busy ? "A guardar…" : "Guardar"}</button>
      </span>
    </div>
  );
}


/** «Submeter ao Chefe de Equipa» (07/12/2026): pedido de um cliente da carteira de um colega. */
function SubmitToLead({ companyId, owner, onClose, onDone }: { companyId: string; owner: string | null; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [sent, setSent] = useState("");
  return (
    <Modal title="Submeter ao Chefe de Equipa" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {sent ? <p style={{ margin: 0, fontSize: 15 }}>✓ Pedido enviado ao {sent}. Fica também no histórico da empresa.</p> : <>
          <p style={{ margin: 0, fontSize: 14, color: c.muted }}>Empresa da carteira de {owner ?? "outro comercial"}. Dê tratamento ao cliente e, se for preciso, descreva aqui o pedido.</p>
          <textarea autoFocus aria-label="Pedido do cliente" style={{ ...input, height: 110, padding: 10, resize: "vertical" }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: o cliente quer acrescentar 2 linhas móveis e pede para ser contactado amanhã de manhã" />
        </>}
        <ErrorText>{err}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          {sent ? <button style={btnDark} onClick={onClose}>Fechar</button> : <>
            <button style={btn} onClick={onClose}>Voltar</button>
            <button style={btnDark} disabled={text.trim().length < 5} onClick={() => api.submitToLead(companyId, text).then((r) => { setSent(r.to); onDone(); }).catch((e) => setErr(e.message))}>Submeter</button>
          </>}
        </div>
      </div>
    </Modal>
  );
}
