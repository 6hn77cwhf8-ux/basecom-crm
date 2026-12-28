import { useEffect, useMemo, useState } from "react";
import { api, type CompanyFilters, type CompanyKpis, type CompanyRow, type FilterOptions, type User } from "../api";
import { btn, btnDark, c, card, Chip, ErrorText, euroTyping, fmtEur, fmtInt, input, Kpi, MultiDropdown, nameCase, PageHeader, parseEuroText, td, th } from "../ui";
import { NewCompanyDialog } from "./NewCompany";
import { MyCampaignDialog } from "./MyCampaign";
import { DeleteDialog, ScheduledDialog, TransferDialog } from "./Wallet";

const PAGE = 50;

/** Ecrã Empresas (maqueta «Empresas»): números, filtros, lista; o nome abre a ficha. */
/**
 * Design v2 (30 nov): «Novos clientes» e «Clientes atuais» no menu são esta mesma lista, já filtrada pelo tipo de conta
 * (prospeto ou cliente NOS). Os outros filtros continuam disponíveis.
 */
export function Companies({ me, onOpen, onImport, preset }: { me: User; onOpen: (id: string) => void; onImport: () => void; preset?: { accountType: "client" | "prospect"; title: string; subtitle: string } }) {
  const [f, setF] = useState<CompanyFilters>(preset ? { accountType: preset.accountType } : {});
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; rows: CompanyRow[] } | null>(null);
  const [kpis, setKpis] = useState<CompanyKpis | null>(null);
  const [owners, setOwners] = useState<{ id: string; name: string }[]>([]);
  const [opts, setOpts] = useState<FilterOptions>({ municipalities: [], districts: [], sectors: [] });
  const [error, setError] = useState("");
  const isAdmin = me.role === "admin";
  const [exporting, setExporting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<"transfer" | "scheduled" | "delete" | "new" | "campaign" | null>(null);
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    api.companyKpis().then(setKpis).catch((e) => setError(e.message));
    api.filterOptions().then(setOpts).catch(() => undefined);
    if (me.role !== "sales") api.users().then((u) => setOwners(u.filter((x) => x.role === "sales" && x.active))).catch(() => undefined);
  }, [me.role]);

  // Pesquisa com uma pequena pausa enquanto se escreve.
  useEffect(() => { const t = setTimeout(() => { setF((o) => ({ ...o, q })); setPage(0); }, 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    // 14/12/2026: «Clientes atuais» mostra só empresas com carteira — a do próprio (comercial), da equipa (Chefe) ou todas
    // (Administrador); «Empresas» mostra a base sem as carteiras dos colegas.
    // 15/12/2026 (o Leonardo): «Novos clientes» mostra os prospects todos sem carteira (e os da própria carteira).
    const walletOnly = preset?.accountType === "client";
    api.companies({ ...f, ...(walletOnly && (!f.owner || f.owner === "none") ? { owner: "any" } : {}), offset: page * PAGE, limit: PAGE }).then(setData).catch((e) => setError(e.message));
  }, [f, page, reload]);
  const togglePick = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pageIds = data?.rows.map((r) => r.id) ?? [];
  const allPicked = pageIds.length > 0 && pageIds.every((id) => picked.has(id));

  const set = (k: keyof CompanyFilters, v: string) => { setF((o) => ({ ...o, [k]: v || undefined })); setPage(0); };
  const setMany = (k: keyof CompanyFilters, v: string[] | undefined) => { setF((o) => ({ ...o, [k]: v })); setPage(0); };
  const setNum = (k: keyof CompanyFilters, v: number | undefined) => { setF((o) => ({ ...o, [k]: v })); setPage(0); };
  const [more, setMore] = useState(false);
  // Concelhos: só os dos distritos escolhidos (se houver).
  const towns = f.district?.length && opts.municipalitiesByDistrict ? [...new Set(f.district.flatMap((d) => opts.municipalitiesByDistrict![d] ?? []))].sort((a, b) => a.localeCompare(b, "pt")) : opts.municipalities;
  const extra = ["operator", "size", "l2bMin", "l2bMax", "revenueMin", "revenueMax", "loyaltyFrom", "loyaltyTo", "foundedFrom", "foundedTo"].filter((k) => f[k as keyof CompanyFilters] != null).length;
  const active = useMemo(() => Object.entries(f).filter(([k, v]) => (Array.isArray(v) ? v.length : v != null && v !== "") && k !== "sort" && k !== "dir").length, [f]);
  const clear = () => { setF(preset ? { accountType: preset.accountType } : {}); setQ(""); setPage(0); };
  const sel = { ...input, height: 36, minWidth: 0 };

  return (
    <>
      <PageHeader eyebrow={preset ? preset.subtitle : "Base de dados"} title={preset?.title ?? "Empresas"}
        actions={<>
          {isAdmin && !preset && <button style={btn} onClick={() => setDialog("scheduled")}>Transferências agendadas</button>}
          {isAdmin && !preset && <button style={btn} onClick={onImport} title="Só o Administrador">Importar ficheiro</button>}
          {isAdmin && <button style={btn} disabled={exporting || !data?.total} title="Exporta para Excel as empresas deste filtro (sem filtros, a base toda). Fica na auditoria."
            onClick={() => { setExporting(true); const walletOnly = preset?.accountType === "client"; api.exportCompanies({ ...f, ...(walletOnly && (!f.owner || f.owner === "none") ? { owner: "any" } : {}) }).catch((e) => setError(e.message)).finally(() => setExporting(false)); }}>
            {exporting ? "A exportar…" : `Exportar Excel${data ? ` (${fmtInt(data.total)})` : ""}`}</button>}
          {me.role !== "lead_loader" && <button style={btn} onClick={() => setDialog("campaign")} title="Cria uma campanha sua com os filtros escolhidos; fica guardada no Ligar">Criar campanha de marcações</button>}
          <button style={btnDark} onClick={() => setDialog("new")}>Nova empresa</button>
        </>} />
      {notice && <p role="status" style={{ margin: 0, padding: "10px 14px", borderRadius: 10, background: c.okSoft, color: c.ok, fontSize: 14, fontWeight: 600 }}>{notice}</p>}
      {isAdmin && picked.size > 0 && (
        <div style={{ ...card, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10, borderColor: c.ink }}>
          <b style={{ fontSize: 14 }}>{fmtInt(picked.size)} empresa{picked.size === 1 ? "" : "s"} selecionada{picked.size === 1 ? "" : "s"}</b>
          <span style={{ flex: 1 }} />
          {data && data.total > picked.size && <button style={btn} onClick={() => api.companyIds({ ...f, offset: undefined, limit: undefined }).then((ids) => setPicked(new Set(ids))).catch((e) => setError(e.message))}>Selecionar as {fmtInt(data.total)} deste filtro</button>}
          <button style={btn} onClick={() => setPicked(new Set())}>Limpar seleção</button>
          <button style={{ ...btn, color: c.danger }} onClick={() => setDialog("delete")}>Apagar</button>
          <button style={btnDark} onClick={() => setDialog("transfer")}>Transferir carteira</button>
        </div>
      )}
      {dialog === "transfer" && <TransferDialog companyIds={[...picked]} label={`${fmtInt(picked.size)} empresa(s) selecionada(s)`} onClose={() => setDialog(null)}
        onDone={(msg) => { setDialog(null); setPicked(new Set()); setNotice(msg); setReload((x) => x + 1); api.companyKpis().then(setKpis).catch(() => undefined); }} />}
      {dialog === "delete" && <DeleteDialog ids={[...picked]} label={`${fmtInt(picked.size)} empresa(s)`} onClose={() => setDialog(null)}
        onDone={(msg) => { setDialog(null); setPicked(new Set()); setNotice(msg); setReload((x) => x + 1); api.companyKpis().then(setKpis).catch(() => undefined); }} />}
      {dialog === "new" && <NewCompanyDialog onClose={() => setDialog(null)}
        onOpen={(id, existed) => { setDialog(null); setNotice(existed ? "Este NIF já existia no CRM: abrimos a ficha da empresa que já existe." : "Empresa criada."); setReload((x) => x + 1); onOpen(id); }} />}
      {dialog === "campaign" && <MyCampaignDialog filters={f} onClose={() => setDialog(null)} onDone={(msg) => { setDialog(null); setNotice(msg); }} />}
      {dialog === "scheduled" && <ScheduledDialog onClose={() => setDialog(null)} onChange={() => setReload((x) => x + 1)} />}

      <div style={{ display: "flex", gap: 12 }}>
        <Kpi label="Total de empresas" value={fmtInt(kpis?.total)} hint={kpis ? `${fmtInt(kpis.clients)} clientes NOS` : undefined} onClick={clear} active={active === 0} />
        <Kpi label="Sem carteira" value={fmtInt(kpis?.noOwner)} hint="todas as NN entram assim" onClick={() => set("owner", "none")} active={f.owner === "none"} />
        <Kpi label="Em carteira" value={fmtInt(kpis?.withOwner)} hint={kpis ? `NC ${fmtInt(kpis.nc)} · FC ${fmtInt(kpis.fc)}` : undefined} onClick={() => set("owner", "any")} active={f.owner === "any"} />
        <Kpi label="Não contactar" value={fmtInt(kpis?.dnc)} hint="RGPD" onClick={() => set("status", "dnc")} active={f.status === "dnc"} />
        <Kpi label="A rever" value={fmtInt(kpis?.review)} hint="duplicados e NIF a verificar" onClick={() => set("status", "review")} active={f.status === "review"} />
        {!!kpis?.mismatch && <Kpi label="Dados não cruzam" value={fmtInt(kpis.mismatch)} hint="folha ≠ estado no portal NOS" onClick={() => set("status", "mismatch")} active={f.status === "mismatch"} />}
      </div>

      <section style={{ ...card, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", gap: 8, padding: 12, borderBottom: `1px solid ${c.line}`, alignItems: "center", flexWrap: "wrap" }}>
          <input style={{ ...sel, flex: "1 1 260px" }} placeholder="Pesquisar por NIF, nome, telefone, decisor ou email" aria-label="Pesquisar empresas" value={q} onChange={(e) => setQ(e.target.value)} />
          <select style={sel} aria-label="Tipo de conta" value={f.accountType ?? ""} onChange={(e) => set("accountType", e.target.value)}>
            <option value="">Tipo de conta: todos</option><option value="client">Cliente NOS</option><option value="prospect">Prospeto (NN)</option>
          </select>
          <select style={sel} aria-label="Responsável" value={f.owner ?? ""} onChange={(e) => set("owner", e.target.value)}>
            <option value="">Responsável: todos</option><option value="none">Sem carteira</option><option value="any">Em carteira</option>
            {me.role === "sales" && <option value={me.id}>A minha carteira</option>}
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <select style={sel} aria-label="Carteira" value={f.wallet ?? ""} onChange={(e) => set("wallet", e.target.value)}>
            <option value="">Carteira: todas</option><option value="NC">NC</option><option value="FC">FC</option>
          </select>
          <select style={sel} aria-label="Estado" value={f.status ?? ""} onChange={(e) => set("status", e.target.value)}>
            <option value="">Estado: todos</option><option value="dnc">Não contactar</option><option value="review">A rever</option><option value="nif">NIF a verificar</option><option value="mismatch">Dados não cruzam (folha ≠ portal)</option><option value="unidentified">Clientes com NC/FC por identificar</option>
          </select>
          <MultiDropdown label="Distrito" all={opts.districts} value={f.district} onChange={(v) => { setF((o) => ({ ...o, district: v, municipality: undefined })); setPage(0); }} />
          <MultiDropdown label="Concelho" all={towns} value={f.municipality} onChange={(v) => setMany("municipality", v)} />
          <MultiDropdown label="Setor" all={opts.sectors} value={f.sector} onChange={(v) => setMany("sector", v)} width={340} />
          {!!opts.tags?.length && <MultiDropdown label="Tag" all={opts.tags.map((t) => t.v)} counts={Object.fromEntries(opts.tags.map((t) => [t.v, t.n]))} value={f.tag} onChange={(v) => setMany("tag", v)} width={340} />}
          <button style={{ ...btn, height: 36, fontWeight: extra ? 700 : 600 }} aria-expanded={more} onClick={() => setMore(!more)}>Mais filtros{extra ? ` (${extra})` : ""} {more ? "▴" : "▾"}</button>
          <span style={{ fontSize: 13, color: c.muted, marginLeft: "auto" }}>{data ? `${fmtInt(data.total)} empresas` : "A carregar…"}</span>
          {active > 0 && <button style={{ ...btn, height: 36 }} onClick={clear}>Limpar</button>}
        </div>
        {more && <MoreFilters f={f} opts={opts} setMany={setMany} setNum={setNum} set={set} />}
        <ErrorText>{error}</ErrorText>
        <div style={{ overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead><tr style={{ background: c.sunken, color: c.muted }}>
              {isAdmin && <th style={{ ...th, width: 28 }}><input type="checkbox" aria-label="Selecionar todas desta página" checked={allPicked}
                onChange={() => setPicked((p) => { const n = new Set(p); pageIds.forEach((id) => (allPicked ? n.delete(id) : n.add(id))); return n; })} /></th>}
              {COLS.map(([h, k]) => {
                const on = (f.sort ?? "name") === k;
                const arrow = on ? ((f.dir ?? "asc") === "asc" ? " ▲" : " ▼") : "";
                return <th key={h} style={h === "L2B" ? { ...th, textAlign: "right" } : th}>
                  {k ? <button title="Ordenar (clique outra vez para inverter)" onClick={() => { setF((o) => ({ ...o, sort: k, dir: on && (o.dir ?? "asc") === "asc" ? "desc" : (k === "l2b" && !on ? "desc" : "asc") })); setPage(0); }}
                    style={{ border: 0, background: "none", padding: 0, cursor: "pointer", font: "inherit", fontWeight: on ? 700 : 600, color: on ? c.ink : "inherit" }}>{h}{arrow}</button> : h}
                </th>;
              })}
            </tr></thead>
            <tbody>
              {data?.rows.map((r) => (
                <tr key={r.id} style={{ background: picked.has(r.id) ? c.brandSoft : undefined }}>
                  {isAdmin && <td style={td}><input type="checkbox" aria-label={`Selecionar ${r.name}`} checked={picked.has(r.id)} onChange={() => togglePick(r.id)} /></td>}
                  <td style={{ ...td, fontVariantNumeric: "tabular-nums", color: c.muted }}>{r.nif}</td>
                  <td style={td}><button onClick={() => onOpen(r.id)} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", fontWeight: 600, fontSize: 13, textAlign: "left", color: c.ink }}>{nameCase(r.name)}</button></td>
                  <td style={td}>{r.accountType === "client" ? "Cliente" : "NN"}</td>
                  <td style={td}>{r.district ?? "—"}</td>
                  <td style={td}>{r.municipality ?? "—"}</td>
                  <td style={{ ...td, color: r.sector ? c.ink : c.muted }}>{r.sector ?? "—"}</td>
                  <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", color: r.l2bMonthly ? c.ink : c.muted }}>{r.l2bMonthly ? fmtEur(r.l2bMonthly) : "—"}</td>
                  <td style={td}>{r.owner ?? <span style={{ color: c.muted }}>Sem carteira</span>}</td>
                  <td style={td}><StatusChips r={r} /></td>
                </tr>
              ))}
              {data && data.rows.length === 0 && (
                <tr><td colSpan={isAdmin ? 10 : 9} style={{ ...td, textAlign: "center", color: c.muted, padding: 32 }}>
                  {kpis?.total === 0 ? "Ainda não há empresas. O Administrador importa a base em «Importar ficheiro»." : "Nenhum resultado com estes filtros."}
                  {active > 0 && <> <button style={{ ...btn, height: 30, marginLeft: 8 }} onClick={clear}>Limpar filtros</button></>}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        {data && data.total > PAGE && (
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, padding: 10, fontSize: 13 }}>
            <span style={{ color: c.muted }}>{fmtInt(page * PAGE + 1)}–{fmtInt(Math.min((page + 1) * PAGE, data.total))} de {fmtInt(data.total)}</span>
            <button style={{ ...btn, height: 30 }} disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
            <button style={{ ...btn, height: 30 }} disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage(page + 1)}>Seguinte</button>
          </div>
        )}
      </section>
      <p style={{ margin: 0, fontSize: 12, color: c.muted }}>Carregue no nome para abrir a ficha. Qualquer comercial encontra qualquer empresa e vê o histórico; empresas de outra carteira nunca entram nas suas tarefas nem campanhas.</p>
    </>
  );
}

/**
 * Estado da empresa. O tipo de conta (Cliente / NN) já está noutra coluna, por isso aqui só aparecem os avisos:
 * Não contactar, NIF, duplicado, dados que não cruzam (folha ≠ portal NOS) e NC/FC por identificar.
 */
/** Colunas da lista e a chave de ordenação (como no Excel: clicar ordena, clicar outra vez inverte). */
const COLS: [string, string | null][] = [["NIF", "nif"], ["Empresa", "name"], ["Tipo", "accountType"], ["Distrito", "district"], ["Concelho", "municipality"], ["Setor", "sector"], ["L2B", "l2b"], ["Responsável", "owner"], ["Estado", null]];

export function StatusChips({ r }: { r: Pick<CompanyRow, "doNotContact" | "needsReview" | "nifValid" | "accountType" | "portalStatus" | "ownerId" | "walletKindConfirmed" | "walletKind"> }) {
  const mismatch = (r.accountType === "client" && r.portalStatus === "PROSPECT") || (r.accountType === "prospect" && r.portalStatus === "CLIENTE");
  const unidentified = r.accountType === "client" && !r.ownerId && !r.walletKindConfirmed;
  const any = r.doNotContact || !r.nifValid || r.needsReview || mismatch || unidentified;
  return (
    <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
      {r.doNotContact && <Chip tone="bad">Não contactar</Chip>}
      {!r.nifValid && <Chip tone="warn">NIF a verificar</Chip>}
      {r.needsReview && <Chip tone="warn">Duplicado a rever</Chip>}
      {mismatch && <span title={`Folha: ${r.accountType === "client" ? "Cliente" : "Prospeto"} · Portal NOS: ${r.portalStatus}`}><Chip tone="warn">Não cruza com o portal</Chip></span>}
      {unidentified && <span title="Cliente NOS sem NC/FC: o comercial identifica"><Chip tone="brand">NC/FC</Chip></span>}
      {(r.ownerId || r.walletKindConfirmed) && <Chip tone={r.walletKind === "FC" ? "warn" : "neutral"}>{r.walletKind}</Chip>}
      {!any && !r.ownerId && !r.walletKindConfirmed && <span style={{ color: c.muted }}>—</span>}
    </span>
  );
}

/** 10 dez: L2B, fim de fidelização, operadora, dimensão, data de constituição e faturação (de / até). */
function MoreFilters({ f, opts, setMany, setNum, set }: { f: CompanyFilters; opts: FilterOptions; setMany: (k: keyof CompanyFilters, v: string[] | undefined) => void;
  setNum: (k: keyof CompanyFilters, v: number | undefined) => void; set: (k: keyof CompanyFilters, v: string) => void }) {
  const box = { ...input, height: 36, width: 120 };
  const money = (k: keyof CompanyFilters, ph: string) => <EuroBox key={k} value={f[k] as number | undefined} placeholder={ph} style={box} onChange={(v) => setNum(k, v)} />;
  const day = (k: keyof CompanyFilters, label: string) => <input aria-label={label} type="date" style={{ ...box, width: 150 }} value={(f[k] as string | undefined) ?? ""} onChange={(e) => set(k, e.target.value)} />;
  const group = (label: string, children: React.ReactNode) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}><span style={{ fontSize: 12.5, fontWeight: 600, color: c.muted }}>{label}</span><div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>{children}</div></div>
  );
  return (
    <div style={{ display: "flex", gap: 18, padding: "10px 12px 14px", borderBottom: `1px solid ${c.line}`, flexWrap: "wrap", alignItems: "flex-end" }}>
      {group("Valor L2B (€/mês)", <>{money("l2bMin", "de")}<span>–</span>{money("l2bMax", "até")}</>)}
      {group("Fim de fidelização", <>{day("loyaltyFrom", "Fim de fidelização de")}<span>–</span>{day("loyaltyTo", "Fim de fidelização até")}</>)}
      {group("Operadora e dimensão", <><MultiDropdown label="Operadora" all={opts.operators ?? []} value={f.operator} onChange={(v) => setMany("operator", v)} /><MultiDropdown label="Dimensão" all={opts.sizes ?? []} value={f.size} onChange={(v) => setMany("size", v)} /></>)}
      {group("Data de constituição", <>{day("foundedFrom", "Constituída de")}<span>–</span>{day("foundedTo", "Constituída até")}</>)}
      {group("Faturação anual (€)", <>{money("revenueMin", "de")}<span>–</span>{money("revenueMax", "até")}</>)}
    </div>
  );
}

/** Caixa de euros: escreve-se com vírgula ou ponto; aplica ao sair da caixa ou com Enter. */
function EuroBox({ value, placeholder, style, onChange }: { value?: number; placeholder: string; style: React.CSSProperties; onChange: (v: number | undefined) => void }) {
  const [t, setT] = useState(value != null ? String(value).replace(".", ",") : "");
  useEffect(() => { setT(value != null ? String(value).replace(".", ",") : ""); }, [value]);
  const apply = () => { const n = parseEuroText(t); onChange(t.trim() === "" || Number.isNaN(n) ? undefined : n); };
  return <input aria-label={placeholder} inputMode="decimal" placeholder={placeholder} style={style} value={t} onChange={(e) => setT(euroTyping(e.target.value))} onBlur={apply} onKeyDown={(e) => { if (e.key === "Enter") apply(); }} />;
}
