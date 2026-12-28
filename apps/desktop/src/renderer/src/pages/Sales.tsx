import { useEffect, useMemo, useState } from "react";
import { cycleForDate, cycleFromIndex, cycleIndexOf, servicesText } from "@basecom/shared";
import { api, type BackofficeFeedback, type LineState, type NosImport, type NosProcessSheet, type NosProcessRow, type Pendency, type SaleCatalog, type SaleLineRow, type ToRegister, type User } from "../api";
import { btn, btnDark, btnLink, c, card, Chip, ErrorText, Field, fmtDate, fmtEur, input, Kpi, nameCase, PageHeader, segItem, segWrap, td, th } from "../ui";
import { Modal } from "./Wallet";
import { ServicesPicker, servicesFrom, servicesToNumbers, type ServicesDraft } from "./ClientWork";
import { NosClaimsDialog, NosRunDialog } from "./NosRun";

/** Vendas (Arranque B, 07/12/2026): registar a venda, Vendas e ativações e Pendências. */

export const STATE_LABEL: Record<LineState, string> = { sold: "Vendida", activating: "Em ativação", active: "Ativa", deactivated: "Desativada", cancelled: "Cancelada", not_activated: "Não ativada" };
const STATE_TONE: Record<LineState, "neutral" | "ok" | "warn" | "bad"> = { sold: "neutral", activating: "warn", active: "ok", deactivated: "bad", cancelled: "bad", not_activated: "bad" };
/** Linha registada a partir do Ganha (14/12): mostra os serviços incluídos em vez do produto. */
const lineLabel = (l: { productName: string; option: string | null; quantity: number; productId?: string; services?: Record<string, number> | null }) =>
  l.productId === "global" ? servicesText(l.services) ?? "Valor global · sem serviços indicados" : `${l.productName}${l.option ? ` ${l.option}` : ""}${l.quantity > 1 ? ` × ${l.quantity}` : ""}`;

/**
 * 14/12/2026: o Ganha já regista a venda (uma linha por tipo, com o valor do Ganha). Esta janela só indica os serviços incluídos:
 * numa ganha antiga ainda por registar (regista-a com os valores do Ganha) ou numa venda já registada (corrige os serviços).
 */
export function SaleServicesDialog({ target, onClose, onDone }: { target: { kind: "opp"; opp: ToRegister } | { kind: "sale"; line: SaleLineRow }; onClose: () => void; onDone: () => void }) {
  const [services, setServices] = useState<ServicesDraft>(() => (target.kind === "sale" ? servicesFrom(target.line.services) : {}));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const company = target.kind === "opp" ? target.opp.company : target.line.company;
  const op = target.kind === "opp" ? target.opp.nosOp : target.line.nosOp;
  const types = target.kind === "opp" ? Object.entries(target.opp.soldTypes ?? {}) : null;
  const save = () => {
    setBusy(true); setErr("");
    const s = servicesToNumbers(services);
    (target.kind === "opp" ? api.registerSaleAuto(target.opp.id, s) : api.setSaleServices(target.line.saleId, s)).then(onDone).catch((e) => { setErr(e.message); setBusy(false); });
  };
  return (
    <Modal title={`${target.kind === "opp" ? "Registar venda" : "Serviços da venda"} · ${nameCase(company)}`} onClose={onClose} width={640}>
      <span style={{ fontSize: 13, color: c.muted, marginTop: -8 }}>{op ? <>OP <b style={{ color: c.ink }}>{op}</b> · </> : null}
        {types ? <>Valores do Ganha: <b style={{ color: c.ink }}>{types.map(([k, v]) => `${k} ${fmtEur(Number(v))}`).join(" + ")}</b>/mês. Não é preciso voltar a escrevê-los.</>
          : target.kind === "sale" && target.line.state === "active" ? <>Esta venda já está ativa: ao guardar, o RGU da ficha muda logo.</> : <>Não é preciso preço por serviço.</>}
      </span>
      <ServicesPicker value={services} onChange={setServices} />
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button style={btn} onClick={onClose}>Voltar</button>
        <button style={btnDark} disabled={busy || !Object.keys(services).length} onClick={save}>{target.kind === "opp" ? "Registar venda" : "Guardar serviços"}</button>
      </div>
    </Modal>
  );
}

/** Mudar o estado de uma linha: o comercial submete; o resto é do Administrador (motivo obrigatório nos estados finais). */
function StateDialog({ lines, to, cat, onClose, onDone }: { lines: SaleLineRow[]; to: LineState; cat: SaleCatalog; onClose: () => void; onDone: () => void }) {
  const line = lines[0]!;
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [err, setErr] = useState("");
  const reasons = to === "cancelled" || to === "not_activated" || to === "deactivated" ? cat.reasons[to] : [];
  const undo = line.state === "active" && to === "activating";
  const ok = (!reasons.length || (!!reason && (reason !== "Outro" || note.trim()))) && (to !== "active" || !!date) && (!undo || note.trim().length >= 5);
  return (
    <Modal title={`${STATE_LABEL[to]} · ${lineLabel(line)}`} onClose={onClose}>
      <span style={{ fontSize: 13, color: c.muted, marginTop: -8 }}>{nameCase(line.company)} · {lines.map((l) => `${l.kind} ${fmtEur(l.monthly)}/mês`).join(" + ")}</span>
      {to === "active" && <Field label="Data de ativação · conta no ciclo desta data"><input type="date" aria-label="Data de ativação" style={input} value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />{date && <span style={{ fontSize: 12, color: c.muted }}>Ciclo {cycleForDate(new Date(`${date}T12:00:00Z`)).label}</span>}</Field>}
      {reasons.length > 0 && <Field label="Motivo · obrigatório"><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{reasons.map((r) => <button key={r} onClick={() => setReason(r)} style={{ ...btn, height: 32, fontSize: 12.5, background: reason === r ? c.button : c.fill, color: reason === r ? c.onInk : c.ink }}>{r}</button>)}</div></Field>}
      {reason === "Má atuação comercial" && <span style={{ fontSize: 12, color: c.muted }}>Serve só para análise; não mexe na comissão. Subcategorias: {cat.reasons.badConduct.join(" · ")} (escreva na nota).</span>}
      {undo && <span style={{ fontSize: 12.5, color: c.muted }}>Desfaz a ativação: a linha deixa de contar no ciclo {line.cycle ?? ""} e volta a Em ativação. A importação seguinte da NOS volta a ativá-la (por partes, se o processo tiver vários negócios).</span>}
      <Field label={undo ? "Justificação · obrigatória" : reason === "Outro" ? "Nota · obrigatória" : "Nota (opcional)"}><input style={input} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button style={btn} onClick={onClose}>Voltar</button>
        <button style={btnDark} disabled={!ok} onClick={async () => { try { for (const l of lines) await api.changeLineState(l.id, { to, reason: reason || null, note: note || null, activatedOn: to === "active" ? date : null }); onDone(); } catch (e) { setErr((e as Error).message); } }}>Confirmar</button>
      </div>
    </Modal>
  );
}

/** 12 dez: o Administrador apaga uma linha registada por erro (qualquer estado), com motivo. */
function DeleteLineDialog({ line, onClose, onDone }: { line: SaleLineRow; onClose: () => void; onDone: (saleDeleted: boolean) => void }) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Apagar linha · ${lineLabel(line)}`} onClose={onClose}>
      <span style={{ fontSize: 13, color: c.muted, marginTop: -8 }}>{nameCase(line.company)} · {line.kind} · {fmtEur(line.monthly)}/mês · {STATE_LABEL[line.state as LineState]}{line.cycle ? ` · ${line.cycle}` : ""}</span>
      <span style={{ fontSize: 14 }}>A linha desaparece de vez. A comissão do ciclo recalcula; se a venda ficar sem linhas, a oportunidade volta a «Registar venda» e, se a carteira foi conquistada só com esta venda, a empresa fica sem carteira.</span>
      <Field label="Motivo · obrigatório"><input style={input} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: registada em duplicado" /></Field>
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button style={btn} onClick={onClose}>Voltar</button>
        <button style={{ ...btnDark, background: c.danger }} disabled={!reason.trim() || busy}
          onClick={() => { setBusy(true); api.deleteSaleLine(line.id, reason.trim()).then((r) => onDone(r.saleDeleted)).catch((e) => { setBusy(false); setErr(e.message); }); }}>Apagar linha</button>
      </div>
    </Modal>
  );
}

/** Abrir pendência numa linha por ativar (bloqueia a passagem a Ativa). */
export function PendencyDialog({ line, lineIds, cat, onClose, onDone }: { line: { id: string; productName: string; option: string | null; quantity: number; company: string }; lineIds?: string[]; cat: SaleCatalog; onClose: () => void; onDone: () => void }) {
  const [typeId, setTypeId] = useState("");
  const [detail, setDetail] = useState("");
  const [ext, setExt] = useState({ state: "", network: "" });
  const [err, setErr] = useState("");
  const type = cat.pendencyTypes.find((t) => t.id === typeId);
  const ok = !!type && (type.id !== "other" || !!detail.trim()) && (!type.exteriors || (!!ext.state && !!ext.network));
  return (
    <Modal title={`Nova pendência · ${lineLabel(line)}`} onClose={onClose} width={620}>
      <span style={{ fontSize: 13, color: c.muted, marginTop: -8 }}>{nameCase(line.company)}. Enquanto estiver aberta, a linha não passa a Ativa.</span>
      <Field label="Tipo"><select aria-label="Tipo de pendência" style={input} value={typeId} onChange={(e) => setTypeId(e.target.value)}><option value="">Escolher…</option>{cat.pendencyTypes.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.label}{t.days != null ? ` · ${t.days} dias úteis` : ""}</option>)}</select></Field>
      {type?.exteriors && (
        <div style={{ display: "flex", gap: 10 }}>
          <Field label="Estado de elegibilidade"><select aria-label="Estado de elegibilidade" style={input} value={ext.state} onChange={(e) => setExt({ ...ext, state: e.target.value })}><option value="">—</option>{cat.exteriors.states.map((s) => <option key={s.id} value={s.id}>{s.id} · {s.description}</option>)}</select></Field>
          <Field label="Rede"><select aria-label="Rede" style={input} value={ext.network} onChange={(e) => setExt({ ...ext, network: e.target.value })}><option value="">—</option>{cat.exteriors.networks.map((n) => <option key={n}>{n}</option>)}</select></Field>
        </div>
      )}
      <Field label={type?.id === "other" ? "Detalhe · obrigatório" : "Detalhe (opcional)"}><input style={input} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Ex.: contrato enviado por email, falta assinatura" /></Field>
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button style={btn} onClick={onClose}>Voltar</button>
        <button style={btnDark} disabled={!ok} onClick={async () => { try { for (const id of lineIds ?? [line.id]) await api.openPendency(id, { typeId, detail: detail || null, extState: ext.state || null, extNetwork: ext.network || null }); onDone(); } catch (e) { setErr((e as Error).message); } }}>Abrir pendência</button>
      </div>
    </Modal>
  );
}

/** Uma ação principal à vista; as restantes no menu «Mais». */
function RowActions({ items }: { items: [string, () => void][] }) {
  if (!items.length) return null;
  const [[first, go], ...rest] = items as [[string, () => void], ...[string, () => void][]];
  return (
    <span style={{ display: "inline-flex", gap: 6 }}>
      <button style={{ ...btn, height: 30, fontSize: 12.5 }} onClick={go}>{first}</button>
      {rest.length > 0 && (
        <select aria-label="Mais ações" style={{ ...btn, height: 30, fontSize: 12.5, paddingRight: 8 }} value="" onChange={(e) => rest.find(([t]) => t === e.target.value)?.[1]()}>
          <option value="">Mais…</option>
          {rest.map(([t]) => <option key={t} value={t}>{t}</option>)}
        </select>
      )}
    </span>
  );
}

const FB_KIND: Record<BackofficeFeedback["kind"], [string, "neutral" | "warn" | "ok" | "brand"]> = {
  comment: ["Comentário", "brand"], pendency_open: ["Pendência", "warn"], pendency_resolved: ["Resolvida", "ok"], state: ["Estado", "neutral"],
};

/** 15 dez (Leonardo): aba «Feedback do backoffice» — o que a NOS disse em cada processo (fora do histórico da empresa). */
function BackofficeFeedbackList({ scope, q, onOpenCompany }: { scope: "sales" | "pendencies"; q: string; onOpenCompany: (id: string) => void }) {
  const [rows, setRows] = useState<BackofficeFeedback[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.backofficeFeedback({ scope }).then(setRows).catch((e) => setErr(e.message)); }, [scope]);
  const shown = (rows ?? []).filter((r) => !q.trim() || `${r.company} ${r.nif} ${r.process ?? ""} ${r.text}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <ErrorText>{err}</ErrorText>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead><tr><th style={th}>Data</th><th style={th}>Empresa</th><th style={th}>Linha</th><th style={th}>Processo</th><th style={th}>Feedback do backoffice</th><th style={th}>Comercial</th></tr></thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td style={{ ...td, whiteSpace: "nowrap", color: c.muted }}>{new Date(r.at).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" })}</td>
              <td style={{ ...td, minWidth: 160 }}><button style={{ ...btnLink, color: c.ink, fontWeight: 700, textAlign: "left" }} onClick={() => onOpenCompany(r.companyId)}>{nameCase(r.company)}</button><div style={{ fontSize: 12, color: c.muted }}>{r.nif}</div></td>
              <td style={{ ...td, minWidth: 130 }}>{r.productName ? `${r.lineKind} · ${lineLabel({ productName: r.productName, option: r.option, quantity: r.quantity ?? 1 })}` : "—"}{r.state && <div style={{ fontSize: 12, color: c.muted }}>{STATE_LABEL[r.state as LineState]}</div>}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>{r.process ?? "—"}</td>
              <td style={{ ...td, minWidth: 260 }}><Chip tone={FB_KIND[r.kind][1]}>{FB_KIND[r.kind][0]}</Chip> <span style={{ whiteSpace: "pre-wrap" }}>{r.text}</span></td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>{r.owner ?? "—"}</td>
            </tr>
          ))}
          {!shown.length && <tr><td style={{ ...td, color: c.muted, textAlign: "center", padding: 28 }} colSpan={6}>{rows ? "Sem feedback do backoffice." : "A carregar…"}</td></tr>}
        </tbody>
      </table>
    </>
  );
}

const FILTERS: [string, string][] = [["", "Todas"], ["sold", "Vendidas"], ["activating", "Em ativação"], ["active", "Ativas"], ["deactivated", "Desativadas"], ["cancelled", "Canceladas"], ["not_activated", "Não ativadas"]];

/** Vendas e ativações: cada linha vendida e o seu estado; «Por registar» mostra as oportunidades ganhas sem venda. */
export function Sales({ me, onOpenCompany }: { me: User; onOpenCompany: (id: string) => void }) {
  const [data, setData] = useState<{ lines: SaleLineRow[]; toRegister: ToRegister[] } | null>(null);
  const [cat, setCat] = useState<SaleCatalog | null>(null);
  const [state, setState] = useState("");
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState("");
  const [err, setErr] = useState("");
  const [register, setRegister] = useState<ToRegister | null>(null);
  const [svc, setSvc] = useState<SaleLineRow | null>(null);
  const [proc, setProc] = useState<string | null>(null);
  const [cyc, setCyc] = useState<SaleLineRow[] | null>(null);
  const [change, setChange] = useState<{ lines: SaleLineRow[]; to: LineState } | null>(null);
  const [pend, setPend] = useState<SaleLineRow[] | null>(null);
  // 16 dez (Leonardo): uma venda com vários tipos (ex.: FID + XSell) aparece numa só linha; separa-se só a pedido.
  const [split, setSplit] = useState<Set<string>>(new Set());
  const [del, setDel] = useState<SaleLineRow | null>(null);
  const [nos, setNos] = useState(false);
  const [nosRun, setNosRun] = useState(false);
  const [claims, setClaims] = useState(false);
  const [view, setView] = useState<"lines" | "processes">("processes");
  const load = () => api.sales().then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); api.saleCatalog().then(setCat).catch(() => undefined); }, []);
  const cycle = cycleForDate(new Date()).label;
  const all = data?.lines ?? [];
  const owners = useMemo(() => [...new Map(all.map((l) => [l.ownerId, l.owner])).entries()], [all]);
  const shown = all.filter((l) => (!state || l.state === state) && (!owner || l.ownerId === owner) && (!q.trim() || `${l.company} ${l.nif} ${l.nosOp ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())));
  // 16/12/2026: as moradas do mesmo processo contam como uma só (o valor continua a somar todas).
  const once = (ls: SaleLineRow[]) => new Set(ls.map((l) => ((l.nosSites ?? 0) > 1 ? `${l.nosProcess}|${l.kind}` : l.id))).size;
  const count = (s: LineState) => once(all.filter((l) => l.state === s));
  const activeCycle = all.filter((l) => l.state === "active" && l.cycle === cycle);
  const isAdmin = me.role === "admin";
  const actions = (ls: SaleLineRow[], joined: boolean, many: boolean): [string, () => void][] => {
    const l = ls[0]!;
    const a: [string, () => void][] = [];
    const mine = l.ownerId === me.id;
    const same = ls.every((x) => x.state === l.state);
    if (same) {
      if (l.state === "sold" && (mine || isAdmin)) a.push(["Submeter", () => setChange({ lines: ls, to: "activating" })]);
      if (l.state === "activating" && isAdmin && ls.every((x) => x.openPendencies === 0)) a.push(["Ativar", () => setChange({ lines: ls, to: "active" })]);
      if (l.state === "activating" && isAdmin) a.push(["Não ativada", () => setChange({ lines: ls, to: "not_activated" })]);
      if ((l.state === "sold" && (mine || isAdmin)) || (l.state === "activating" && isAdmin)) a.push(["Cancelar", () => setChange({ lines: ls, to: "cancelled" })]);
      if (l.state === "active" && isAdmin) a.push(["Chargeback", () => setChange({ lines: ls, to: "deactivated" })]);
      // 23/12/2026: desfazer uma ativação errada (justificação obrigatória).
      if (l.state === "active" && isAdmin && !ls.some((x) => x.fromRun)) a.push(["Voltar a Em ativação", () => setChange({ lines: ls, to: "activating" })]);
      // 23/12/2026: ciclo das comissões por exceção (Administrador, com justificação).
      if (l.state === "active" && isAdmin) a.push(["Mudar ciclo", () => setCyc(ls)]);
      if (l.state === "sold" || l.state === "activating") a.push(["Pendência", () => setPend(ls)]);
    }
    if (mine || isAdmin) a.push(["Serviços", () => setSvc(l)]);
    if (joined) a.push(["Separar linhas", () => setSplit((s) => new Set(s).add(l.saleId))]);
    else if (many) a.push(["Juntar linhas", () => setSplit((s) => { const n = new Set(s); n.delete(l.saleId); return n; })]);
    if (isAdmin && !joined) a.push(["Apagar linha", () => setDel(l)]);
    return a;
  };
  const rowsShown = useMemo(() => {
    const bySale = new Map<string, SaleLineRow[]>();
    for (const l of shown) bySale.set(l.saleId, [...(bySale.get(l.saleId) ?? []), l]);
    const out: { key: string; lines: SaleLineRow[]; joined: boolean; many: boolean }[] = [];
    for (const ls of bySale.values()) {
      if (ls.length > 1 && !split.has(ls[0]!.saleId)) out.push({ key: ls[0]!.saleId, lines: ls, joined: true, many: true });
      else for (const l of ls) out.push({ key: l.id, lines: [l], joined: false, many: ls.length > 1 });
    }
    return out;
  }, [shown, split]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader eyebrow="Cada linha vendida e o seu estado na NOS" title="Vendas e ativações" actions={isAdmin ? <div style={{ display: "flex", gap: 10 }}><button style={btn} onClick={() => setClaims(true)}>A reclamar à NOS</button><button style={btn} onClick={() => setNosRun(true)}>Importar RUN / CB</button><button style={btn} onClick={() => setNos(true)}>Importar processos NOS</button></div> : undefined} />
      <ErrorText>{err}</ErrorText>
      {(data?.toRegister.length ?? 0) > 0 && (
        <section style={{ ...card, padding: 18, display: "flex", flexDirection: "column", gap: 10, background: c.brandSoft }}>
          <b style={{ fontSize: 15 }}>Por registar ({data!.toRegister.length}) · oportunidades ganhas sem as linhas da venda</b>
          {data!.toRegister.map((o) => (
            <div key={o.id} style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 14 }}>
              <button style={{ ...btnLink, color: c.ink }} onClick={() => onOpenCompany(o.companyId)}>{nameCase(o.company)}</button>
              <span style={{ color: c.muted }}>{o.nif}{o.nosOp ? ` · OP ${o.nosOp}` : ""} · ganha a {fmtDate(o.closedAt)} · {o.owner}{o.soldValue ? ` · ${fmtEur(o.soldValue)}/mês` : ""}</span>
              <span style={{ flex: 1 }} />
              <button style={{ ...btnDark, height: 32 }} onClick={() => setRegister(o)}>Registar venda</button>
            </div>
          ))}
        </section>
      )}
      <div style={{ display: "flex", gap: 12 }}>
        <Kpi label="Vendidas" value={count("sold")} hint="por submeter à NOS" active={state === "sold"} onClick={() => setState(state === "sold" ? "" : "sold")} />
        <Kpi label="Em ativação" value={count("activating")} hint={`${once(all.filter((l) => l.openPendencies > 0))} com pendência`} active={state === "activating"} onClick={() => setState(state === "activating" ? "" : "activating")} />
        <Kpi label={`Ativas em ${cycle}`} value={once(activeCycle)} hint={fmtEur(activeCycle.reduce((a, l) => a + Number(l.value) * (l.walletKind === "FC" ? 0.5 : 1), 0)) + "/mês concluído"} />
        <Kpi label="Não ativadas e canceladas" value={count("not_activated") + count("cancelled")} hint="todas com motivo" />
      </div>
      <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, overflowX: "auto" }}>
        <div style={{ display: "flex", gap: 10, padding: 14, alignItems: "center", flexWrap: "wrap" }}>
          <div style={segWrap} role="tablist">
            <button role="tab" aria-selected={view === "processes"} style={segItem(view === "processes")} onClick={() => setView("processes")}>Processos NOS</button>
            <button role="tab" aria-selected={view === "lines"} style={segItem(view === "lines")} onClick={() => setView("lines")}>Linhas</button>
          </div>
          <input aria-label="Pesquisar vendas" style={{ ...input, flex: 1, minWidth: 220 }} placeholder={view === "processes" ? "Pesquisar por processo, NIF ou cliente" : "Pesquisar por NIF, empresa ou OP"} value={q} onChange={(e) => setQ(e.target.value)} />
          {view === "lines" && <div style={segWrap}>{FILTERS.map(([v, l]) => <button key={v} style={segItem(state === v)} onClick={() => setState(v)}>{l}</button>)}</div>}
          {view === "lines" && me.role !== "sales" && <select aria-label="Comercial" style={input} value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">Todos os comerciais</option>{owners.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>}
          {view === "lines" && <span style={{ fontSize: 13, color: c.muted }}>{rowsShown.length} vendas</span>}
        </div>
        {view === "processes" ? <NosProcessList q={q} isAdmin={isAdmin} owners={me.role === "sales" ? [] : owners} onOpen={setProc} onOpenCompany={onOpenCompany} /> : <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr><th style={th}>Empresa</th><th style={th}>Linha</th><th style={th}>Tipo</th><th style={{ ...th, textAlign: "right" }}>€/mês</th><th style={{ ...th, textAlign: "right" }}>Valor</th><th style={th}>Estado e ciclo</th><th style={th}>Comercial</th><th style={th} /></tr></thead>
          <tbody>
            {rowsShown.map(({ key, lines: ls, joined, many }) => {
              const l = ls[0]!;
              const sum = (f: (x: SaleLineRow) => string) => ls.reduce((a, x) => a + Number(f(x)), 0);
              const states = [...new Set(ls.map((x) => x.state))];
              const pend = ls.reduce((a, x) => a + x.openPendencies, 0);
              // 16/12/2026: processos com várias moradas — uma linha no ecrã com o contador (como no portal da NOS).
              const procs = [...new Set(ls.filter((x) => (x.nosSites ?? 0) > 1).map((x) => x.nosProcess!))];
              const sites = procs.map((pr) => { const all2 = all.filter((x) => x.nosProcess === pr && (x.nosSites ?? 0) > 1); return { n: all2[0]!.nosSites!, done: all2.filter((x) => x.state === "active").length }; });
              const kinds = [...new Map(ls.map((x) => [`${x.kind}${x.walletKind}`, x])).values()];
              const cycles = [...new Map(ls.filter((x) => x.cycle).map((x) => [`${x.commissionCycle ?? x.cycle}${x.activatedOn}`, x])).values()];
              return (
              <tr key={key}>
                <td style={{ ...td, minWidth: 190 }}><button style={{ ...btnLink, color: c.ink, fontWeight: 700, textAlign: "left" }} onClick={() => onOpenCompany(l.companyId)}>{nameCase(l.company)}</button><div style={{ fontSize: 12, color: c.muted }}>{l.nif}{l.nosOp ? ` · OP ${l.nosOp}` : ""}</div>
                  {[...new Set(ls.map((x) => x.nosProcess).filter(Boolean))].map((pr) => <button key={pr} style={{ ...btnLink, fontSize: 12, padding: 0 }} title="Abrir a ficha do processo" onClick={() => setProc(pr!)}>Processo {pr}</button>)}</td>
                <td style={{ ...td, minWidth: 170 }}>{lineLabel(l)}<div style={{ fontSize: 12, color: c.muted }}>{l.contractMonths} meses{ls.map((x) => (x.previousMonthly ? ` · ${joined ? `${x.kind} ` : ""}antes ${fmtEur(x.previousMonthly)}` : "")).join("")}{ls.map((x) => (x.monthsLeft != null ? ` · faltavam ${x.monthsLeft} meses` : "")).join("")}{many && !joined ? ((l.nosSites ?? 0) > 1 ? ` · morada ${l.nosSite}/${l.nosSites}` : " · linha separada") : ""}</div>
                  {joined && sites.map((st, i) => <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }} title="Moradas concluídas na NOS">
                    <span style={{ width: 70, height: 6, borderRadius: 3, background: c.selected, overflow: "hidden" }}><span style={{ display: "block", height: 6, width: `${(st.done / st.n) * 100}%`, background: c.ok }} /></span>
                    <b style={{ fontSize: 12 }}>{st.done}/{st.n}</b><span style={{ fontSize: 12, color: c.muted }}>moradas</span></div>)}</td>
                <td style={td}><span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>{kinds.map((x) => <Chip key={x.id}>{x.kind}{x.walletKind === "FC" ? " · FC" : ""}</Chip>)}</span></td>
                <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtEur(sum((x) => x.monthly))}{joined && <div style={{ fontSize: 12, color: c.muted }}>{ls.map((x) => fmtEur(x.monthly)).join(" + ")}</div>}</td>
                <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, whiteSpace: "nowrap" }}>{fmtEur(sum((x) => x.value))}<div style={{ fontSize: 11.5, fontWeight: 500, color: c.muted }} title={ls.some((x) => x.fromRun) ? "Valor da Receita Ponderada do RUN da NOS" : "Valor calculado pelo CRM até chegar o RUN"}>{ls.some((x) => x.fromRun) ? "valor do RUN" : "valor do CRM"}</div></td>
                <td style={td}>{states.map((st) => <div key={st}><Chip tone={STATE_TONE[st]}>{STATE_LABEL[st]}{states.length > 1 ? ` · ${ls.filter((x) => x.state === st).map((x) => ((x.nosSites ?? 0) > 1 ? `${x.kind} morada ${x.nosSite}` : x.kind)).join(", ")}` : ""}</Chip></div>)}{pend > 0 && <div style={{ fontSize: 12, color: c.warn, fontWeight: 700 }}>{pend} pendência{pend > 1 ? "s" : ""}</div>}{[...new Set(ls.map((x) => x.stateReason).filter(Boolean))].map((r) => <div key={r} style={{ fontSize: 12, color: c.muted }}>{r}</div>)}{cycles.map((x) => <div key={x.id} style={{ fontSize: 12, color: x.commissionCycle ? c.warn : c.muted, whiteSpace: "nowrap" }} title={x.commissionCycle ? `Exceção do Administrador: a ativação é do ${x.cycle}` : undefined}>{x.commissionCycle ?? x.cycle} · {fmtDate(x.activatedOn!)}{x.commissionCycle ? ` · exceção (NOS ${x.cycle})` : ""}</div>)}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{l.owner}</td>
                <td style={{ ...td, whiteSpace: "nowrap", textAlign: "right", paddingRight: 18 }}><RowActions items={actions(ls, joined, many)} /></td>
              </tr>
              );
            })}
            {!shown.length && <tr><td style={{ ...td, color: c.muted, textAlign: "center", padding: 28 }} colSpan={8}>{data ? "Sem linhas." : "A carregar…"}</td></tr>}
          </tbody>
        </table>}
      </section>
      {register && <SaleServicesDialog target={{ kind: "opp", opp: register }} onClose={() => setRegister(null)} onDone={() => { setRegister(null); load(); }} />}
      {cyc && <CycleDialog lines={cyc} onClose={() => setCyc(null)} onDone={() => { setCyc(null); load(); }} />}
      {proc && <NosProcessDialog process={proc} onClose={() => setProc(null)} />}
      {svc && <SaleServicesDialog target={{ kind: "sale", line: svc }} onClose={() => setSvc(null)} onDone={() => { setSvc(null); load(); }} />}
      {del && <DeleteLineDialog line={del} onClose={() => setDel(null)} onDone={() => { setDel(null); load(); }} />}
      {change && cat && <StateDialog lines={change.lines} to={change.to} cat={cat} onClose={() => setChange(null)} onDone={() => { setChange(null); load(); }} />}
      {pend && cat && <PendencyDialog line={pend[0]!} lineIds={pend.map((x) => x.id)} cat={cat} onClose={() => setPend(null)} onDone={() => { setPend(null); load(); }} />}
      {nos && <NosImportDialog onClose={() => { setNos(false); load(); }} />}
      {claims && <NosClaimsDialog onClose={() => setClaims(false)} />}
      {nosRun && <NosRunDialog onClose={() => { setNosRun(false); load(); }} />}
    </div>
  );
}

/**
 * Importar o ficheiro de processos da NOS (07/12/2026): atualiza pendentes e negócios concluídos das vendas do CRM.
 * Primeiro mostra o que muda; grava só com o código 2FA. Processos sem venda no CRM são ignorados.
 */
function NosImportDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<NosImport | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = (f: File, cd?: string) => { setBusy(true); setErr(""); api.nosProcesses(f, cd).then(setRes).catch((e) => setErr(e.message)).finally(() => setBusy(false)); };
  const s = res?.summary;
  const shown = res?.processes.filter((p) => p.changes.length || p.warnings.length) ?? [];
  return (
    <Modal title="Importar processos NOS" onClose={onClose} width={860}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {!res?.applied && (
          <p style={{ margin: 0, fontSize: 14, color: c.muted }}>
            Escolha o Excel «processo negócios» exportado da NOS. Atualiza as vendas que já estão no CRM: Concluído passa a Ativa (na data «Concluído em»), Em Curso a Em ativação, Pendente abre uma pendência com as observações da NOS.
            Cancelado <b>não cancela</b>: abre uma pendência para confirmar com o cliente. Os processos sem venda no CRM são ignorados.
          </p>
        )}
        <input type="file" accept=".xlsx" aria-label="Ficheiro da NOS" disabled={busy || !!res?.applied} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setRes(null); if (f) run(f); }} />
        {busy && <span style={{ fontSize: 14, color: c.muted }}>A analisar…</span>}
        <ErrorText>{err}</ErrorText>
        {s && (
          <>
            <div style={{ display: "flex", gap: 12 }}>
              <Kpi label="Processos no ficheiro" value={s.processes} hint={`${s.ignored} sem venda no CRM (ignorados)`} />
              <Kpi label="Ligados a vendas" value={s.linked} hint={s.unknown ? `${s.unknown} com estado desconhecido` : "pelo NIF e tipo, ou pelo Nº Processo"} />
              <Kpi label={res!.applied ? "Mudanças gravadas" : "Mudanças a gravar"} value={s.changes} hint={s.warnings ? `${s.warnings} ${s.warnings === 1 ? "aviso" : "avisos"} para ver à mão` : "sem avisos"} />
            </div>
            <div style={{ maxHeight: "40vh", overflowY: "auto", border: `1px solid ${c.line}`, borderRadius: 12 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead><tr><th style={th}>Processo</th><th style={th}>Empresa</th><th style={th}>NOS</th><th style={th}>O que muda no CRM</th></tr></thead>
                <tbody>
                  {shown.map((p) => (
                    <tr key={p.process}>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>{p.process}</td>
                      <td style={td}>{nameCase(p.name)}<div style={{ fontSize: 12, color: c.muted }}>{p.nif}</div></td>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>{p.stateText}<div style={{ fontSize: 12, color: c.muted }}>{p.kindText}</div></td>
                      <td style={td}>{p.changes.map((x, i) => <div key={i}>{x}</div>)}{p.warnings.map((x, i) => <div key={`w${i}`} style={{ color: c.warn, fontWeight: 700 }}>{x}</div>)}</td>
                    </tr>
                  ))}
                  {!shown.length && <tr><td colSpan={4} style={{ ...td, color: c.muted, textAlign: "center", padding: 22 }}>Nada a mudar: o CRM já está igual ao ficheiro.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "flex-end" }}>
          {res && !res.applied && s!.changes > 0 && (
            <>
              <Field label="Código 2FA"><input style={{ ...input, width: 120, textAlign: "center" }} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
              <button style={btnDark} disabled={busy || code.length !== 6} onClick={() => file && run(file, code)}>Gravar {s!.changes} mudanças</button>
            </>
          )}
          <button style={btn} onClick={onClose}>{res?.applied ? "Fechar" : "Cancelar"}</button>
        </div>
        {res?.applied && <b style={{ fontSize: 14, color: c.ok }}>Gravado. As mudanças ficam no histórico de cada linha e na ficha da empresa.</b>}
      </div>
    </Modal>
  );
}

const DEADLINE: Record<Pendency["deadline"], [string, "ok" | "warn" | "bad" | "neutral"]> = { ok: ["Dentro do prazo", "neutral"], soon: ["Prazo amanhã", "warn"], late: ["Fora de prazo", "bad"], slot: ["Próximo slot", "neutral"], resolved: ["Resolvida", "ok"] };

/** Pendências (negócios devolvidos pela NOS): contadores, lista com prazo e resolução. */
export function Pendencies({ me, onOpenCompany }: { me: User; onOpenCompany: (id: string) => void }) {
  const [rows, setRows] = useState<Pendency[] | null>(null);
  const [filter, setFilter] = useState<"open" | "late" | "soon" | "resolved" | "">("open");
  const [q, setQ] = useState("");
  const [resolve, setResolve] = useState<Pendency | null>(null);
  const [view, setView] = useState<"list" | "feedback">("list");
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const load = () => api.pendencies().then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const all = rows ?? [];
  const open = all.filter((p) => p.status === "open");
  const shown = all.filter((p) => (filter === "open" ? p.status === "open" : filter === "resolved" ? p.status === "resolved" : filter ? p.deadline === filter : true)
    && (!q.trim() || `${p.company} ${p.nif} ${p.typeLabel} ${p.detail ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader eyebrow="Negócios devolvidos pela NOS: a linha só ativa depois de resolvida" title="Pendências" />
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", gap: 12 }}>
        <Kpi label="Abertas" value={open.length} hint="em tratamento" active={filter === "open"} onClick={() => setFilter("open")} />
        <Kpi label="Prazo amanhã" value={open.filter((p) => p.deadline === "soon").length} hint="a resolver hoje" active={filter === "soon"} onClick={() => setFilter("soon")} />
        <Kpi label="Fora de prazo" value={open.filter((p) => p.deadline === "late").length} hint={me.role === "sales" ? "o Administrador também é avisado" : "comercial e Administrador avisados"} active={filter === "late"} onClick={() => setFilter("late")} />
        <Kpi label="Resolvidas" value={all.filter((p) => p.status === "resolved").length} active={filter === "resolved"} onClick={() => setFilter("resolved")} />
      </div>
      <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, overflowX: "auto" }}>
        <div style={{ display: "flex", gap: 10, padding: 14, alignItems: "center" }}>
          <div style={segWrap} role="tablist">
            <button role="tab" aria-selected={view === "list"} style={segItem(view === "list")} onClick={() => setView("list")}>Pendências</button>
            <button role="tab" aria-selected={view === "feedback"} style={segItem(view === "feedback")} onClick={() => setView("feedback")}>Feedback do backoffice</button>
          </div>
          <input aria-label="Pesquisar pendências" style={{ ...input, flex: 1 }} placeholder="Pesquisar por NIF, empresa ou detalhe" value={q} onChange={(e) => setQ(e.target.value)} />
          {view === "list" && <button style={btn} onClick={() => setFilter("")}>Ver todas</button>}
          {view === "list" && <span style={{ fontSize: 13, color: c.muted }}>{shown.length} resultados</span>}
        </div>
        {view === "feedback" ? <BackofficeFeedbackList scope="pendencies" q={q} onOpenCompany={onOpenCompany} /> : <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr><th style={th}>Empresa</th><th style={th}>Linha bloqueada</th><th style={th}>Tipo de pendência</th><th style={th}>Detalhe</th><th style={th}>Prazo</th><th style={th}>Estado</th><th style={th}>Comercial</th><th style={th} /></tr></thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id}>
                <td style={{ ...td, minWidth: 140, maxWidth: 200 }}><button style={{ ...btnLink, color: c.ink, fontWeight: 700, textAlign: "left" }} onClick={() => onOpenCompany(p.companyId)}>{nameCase(p.company)}</button></td>
                <td style={{ ...td, maxWidth: 170 }}>{p.kind} · {lineLabel(p)}</td>
                <td style={{ ...td, maxWidth: 200 }}>{p.typeLabel}</td>
                <td style={{ ...td, color: c.muted, minWidth: 150, maxWidth: 220 }}>{p.extState ? `Estado ${p.extState} · ${p.extNetwork}` : p.detail ?? "—"}{p.resolution && <div style={{ color: c.ok }}>{p.resolution}</div>}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{p.dueOn ? fmtDate(p.dueOn) : "Próximo slot"}<div style={{ fontSize: 12, color: c.muted }}>aberta a {fmtDate(p.openedOn)}</div></td>
                <td style={td}><Chip tone={DEADLINE[p.deadline][1]}>{DEADLINE[p.deadline][0]}</Chip></td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{p.owner}</td>
                <td style={{ ...td, paddingRight: 18 }}>{p.status === "open" && <button style={{ ...btn, height: 30, fontSize: 12.5 }} onClick={() => { setText(""); setResolve(p); }}>Resolver</button>}</td>
              </tr>
            ))}
            {!shown.length && <tr><td style={{ ...td, color: c.muted, textAlign: "center", padding: 28 }} colSpan={8}>{rows ? "Sem pendências." : "A carregar…"}</td></tr>}
          </tbody>
        </table>}
      </section>
      <span style={{ fontSize: 12, color: c.faint }}>As pendências abrem-se em Vendas e ativações, na linha bloqueada. Prazos em dias úteis (Configurações).</span>
      {resolve && (
        <Modal title={`Resolver · ${resolve.typeLabel}`} onClose={() => setResolve(null)}>
          <span style={{ fontSize: 13, color: c.muted, marginTop: -8 }}>{nameCase(resolve.company)} · {lineLabel(resolve)}</span>
          <Field label="Como ficou resolvida · obrigatório"><input style={input} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <ErrorText>{err}</ErrorText>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button style={btn} onClick={() => setResolve(null)}>Voltar</button>
            <button style={btnDark} disabled={!text.trim()} onClick={() => api.resolvePendency(resolve.id, text).then(() => { setResolve(null); load(); }).catch((e) => setErr(e.message))}>Resolver</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Separador «Vendas» da ficha da empresa: linhas vendidas, estado, ciclo e pendências desta empresa. */
export function CompanySales({ companyId }: { companyId: string }) {
  const [data, setData] = useState<{ lines: SaleLineRow[]; toRegister: ToRegister[] } | null>(null);
  const [pend, setPend] = useState<Pendency[]>([]);
  const [register, setRegister] = useState<ToRegister | null>(null);
  const [err, setErr] = useState("");
  const load = () => {
    api.sales({ companyId }).then(setData).catch((e) => setErr(e.message));
    api.pendencies(undefined, companyId).then(setPend).catch(() => undefined);
  };
  useEffect(load, [companyId]);
  if (!data) return <section style={{ ...card, padding: 24, color: c.muted }}>{err ? <ErrorText>{err}</ErrorText> : "A carregar…"}</section>;
  const active = data.lines.filter((l) => l.state === "active");
  const open = pend.filter((p) => p.status === "open");
  const sum = active.reduce((a, l) => a + Number(l.value) * (l.walletKind === "FC" ? 0.5 : 1), 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {data.toRegister.map((o) => (
        <section key={o.id} style={{ ...card, padding: 14, background: c.brandSoft, display: "flex", alignItems: "center", gap: 12, fontSize: 13 }}>
          <span style={{ flex: 1 }}><b>Venda por registar</b> · {o.nosOp ? `OP ${o.nosOp} · ` : ""}ganha a {fmtDate(o.closedAt)} · {o.owner}</span>
          <button style={{ ...btnDark, height: 32 }} onClick={() => setRegister(o)}>Registar venda</button>
        </section>
      ))}
      <div style={{ display: "flex", gap: 10 }}>
        <Kpi label="Linhas ativas" value={active.length} hint={`${fmtEur(sum)}/mês concluído`} />
        <Kpi label="Em curso" value={data.lines.filter((l) => l.state === "sold" || l.state === "activating").length} hint="vendidas e em ativação" />
        <Kpi label="Pendências abertas" value={open.length} hint={open.some((p) => p.deadline === "late") ? "há fora de prazo" : "dentro do prazo"} />
      </div>
      <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr><th style={th}>Linha</th><th style={th}>Tipo</th><th style={{ ...th, textAlign: "right" }}>€/mês</th><th style={{ ...th, textAlign: "right" }}>Valor</th><th style={th}>Estado e ciclo</th><th style={th}>Comercial</th></tr></thead>
          <tbody>
            {data.lines.map((l) => (
              <tr key={l.id}>
                <td style={td}>{lineLabel(l)}<div style={{ fontSize: 12, color: c.muted }}>{l.nosOp ? `OP ${l.nosOp} · ` : ""}{fmtDate(l.createdAt)} · {l.contractMonths} meses</div></td>
                <td style={td}><Chip>{l.kind}{l.walletKind === "FC" ? " · FC" : ""}</Chip></td>
                <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{fmtEur(l.monthly)}</td>
                <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", fontWeight: 700 }}>{fmtEur(l.value)}</td>
                <td style={td}><Chip tone={STATE_TONE[l.state]}>{STATE_LABEL[l.state]}</Chip>{l.stateReason && <div style={{ fontSize: 12, color: c.muted }}>{l.stateReason}</div>}{l.cycle && <div style={{ fontSize: 12, color: c.muted, whiteSpace: "nowrap" }}>{l.cycle} · {fmtDate(l.activatedOn!)}</div>}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{l.owner}</td>
              </tr>
            ))}
            {!data.lines.length && <tr><td style={{ ...td, color: c.muted, textAlign: "center", padding: 24 }} colSpan={6}>Sem vendas registadas.</td></tr>}
          </tbody>
        </table>
      </section>
      {pend.length > 0 && (
        <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
          <b style={{ fontSize: 14 }}>Pendências</b>
          {pend.map((p) => (
            <div key={p.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13, borderTop: `1px solid ${c.line}`, paddingTop: 8 }}>
              <span style={{ flex: 1 }}><b>{p.typeLabel}</b> · {p.kind} {lineLabel(p)}<div style={{ color: c.muted }}>{p.extState ? `Estado ${p.extState} · ${p.extNetwork}` : p.detail ?? ""}{p.resolution ? ` · ${p.resolution}` : ""}</div></span>
              <span style={{ whiteSpace: "nowrap", color: c.muted }}>{p.dueOn ? `prazo ${fmtDate(p.dueOn)}` : "Próximo slot"}</span>
              <Chip tone={DEADLINE[p.deadline][1]}>{DEADLINE[p.deadline][0]}</Chip>
            </div>
          ))}
          <span style={{ fontSize: 12, color: c.muted }}>Para mudar estados ou resolver pendências: Vendas e ativações / Pendências.</span>
        </section>
      )}
      {register && <SaleServicesDialog target={{ kind: "opp", opp: register }} onClose={() => setRegister(null)} onDone={() => { setRegister(null); load(); }} />}
    </div>
  );
}

const DEAL_TONE = (s: string): "neutral" | "ok" | "warn" | "bad" => { const t = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return t.startsWith("conclu") ? "ok" : t.startsWith("pend") ? "warn" : t.startsWith("cancel") || t.startsWith("anul") ? "bad" : "neutral"; };

/** 23/12/2026 (Leonardo): ficha do processo NOS — o que o último ficheiro trouxe, os negócios, as linhas do CRM e o histórico. Só leitura. */
export function NosProcessDialog({ process, onClose }: { process: string; onClose: () => void }) {
  const [d, setD] = useState<NosProcessSheet | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.nosProcess(process).then(setD).catch((e) => setErr(e.message)); }, [process]);
  const f = new Map(d?.fields ?? []);
  const done = d ? d.deals.filter((x) => DEAL_TONE(x.state) === "ok").length : 0;
  const head = (k: string) => f.get(k) ?? "";
  const main = ["Nº Processo", "Processo", "NIF Cliente", "Nome Cliente", "Estado Processo", "Negócios", "Tipo Movimento", "Comercial", "Data Criação Processo"];
  return (
    <Modal title={`Processo ${process}`} onClose={onClose} width={860}>
      <ErrorText>{err}</ErrorText>
      {!d && !err && <span style={{ color: c.muted }}>A carregar…</span>}
      {d && <>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: -8 }}>
          {head("Estado Processo") && <Chip tone={DEAL_TONE(head("Estado Processo"))}>{head("Estado Processo")}</Chip>}
          {d.deals.length > 0 && <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 90, height: 6, borderRadius: 3, background: c.selected, overflow: "hidden" }}><span style={{ display: "block", height: 6, width: `${(done / d.deals.length) * 100}%`, background: c.ok }} /></span>
            <b style={{ fontSize: 13 }}>{head("Negócios") || `${done}/${d.deals.length}`}</b><span style={{ fontSize: 13, color: c.muted }}>negócios concluídos</span></span>}
          {d.updatedAt && <span style={{ fontSize: 12.5, color: c.muted, marginLeft: "auto" }}>Atualizado pela importação de {new Date(d.updatedAt).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "short", timeStyle: "short" })}</span>}
        </div>
        {!d.fields.length && <span style={{ color: c.muted, fontSize: 13.5 }}>Ainda não há dados deste processo: aparecem na próxima importação dos processos da NOS.</span>}
        {d.fields.length > 0 && <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "12px 18px" }}>
          {[...main.filter((k) => f.has(k)), ...d.fields.map(([k]) => k).filter((k) => !main.includes(k))].map((k) => (
            <div key={k} style={{ minWidth: 0 }}><div style={{ fontSize: 12, color: c.muted }}>{k}</div><div style={{ fontSize: 14, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{f.get(k)}</div></div>))}
        </div>}
        {d.deals.length > 0 && <div><h3 style={{ margin: "4px 0 8px", fontSize: 15 }}>Negócios</h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead><tr><th style={th}>#</th><th style={th}>Tarifário</th><th style={th}>Estado</th><th style={th}>Concluído em</th><th style={th}>Instalação</th><th style={th}>Subestado</th><th style={th}>Observações</th></tr></thead>
            <tbody>{d.deals.map((x, i) => <tr key={i}><td style={td}>{i + 1}</td><td style={td}>{x.tariff || "—"}</td><td style={td}>{x.state ? <Chip tone={DEAL_TONE(x.state)}>{x.state}</Chip> : "—"}</td><td style={td}>{x.concludedAt || "—"}</td><td style={td}>{x.installedOn || "—"}</td><td style={td}>{x.substate || "—"}</td><td style={{ ...td, whiteSpace: "pre-wrap" }}>{x.notes || "—"}</td></tr>)}</tbody>
          </table></div>}
        {d.lines.length > 0 && <div><h3 style={{ margin: "4px 0 8px", fontSize: 15 }}>No CRM</h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead><tr><th style={th}>Linha</th><th style={th}>Tipo</th><th style={{ ...th, textAlign: "right" }}>€/mês</th><th style={th}>Estado e ciclo</th><th style={th}>Comercial</th></tr></thead>
            <tbody>{d.lines.map((l) => <tr key={l.id}><td style={td}>{l.productName}{(l.nosSites ?? 0) > 1 ? ` · morada ${l.nosSite}/${l.nosSites}` : ""}{l.nosOp ? <div style={{ fontSize: 12, color: c.muted }}>OP {l.nosOp}</div> : null}</td><td style={td}>{l.kind}</td><td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtEur(l.monthly)}</td><td style={td}><Chip tone={STATE_TONE[l.state]}>{l.stateLabel}</Chip>{l.cycle && <div style={{ fontSize: 12, color: c.muted }}>{l.cycle}{l.activatedOn ? ` · ${fmtDate(l.activatedOn)}` : ""}</div>}</td><td style={td}>{l.owner}</td></tr>)}</tbody>
          </table></div>}
        <div><h3 style={{ margin: "4px 0 8px", fontSize: 15 }}>Feedback do backoffice</h3>
          {!d.feedback.length && <span style={{ color: c.muted, fontSize: 13.5 }}>Ainda sem feedback.</span>}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>{d.feedback.map((x, i) => <div key={i} style={{ borderLeft: `3px solid ${c.selected}`, paddingLeft: 10 }}>
            <div style={{ fontSize: 12.5, color: c.muted }}>{new Date(x.at).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "short", timeStyle: "short" })}{x.user ? ` · ${x.user}` : ""}</div>
            <div style={{ fontSize: 13.5 }}>{FB_KIND[x.kind as keyof typeof FB_KIND] && <Chip tone={FB_KIND[x.kind as keyof typeof FB_KIND][1]}>{FB_KIND[x.kind as keyof typeof FB_KIND][0]}</Chip>} <span style={{ whiteSpace: "pre-wrap" }}>{x.text}</span></div></div>)}</div></div>
        {d.lastChange && <div style={{ fontSize: 12.5, color: c.muted }}>Última alteração na importação: {new Date(d.lastChange.at).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "short", timeStyle: "short" })}{d.lastChange.user ? ` · ${d.lastChange.user}` : ""} — {d.lastChange.changes.join(" · ")}</div>}
      </>}
      <div style={{ display: "flex", justifyContent: "flex-end" }}><button style={btn} onClick={onClose}>Fechar</button></div>
    </Modal>
  );
}

const PROC_FILTERS: [string, string][] = [["", "Todos"], ["pending", "Pendentes"], ["in_progress", "Em curso"], ["concluded", "Concluídos"], ["cancelled", "Cancelados"]];
const KIND_FILTERS: [string, string][] = [["", "Todos os tipos"], ["NN", "NN"], ["XSell", "XSell"], ["Upsell", "Upsell"], ["FID", "FID"]];
const PROC_TONE: Record<string, "neutral" | "ok" | "warn" | "bad"> = { concluded: "ok", in_progress: "neutral", pending: "warn", cancelled: "bad" };

/** 23/12/2026 (Leonardo): lista dos processos NOS, como no portal — estado, contador de negócios, instalação e ligação ao CRM. */
function NosProcessList({ q, isAdmin, owners, onOpen, onOpenCompany }: { q: string; isAdmin: boolean; owners: [string, string][]; onOpen: (p: string) => void; onOpenCompany: (id: string) => void }) {
  const [state, setState] = useState("");
  const [crm, setCrm] = useState("");
  // 28/12/2026 (Leonardo): filtros por ciclo de venda, ciclo de ativação, tipo de venda e (Administrador e Chefe de Equipa) comercial.
  const [saleCycle, setSaleCycle] = useState("");
  const [activationCycle, setActivationCycle] = useState("");
  const [kind, setKind] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const nowIdx = cycleIndexOf(cycleForDate(new Date()).label)!;
  const cycleOpts = Array.from({ length: 10 }, (_, i) => cycleFromIndex(nowIdx - i).label);
  const [minValue, setMinValue] = useState("");
  const [maxValue, setMaxValue] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const num = (v: string) => (v.trim() ? String(Number(v.replace(/\./g, "").replace(",", "."))) : undefined);
  const f = { q, state, crm, saleCycle, activationCycle, kind, ownerId, minValue: num(minValue), maxValue: num(maxValue) };
  const active = [saleCycle, activationCycle, kind, ownerId, crm, minValue, maxValue].filter(Boolean).length;
  const clear = () => { setSaleCycle(""); setActivationCycle(""); setKind(""); setOwnerId(""); setCrm(""); setMinValue(""); setMaxValue(""); };
  const [rows, setRows] = useState<NosProcessRow[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { const t = setTimeout(() => api.nosProcessList(f).then((r) => setRows(r.processes)).catch((e) => setErr(e.message)), 250); return () => clearTimeout(t); }, [q, state, crm, saleCycle, activationCycle, kind, ownerId, minValue, maxValue]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: "0 18px" }}>
        <div style={segWrap}>{PROC_FILTERS.map(([v, l]) => <button key={v} style={segItem(state === v)} onClick={() => setState(v)}>{l}</button>)}</div>
        <button style={{ ...btn, ...(active ? { borderColor: c.accent, color: c.accent } : {}) }} aria-expanded={showFilters} onClick={() => setShowFilters((x) => !x)}>Filtros{active ? ` (${active})` : ""}</button>
        {active > 0 && <button style={btnLink} onClick={clear}>Limpar filtros</button>}
        <span style={{ fontSize: 13, color: c.muted }}>{rows ? `${rows.length} processos` : ""}</span>
        <button style={{ ...btn, marginLeft: "auto" }} disabled={!rows?.length} title="Um negócio por linha, com os filtros escolhidos" onClick={() => api.exportNosProcesses(f).catch((e) => setErr(e.message))}>Exportar Excel</button>
      </div>
      {showFilters && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "0 18px", padding: 12, borderRadius: 12, background: c.fill }}>
          <div style={segWrap}>{KIND_FILTERS.map(([v, l]) => <button key={v} style={segItem(kind === v)} onClick={() => setKind(v)}>{l}</button>)}</div>
          <select aria-label="Ciclo de venda" style={input} value={saleCycle} onChange={(e) => setSaleCycle(e.target.value)}><option value="">Ciclo de venda: todos</option>{cycleOpts.map((x) => <option key={x} value={x}>Venda em {x}</option>)}</select>
          <select aria-label="Ciclo de ativação" style={input} value={activationCycle} onChange={(e) => setActivationCycle(e.target.value)}><option value="">Ciclo de ativação: todos</option>{cycleOpts.map((x) => <option key={x} value={x}>Ativação em {x}</option>)}</select>
          {owners.length > 0 && <select aria-label="Comercial" style={input} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}><option value="">Todos os comerciais</option>{owners.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>}
          {isAdmin && <select aria-label="Venda no CRM" style={input} value={crm} onChange={(e) => setCrm(e.target.value)}><option value="">Com e sem venda no CRM</option><option value="with">Com venda no CRM</option><option value="without">Sem venda no CRM</option></select>}
          <input aria-label="Mensalidade mínima" style={{ ...input, width: 190 }} inputMode="decimal" placeholder="Mensalidade de (€)" value={minValue} onChange={(e) => setMinValue(e.target.value)} />
          <input aria-label="Mensalidade máxima" style={{ ...input, width: 150 }} inputMode="decimal" placeholder="até (€)" value={maxValue} onChange={(e) => setMaxValue(e.target.value)} />
        </div>}
      <ErrorText>{err}</ErrorText>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead><tr><th style={th}>Processo</th><th style={th}>Cliente</th><th style={th}>Tipo</th><th style={th}>Estado</th><th style={th}>Negócios</th><th style={th}>Instalação</th><th style={th}>No CRM</th><th style={{ ...th, textAlign: "right" }}>Mensalidade</th><th style={th}>Comercial</th></tr></thead>
        <tbody>
          {(rows ?? []).map((r) => (
            <tr key={r.process}>
              <td style={td}><button style={{ ...btnLink, fontWeight: 700 }} onClick={() => onOpen(r.process)}>{r.process}</button>{r.createdText && <div style={{ fontSize: 12, color: c.muted }}>criado {r.createdText.slice(0, 10)}</div>}<div style={{ fontSize: 12, color: c.muted, whiteSpace: "nowrap" }}>{r.saleCycle ? `venda ${r.saleCycle}` : ""}{r.activationCycles.length ? ` · ativação ${r.activationCycles.join(", ")}` : ""}</div></td>
              <td style={{ ...td, minWidth: 180 }}>{r.companyId ? <button style={{ ...btnLink, color: c.ink, fontWeight: 600, textAlign: "left" }} onClick={() => onOpenCompany(r.companyId!)}>{nameCase(r.name || r.nif)}</button> : nameCase(r.name || r.nif)}<div style={{ fontSize: 12, color: c.muted }}>{r.nif}</div></td>
              <td style={td}>{r.kind ? <Chip>{r.kind}</Chip> : (r.kindText || "—")}{r.kindMismatch && <div style={{ fontSize: 12, color: c.warn, fontWeight: 600 }} title="O tipo é o do CRM. Mude à mão se a NOS tiver razão.">NOS: {r.nosKind}</div>}</td>
              <td style={td}>{r.stateText ? <Chip tone={r.state ? PROC_TONE[r.state] : "neutral"}>{r.stateText}</Chip> : "—"}</td>
              <td style={td}>{r.deals > 0 ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 54, height: 6, borderRadius: 3, background: c.selected, overflow: "hidden" }}><span style={{ display: "block", height: 6, width: `${(r.dealsDone / r.deals) * 100}%`, background: c.ok }} /></span><b style={{ fontSize: 12.5 }}>{r.dealsDone}/{r.deals}</b></span> : "—"}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>{r.nextInstall || "—"}</td>
              <td style={td}>{r.crmLines ? r.crmStates.join(", ") : <span style={{ color: c.warn, fontWeight: 600 }}>Sem venda</span>}</td>
              <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{r.monthly != null ? fmtEur(r.monthly) : "—"}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>{r.crmOwners.join(", ") || r.partnerOwner || "—"}</td>
            </tr>))}
          {rows && !rows.length && <tr><td style={{ ...td, color: c.muted, textAlign: "center", padding: 28 }} colSpan={8}>Sem processos. Aparecem depois de importar o ficheiro dos processos da NOS.</td></tr>}
          {!rows && !err && <tr><td style={{ ...td, color: c.muted, textAlign: "center", padding: 28 }} colSpan={8}>A carregar…</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** 23/12/2026 (Leonardo): por exceção, a linha conta noutro ciclo das comissões. O ciclo da NOS (ativação) não muda. */
function CycleDialog({ lines, onClose, onDone }: { lines: SaleLineRow[]; onClose: () => void; onDone: () => void }) {
  const l = lines[0]!;
  const now = cycleIndexOf(cycleForDate(new Date()).label)!;
  const options = Array.from({ length: 6 }, (_, i) => cycleFromIndex(now - i).label);
  const current = l.commissionCycle ?? l.cycle!;
  const [to, setTo] = useState(options.find((o) => o !== current) ?? "");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Mudar ciclo · ${lineLabel(l)}`} onClose={onClose}>
      <span style={{ fontSize: 13, color: c.muted, marginTop: -8 }}>{nameCase(l.company)} · ativada a {fmtDate(l.activatedOn!)} (ciclo da NOS {l.cycle}) · conta agora em <b>{current}</b></span>
      <span style={{ fontSize: 12.5, color: c.muted }}>Exceção: a linha passa a contar nas comissões do ciclo escolhido. O RUN e os chargebacks continuam ligados ao ciclo da NOS. Ciclos já apurados não se mudam.</span>
      <Field label="Contar no ciclo"><select aria-label="Ciclo" style={input} value={to} onChange={(e) => setTo(e.target.value)}>
        {options.filter((o) => o !== current).map((o) => <option key={o} value={o}>{o}{o === l.cycle ? " (ciclo da ativação)" : ""}</option>)}</select></Field>
      <Field label="Justificação · obrigatória"><input style={input} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: a NOS ativou no ciclo seguinte por atraso de instalação" /></Field>
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button style={btn} onClick={onClose}>Voltar</button>
        <button style={btnDark} disabled={!to || note.trim().length < 5 || busy} onClick={async () => { setBusy(true); try { for (const x of lines) await api.setLineCycle(x.id, to === x.cycle ? null : to, note.trim()); onDone(); } catch (e) { setErr((e as Error).message); setBusy(false); } }}>Confirmar</button>
      </div>
    </Modal>
  );
}
