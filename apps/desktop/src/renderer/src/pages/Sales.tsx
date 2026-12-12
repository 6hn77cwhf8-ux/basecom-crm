import { useEffect, useMemo, useState } from "react";
import { cycleForDate, isIncompleteFid, lineValue, PRODUCT_GROUP_LABEL, type ProductGroup } from "@basecom/shared";
import { api, type LineState, type NosImport, type Pendency, type SaleCatalog, type SaleLineDraft, type SaleLineRow, type ToRegister, type User } from "../api";
import { btn, btnDark, btnLink, c, card, Chip, ErrorText, euroTyping, parseEuroText, Field, fmtDate, fmtEur, input, Kpi, nameCase, PageHeader, segItem, segWrap, td, th } from "../ui";
import { Modal } from "./Wallet";
import { NosClaimsDialog, NosRunDialog } from "./NosRun";

/** Vendas (Arranque B, 07/12/2026): registar a venda, Vendas e ativações e Pendências. */

export const STATE_LABEL: Record<LineState, string> = { sold: "Vendida", activating: "Em ativação", active: "Ativa", deactivated: "Desativada", cancelled: "Cancelada", not_activated: "Não ativada" };
const STATE_TONE: Record<LineState, "neutral" | "ok" | "warn" | "bad"> = { sold: "neutral", activating: "warn", active: "ok", deactivated: "bad", cancelled: "bad", not_activated: "bad" };
const KINDS = ["NN", "XSell", "FID", "Upsell"] as const;
const parseEur = parseEuroText;
const lineLabel = (l: { productName: string; option: string | null; quantity: number }) => `${l.productName}${l.option ? ` ${l.option}` : ""}${l.quantity > 1 ? ` × ${l.quantity}` : ""}`;

type Draft = { kind: SaleLineDraft["kind"]; productId: string; option: string; quantity: string; monthly: string; previous: string; contract: 24 | 36; left: string };
const emptyDraft = (kind: Draft["kind"] = "NN"): Draft => ({ kind, productId: "", option: "", quantity: "1", monthly: "", previous: "", contract: 24, left: "" });
const fmt2 = (n: number) => n.toFixed(2).replace(".", ",");

function toLine(d: Draft): SaleLineDraft {
  return { kind: d.kind, productId: d.productId, option: d.option || null, quantity: Number(d.quantity) || 0, monthly: parseEur(d.monthly), previousMonthly: d.kind === "XSell" || d.kind === "Upsell" ? parseEur(d.previous) : null, contractMonths: d.contract, monthsLeft: d.kind === "FID" ? (d.left === "" ? NaN : Number(d.left)) : null };
}

/**
 * Registar venda (07/12): logo a seguir ao «Ganha». Uma linha por produto, com quantidade nos que a levam;
 * mensalidade = total da linha; XSell/Upsell com a mensalidade de antes; FID com os meses que faltavam cumprir.
 */
export function RegisterSale({ opp, onClose, onDone }: { opp: { id: string; company: string; nosOp?: string | null; soldTypes?: Record<string, number> | null }; onClose: () => void; onDone: () => void }) {
  const [cat, setCat] = useState<SaleCatalog | null>(null);
  const [rows, setRows] = useState<Draft[]>(() => {
    const kinds = Object.keys(opp.soldTypes ?? {}) as Draft["kind"][];
    return kinds.length ? kinds.map((k) => emptyDraft(k)) : [emptyDraft()];
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.saleCatalog().then(setCat).catch((e) => setErr(e.message));
    // Já registada (ainda tudo «Vendida»): abre com as linhas gravadas para corrigir.
    api.saleOf(opp.id).then((s) => {
      if (s?.lines.length) setRows(s.lines.map((l) => ({ kind: l.kind, productId: l.productId, option: l.option ?? "", quantity: String(l.quantity), monthly: fmt2(Number(l.monthly)), previous: l.previousMonthly ? fmt2(Number(l.previousMonthly)) : "", contract: l.contractMonths, left: l.monthsLeft == null ? "" : String(l.monthsLeft) })));
    }).catch(() => undefined);
  }, [opp.id]);
  const products = (cat?.products ?? []).filter((p) => p.active);
  const groups = [...new Set(products.map((p) => p.group))];
  const set = (i: number, patch: Partial<Draft>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const lines = rows.map(toLine);
  const rules = { fidDivisor: cat?.fidDivisor ?? 15 };
  const values = lines.map((l) => (Number.isFinite(l.monthly) && (l.kind !== "FID" || Number.isFinite(l.monthsLeft)) && (l.kind === "NN" || l.kind === "FID" || Number.isFinite(l.previousMonthly)) ? lineValue(l, rules) : null));
  const total = values.reduce<number>((a, v) => a + (v ?? 0), 0);
  const ganha = Object.values(opp.soldTypes ?? {}).reduce((a, v) => a + Number(v), 0);
  const save = () => { setBusy(true); setErr(""); api.registerSale(opp.id, lines).then(onDone).catch((e) => setErr(e.message)).finally(() => setBusy(false)); };
  const small = { ...input, height: 36 };
  return (
    <Modal title={`Registar venda · ${nameCase(opp.company)}`} onClose={onClose} width={1080}>
      <span style={{ fontSize: 13, color: c.muted, marginTop: -8 }}>{opp.nosOp ? <>OP <b style={{ color: c.ink }}>{opp.nosOp}</b> · </> : null}Uma linha por produto. A mensalidade é o total da linha. A venda só conta quando a linha ficar <b>Ativa</b>, no ciclo da data de ativação.</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows.map((r, i) => {
          const p = products.find((x) => x.id === r.productId);
          const up = r.kind === "XSell" || r.kind === "Upsell";
          const v = values[i];
          return (
            <div key={i} style={{ ...card, padding: 14, display: "grid", gridTemplateColumns: "90px minmax(150px, 1.5fr) 100px 64px 96px 96px 112px 108px 36px", gap: 8, alignItems: "end" }}>
              <Field label="Tipo"><select aria-label={`Tipo da linha ${i + 1}`} style={small} value={r.kind} onChange={(e) => set(i, { kind: e.target.value as Draft["kind"] })}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></Field>
              <Field label="Produto">
                <select aria-label={`Produto da linha ${i + 1}`} style={small} value={r.productId} onChange={(e) => { const np = products.find((x) => x.id === e.target.value); set(i, { productId: e.target.value, option: np?.options?.[0] ?? "", quantity: np?.quantity ? r.quantity : "1" }); }}>
                  <option value="">Escolher…</option>
                  {groups.map((g) => <optgroup key={g} label={PRODUCT_GROUP_LABEL[g as ProductGroup] ?? g}>{products.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id} title={x.note}>{x.name}</option>)}</optgroup>)}
                </select>
              </Field>
              {p?.options?.length ? <Field label="Velocidade"><select aria-label={`Velocidade da linha ${i + 1}`} style={small} value={r.option} onChange={(e) => set(i, { option: e.target.value })}>{p.options.map((o) => <option key={o}>{o}</option>)}</select></Field> : <span />}
              {p?.quantity ? <Field label="Quant."><input aria-label={`Quantidade da linha ${i + 1}`} style={small} inputMode="numeric" value={r.quantity} onChange={(e) => set(i, { quantity: e.target.value.replace(/\D/g, "") })} /></Field> : <span />}
              <Field label={up ? "Nova €/mês" : "€/mês"}><input aria-label={`Mensalidade da linha ${i + 1}`} style={small} inputMode="decimal" placeholder="0,00" value={r.monthly} onChange={(e) => set(i, { monthly: euroTyping(e.target.value) })} /></Field>
              {up ? <Field label="Antes €/mês"><input aria-label={`Mensalidade anterior da linha ${i + 1}`} style={small} inputMode="decimal" placeholder="0,00" value={r.previous} onChange={(e) => set(i, { previous: euroTyping(e.target.value) })} /></Field>
                : r.kind === "FID" ? <Field label="Faltavam (meses)"><input aria-label={`Meses por cumprir da linha ${i + 1}`} style={small} inputMode="numeric" value={r.left} onChange={(e) => set(i, { left: e.target.value.replace(/\D/g, "") })} /></Field> : <span />}
              <Field label="Fidelização"><select aria-label={`Fidelização da linha ${i + 1}`} style={small} value={r.contract} onChange={(e) => set(i, { contract: Number(e.target.value) as 24 | 36 })}><option value={24}>24 meses</option><option value={36}>36 meses</option></select></Field>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 12, color: c.muted, paddingBottom: 4 }}>
                <span>Valor</span>
                <b style={{ fontSize: 15, color: c.ink, fontVariantNumeric: "tabular-nums" }}>{v == null ? "—" : fmtEur(v)}</b>
                {v != null && isIncompleteFid(lines[i]!, rules) && <span style={{ color: c.warn, fontWeight: 700 }}>FID incompleta</span>}
              </div>
              <button aria-label={`Tirar a linha ${i + 1}`} title="Tirar a linha" style={{ ...btn, width: 36, padding: 0, alignSelf: "end" }} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>×</button>
            </div>
          );
        })}
        <button style={{ ...btnLink, alignSelf: "flex-start" }} onClick={() => setRows((rs) => [...rs, emptyDraft(rs[rs.length - 1]?.kind)])}>+ Acrescentar linha</button>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span style={{ fontSize: 14 }}>Valor previsto: <b style={{ fontVariantNumeric: "tabular-nums" }}>{fmtEur(total)}</b>/mês{ganha > 0 && <span style={{ color: c.muted }}> · no Ganha: {fmtEur(ganha)}</span>}</span>
        <span style={{ fontSize: 12, color: c.faint }}>XSell e Upsell contam só o aumento. FID conta inteira com 15 ou mais meses ganhos.</span>
      </div>
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button style={btn} onClick={onClose}>Registar depois</button>
        <button style={btnDark} disabled={busy || !cat} onClick={save}>Gravar venda</button>
      </div>
    </Modal>
  );
}

/** Mudar o estado de uma linha: o comercial submete; o resto é do Administrador (motivo obrigatório nos estados finais). */
function StateDialog({ line, to, cat, onClose, onDone }: { line: SaleLineRow; to: LineState; cat: SaleCatalog; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [err, setErr] = useState("");
  const reasons = to === "cancelled" || to === "not_activated" || to === "deactivated" ? cat.reasons[to] : [];
  const ok = (!reasons.length || (!!reason && (reason !== "Outro" || note.trim()))) && (to !== "active" || !!date);
  return (
    <Modal title={`${STATE_LABEL[to]} · ${lineLabel(line)}`} onClose={onClose}>
      <span style={{ fontSize: 13, color: c.muted, marginTop: -8 }}>{nameCase(line.company)} · {line.kind} · {fmtEur(line.monthly)}/mês</span>
      {to === "active" && <Field label="Data de ativação · conta no ciclo desta data"><input type="date" aria-label="Data de ativação" style={input} value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />{date && <span style={{ fontSize: 12, color: c.muted }}>Ciclo {cycleForDate(new Date(`${date}T12:00:00Z`)).label}</span>}</Field>}
      {reasons.length > 0 && <Field label="Motivo · obrigatório"><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{reasons.map((r) => <button key={r} onClick={() => setReason(r)} style={{ ...btn, height: 32, fontSize: 12.5, background: reason === r ? c.button : c.fill, color: reason === r ? c.onInk : c.ink }}>{r}</button>)}</div></Field>}
      {reason === "Má atuação comercial" && <span style={{ fontSize: 12, color: c.muted }}>Serve só para análise; não mexe na comissão. Subcategorias: {cat.reasons.badConduct.join(" · ")} (escreva na nota).</span>}
      <Field label={reason === "Outro" ? "Nota · obrigatória" : "Nota (opcional)"}><input style={input} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button style={btn} onClick={onClose}>Voltar</button>
        <button style={btnDark} disabled={!ok} onClick={() => api.changeLineState(line.id, { to, reason: reason || null, note: note || null, activatedOn: to === "active" ? date : null }).then(onDone).catch((e) => setErr(e.message))}>Confirmar</button>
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
export function PendencyDialog({ line, cat, onClose, onDone }: { line: { id: string; productName: string; option: string | null; quantity: number; company: string }; cat: SaleCatalog; onClose: () => void; onDone: () => void }) {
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
        <button style={btnDark} disabled={!ok} onClick={() => api.openPendency(line.id, { typeId, detail: detail || null, extState: ext.state || null, extNetwork: ext.network || null }).then(onDone).catch((e) => setErr(e.message))}>Abrir pendência</button>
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
  const [change, setChange] = useState<{ line: SaleLineRow; to: LineState } | null>(null);
  const [pend, setPend] = useState<SaleLineRow | null>(null);
  const [del, setDel] = useState<SaleLineRow | null>(null);
  const [nos, setNos] = useState(false);
  const [nosRun, setNosRun] = useState(false);
  const [claims, setClaims] = useState(false);
  const load = () => api.sales().then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); api.saleCatalog().then(setCat).catch(() => undefined); }, []);
  const cycle = cycleForDate(new Date()).label;
  const all = data?.lines ?? [];
  const owners = useMemo(() => [...new Map(all.map((l) => [l.ownerId, l.owner])).entries()], [all]);
  const shown = all.filter((l) => (!state || l.state === state) && (!owner || l.ownerId === owner) && (!q.trim() || `${l.company} ${l.nif} ${l.nosOp ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())));
  const count = (s: LineState) => all.filter((l) => l.state === s).length;
  const activeCycle = all.filter((l) => l.state === "active" && l.cycle === cycle);
  const isAdmin = me.role === "admin";
  const actions = (l: SaleLineRow): [string, () => void][] => {
    const a: [string, () => void][] = [];
    const mine = l.ownerId === me.id;
    if (l.state === "sold" && (mine || isAdmin)) a.push(["Submeter", () => setChange({ line: l, to: "activating" })]);
    if (l.state === "activating" && isAdmin && l.openPendencies === 0) a.push(["Ativar", () => setChange({ line: l, to: "active" })]);
    if (l.state === "activating" && isAdmin) a.push(["Não ativada", () => setChange({ line: l, to: "not_activated" })]);
    if ((l.state === "sold" && (mine || isAdmin)) || (l.state === "activating" && isAdmin)) a.push(["Cancelar", () => setChange({ line: l, to: "cancelled" })]);
    if (l.state === "active" && isAdmin) a.push(["Chargeback", () => setChange({ line: l, to: "deactivated" })]);
    if (l.state === "sold" || l.state === "activating") a.push(["Pendência", () => setPend(l)]);
    if (isAdmin) a.push(["Apagar linha", () => setDel(l)]);
    return a;
  };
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
        <Kpi label="Em ativação" value={count("activating")} hint={`${all.filter((l) => l.openPendencies > 0).length} com pendência`} active={state === "activating"} onClick={() => setState(state === "activating" ? "" : "activating")} />
        <Kpi label={`Ativas em ${cycle}`} value={activeCycle.length} hint={fmtEur(activeCycle.reduce((a, l) => a + Number(l.value) * (l.walletKind === "FC" ? 0.5 : 1), 0)) + "/mês concluído"} />
        <Kpi label="Não ativadas e canceladas" value={count("not_activated") + count("cancelled")} hint="todas com motivo" />
      </div>
      <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, overflowX: "auto" }}>
        <div style={{ display: "flex", gap: 10, padding: 14, alignItems: "center", flexWrap: "wrap" }}>
          <input aria-label="Pesquisar vendas" style={{ ...input, flex: 1, minWidth: 220 }} placeholder="Pesquisar por NIF, empresa ou OP" value={q} onChange={(e) => setQ(e.target.value)} />
          <div style={segWrap}>{FILTERS.map(([v, l]) => <button key={v} style={segItem(state === v)} onClick={() => setState(v)}>{l}</button>)}</div>
          {me.role !== "sales" && <select aria-label="Comercial" style={input} value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">Todos os comerciais</option>{owners.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>}
          <span style={{ fontSize: 13, color: c.muted }}>{shown.length} linhas</span>
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr><th style={th}>Empresa</th><th style={th}>Linha</th><th style={th}>Tipo</th><th style={{ ...th, textAlign: "right" }}>€/mês</th><th style={{ ...th, textAlign: "right" }}>Valor</th><th style={th}>Estado e ciclo</th><th style={th}>Comercial</th><th style={th} /></tr></thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.id}>
                <td style={{ ...td, minWidth: 190 }}><button style={{ ...btnLink, color: c.ink, fontWeight: 700, textAlign: "left" }} onClick={() => onOpenCompany(l.companyId)}>{nameCase(l.company)}</button><div style={{ fontSize: 12, color: c.muted }}>{l.nif}{l.nosOp ? ` · OP ${l.nosOp}` : ""}</div></td>
                <td style={{ ...td, minWidth: 170 }}>{lineLabel(l)}<div style={{ fontSize: 12, color: c.muted }}>{l.contractMonths} meses{l.previousMonthly ? ` · antes ${fmtEur(l.previousMonthly)}` : ""}{l.monthsLeft != null ? ` · faltavam ${l.monthsLeft} meses` : ""}</div></td>
                <td style={td}><Chip>{l.kind}{l.walletKind === "FC" ? " · FC" : ""}</Chip></td>
                <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtEur(l.monthly)}</td>
                <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, whiteSpace: "nowrap" }}>{fmtEur(l.value)}</td>
                <td style={td}><Chip tone={STATE_TONE[l.state]}>{STATE_LABEL[l.state]}</Chip>{l.openPendencies > 0 && <div style={{ fontSize: 12, color: c.warn, fontWeight: 700 }}>{l.openPendencies} pendência{l.openPendencies > 1 ? "s" : ""}</div>}{l.stateReason && <div style={{ fontSize: 12, color: c.muted }}>{l.stateReason}</div>}{l.cycle && <div style={{ fontSize: 12, color: c.muted, whiteSpace: "nowrap" }}>{l.cycle} · {fmtDate(l.activatedOn!)}</div>}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{l.owner}</td>
                <td style={{ ...td, whiteSpace: "nowrap", textAlign: "right", paddingRight: 18 }}><RowActions items={actions(l)} /></td>
              </tr>
            ))}
            {!shown.length && <tr><td style={{ ...td, color: c.muted, textAlign: "center", padding: 28 }} colSpan={8}>{data ? "Sem linhas." : "A carregar…"}</td></tr>}
          </tbody>
        </table>
      </section>
      {register && <RegisterSale opp={register} onClose={() => setRegister(null)} onDone={() => { setRegister(null); load(); }} />}
      {del && <DeleteLineDialog line={del} onClose={() => setDel(null)} onDone={() => { setDel(null); load(); }} />}
      {change && cat && <StateDialog line={change.line} to={change.to} cat={cat} onClose={() => setChange(null)} onDone={() => { setChange(null); load(); }} />}
      {pend && cat && <PendencyDialog line={pend} cat={cat} onClose={() => setPend(null)} onDone={() => { setPend(null); load(); }} />}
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
          <input aria-label="Pesquisar pendências" style={{ ...input, flex: 1 }} placeholder="Pesquisar por NIF, empresa ou detalhe" value={q} onChange={(e) => setQ(e.target.value)} />
          <button style={btn} onClick={() => setFilter("")}>Ver todas</button>
          <span style={{ fontSize: 13, color: c.muted }}>{shown.length} resultados</span>
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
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
        </table>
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
      {register && <RegisterSale opp={register} onClose={() => setRegister(null)} onDone={() => { setRegister(null); load(); }} />}
    </div>
  );
}
