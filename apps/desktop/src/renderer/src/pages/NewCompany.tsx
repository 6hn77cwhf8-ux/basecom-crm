import { useEffect, useState, type ReactNode } from "react";
import { api, type FilterOptions, type NewCompany } from "../api";
import { btn, btnDark, c, ErrorText, Field, input } from "../ui";
import { DatePicker } from "./DatePicker";
import { Modal } from "./Wallet";

const KINDS: [NewCompany["kind"], string, string][] = [
  ["NN", "NN", "Ainda não é cliente NOS"],
  ["NC", "Cliente NC", "Já é cliente NOS (carteira NC)"],
  ["FC", "Cliente FC", "Já é cliente NOS (carteira FC)"],
];
const OPERATORS = ["NOS", "MEO", "Vodafone", "DIGI", "NOWO", "Outra"];
const TITLES = ["Sr.", "Sra.", "Dr.", "Dra.", "Eng.", "Eng.ª"];
const RGU: [string, string][] = [["VM", "Voz Móvel"], ["DM", "Dados Móveis"], ["IM", "Internet Móvel"], ["VF", "Voz Fixa"], ["DF", "Dados Fixos"], ["IF", "Internet Fixa"], ["TV", "TV"], ["IT", "IT"], ["Alarmes", "Alarmes"]];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 6 }}>
      <b style={{ fontSize: 14, borderBottom: `1px solid ${c.line}`, paddingBottom: 6 }}>{title}</b>
      {children}
    </section>
  );
}

/**
 * Nova empresa (20 nov; 07/12/2026: todos os campos da importação por Excel). Qualquer perfil, NN / NC / FC.
 * Fica sem carteira e sem campanha. Se o NIF já existir no CRM, abre a ficha da empresa que já lá está.
 */
export function NewCompanyDialog({ onClose, onOpen, asPage }: { onClose: () => void; onOpen: (id: string, existed: boolean) => void; asPage?: boolean }) {
  const [f, setF] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<NewCompany["kind"]>("NN");
  const [operator, setOperator] = useState("");
  const [phones, setPhones] = useState<string[]>(["", ""]);
  const [rgu, setRgu] = useState<Record<string, string>>({});
  const [tags, setTags] = useState<string[]>([]);
  const [opts, setOpts] = useState<FilterOptions | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ok: boolean; text: string } | null>(null);
  // Carregador de leads (asPage): não consulta as listas do CRM; depois de gravar, limpa o formulário para a seguinte.
  const [pageTags, setPageTags] = useState<string[]>([]);
  useEffect(() => {
    if (!asPage) api.filterOptions().then(setOpts).catch(() => setOpts(null));
    else api.newCompanyTags().then((r) => setPageTags(r.tags)).catch(() => setPageTags([]));
  }, [asPage]);
  const reset = () => { setF({}); setKind("NN"); setOperator(""); setPhones(["", ""]); setRgu({}); setTags([]); };
  const v = (k: string) => f[k] ?? "";
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const t = (k: string) => v(k).trim() || null;
  const num = (k: string) => { const s = v(k).trim().replace(/\s|€/g, "").replace(/\./g, "").replace(",", "."); return s ? Number(s) : null; };
  const nifOk = /^\d{9}$/.test(v("nif").replace(/\s/g, ""));
  const allTags = [...new Set([...(opts?.tagConfig?.groups.flatMap((g) => g.tags) ?? []), ...(opts?.tags?.map((x) => x.v) ?? []), ...pageTags])];

  const save = () => {
    const l2b = num("l2b"); const months = num("months"); const revenue = num("annualRevenue");
    if (l2b != null && !Number.isFinite(l2b)) return setErr("Mensalidade L2B inválida.");
    if (revenue != null && !Number.isFinite(revenue)) return setErr("Faturação anual inválida.");
    if (months != null && !Number.isInteger(months)) return setErr("Meses de fidelização inválidos.");
    const rguNum: Record<string, number> = {};
    for (const [k, x] of Object.entries(rgu)) {
      if (!x.trim()) continue;
      const n = Number(x);
      if (!Number.isInteger(n) || n < 0) return setErr(`RGU ${k}: indique um número inteiro.`);
      if (n > 0) rguNum[k] = n;
    }
    setBusy(true); setErr("");
    api.createCompany({
      nif: v("nif").replace(/\s/g, ""), name: v("name").trim(), kind,
      phones: phones.map((p) => p.trim()).filter(Boolean), email: t("email"), decisor: t("decisor"), title: t("title"),
      decisor2: t("decisor2"), title2: t("title2"), email2: t("email2"),
      address: t("address"), postalCode: t("postalCode"), locality: t("locality"), municipality: t("municipality"), district: t("district"),
      sector: t("sector"), size: t("size"), employeesBand: t("employeesBand"), economicGroup: t("economicGroup"), annualRevenue: revenue,
      locationsPotential: t("locationsPotential"), foundedOn: t("foundedOn"),
      operator: kind === "NN" ? operator || null : "NOS", l2bMonthly: l2b, loyaltyMonths: months, loyaltyEnd: t("loyaltyEnd"),
      product: t("product"), technology: t("technology"), portalStatus: t("portalStatus"), nosExitMonth: t("nosExitMonth"), nboCampaign: t("nboCampaign"),
      rgu: Object.keys(rguNum).length ? rguNum : null, tags, note: t("note"),
    }).then((r) => {
      if (!asPage) return onOpen(r.id, r.existed);
      const name = v("name").trim();
      if (r.existed) setDone({ ok: false, text: `O NIF ${v("nif").replace(/\s/g, "")} já existe no CRM: não foi criada de novo.` });
      else { setDone({ ok: true, text: `Empresa criada: ${name}.` }); reset(); }
    }).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  };

  const row = (cols: string) => ({ display: "grid", gridTemplateColumns: cols, gap: 12, alignItems: "end" }) as const;
  const full = { ...input, width: "100%" };
  const pill = (on: boolean) => ({ ...btn, height: 32, fontSize: 13, padding: "0 12px", ...(on ? { background: c.ink, color: c.onInk, borderColor: c.ink } : {}) });
  const text = (k: string, label: string, extra: Record<string, unknown> = {}) => <Field label={label}><input style={full} value={v(k)} onChange={set(k)} {...extra} /></Field>;
  const list = (id: string, items?: string[]) => <datalist id={id}>{(items ?? []).map((x) => <option key={x} value={x} />)}</datalist>;
  const titleSel = (k: string) => (
    <Field label="Título"><select style={full} value={v(k)} onChange={set(k)}><option value="">—</option>{TITLES.map((x) => <option key={x}>{x}</option>)}</select></Field>
  );
  const body = (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, ...(asPage ? {} : { maxHeight: "72vh", overflowY: "auto" as const }), paddingRight: 6 }}>
        {list("nc-sectors", opts?.sectors)}{list("nc-districts", opts?.districts)}{list("nc-municipalities", opts?.municipalities)}
        {list("nc-sizes", opts?.sizes)}{list("nc-products", opts?.products)}{list("nc-tech", opts?.technologies)}{list("nc-portal", opts?.portalStatuses)}
        {list("nc-nbo", opts?.nboCampaigns?.map((x) => x.v))}
        <Section title="Empresa">
          <Field label="Tipo">
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {KINDS.map(([k, label, hint]) => <button key={k} type="button" title={hint} style={pill(kind === k)} onClick={() => setKind(k)}>{label}</button>)}
            </div>
          </Field>
          <div style={row("200px 1fr")}>
            {text("nif", "NIF (obrigatório)", { inputMode: "numeric", maxLength: 11, placeholder: "9 algarismos" })}
            {text("name", "Nome da empresa (obrigatório)")}
          </div>
          <div style={row("1fr 1fr 1fr")}>
            {text("sector", "Setor de atividade", { list: "nc-sectors" })}
            {text("size", "Dimensão", { list: "nc-sizes", placeholder: "Ex.: Pequena" })}
            {text("employeesBand", "Nº de colaboradores", { placeholder: "Ex.: 10-49" })}
          </div>
          <div style={row("1fr 1fr 1fr 1fr")}>
            {text("annualRevenue", "Faturação anual (€)", { inputMode: "decimal", placeholder: "Ex.: 250.000" })}
            {text("locationsPotential", "Potencial de localizações", { placeholder: "Ex.: 2" })}
            {text("economicGroup", "Grupo económico")}
            <Field label="Data de constituição"><DatePicker value={v("foundedOn")} onChange={(d) => setF({ ...f, foundedOn: d })} width={170} ariaLabel="Data de constituição" /></Field>
          </div>
        </Section>

        <Section title="Contactos">
          <div style={row("110px 1fr 1fr")}>
            {titleSel("title")}
            {text("decisor", "Decisor", { placeholder: "Ex.: João Silva" })}
            {text("email", "Email", { type: "email" })}
          </div>
          <div style={row("110px 1fr 1fr")}>
            {titleSel("title2")}
            {text("decisor2", "2.º decisor")}
            {text("email2", "Email do 2.º decisor", { type: "email" })}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            {phones.map((p, i) => (
              <Field key={i} label={i === 0 ? "Telefone principal" : `Telefone ${i + 1}`}>
                <input style={full} inputMode="tel" value={p} onChange={(e) => setPhones(phones.map((x, j) => (j === i ? e.target.value : x)))} />
              </Field>
            ))}
          </div>
          {phones.length < 10 && <button type="button" style={{ ...btn, alignSelf: "flex-start", height: 30, fontSize: 13 }} onClick={() => setPhones([...phones, ""])}>+ Outro telefone</button>}
        </Section>

        <Section title="Morada">
          {text("address", "Morada")}
          <div style={row("140px 1fr 1fr 1fr")}>
            {text("postalCode", "Código postal", { placeholder: "1234-567" })}
            {text("locality", "Localidade")}
            {text("municipality", "Concelho", { list: "nc-municipalities" })}
            {text("district", "Distrito", { list: "nc-districts" })}
          </div>
        </Section>

        <Section title="Serviços e operadora">
          {kind === "NN" && <Field label="Operadora atual">
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {OPERATORS.map((o) => <button key={o} type="button" style={pill(operator === o)} onClick={() => setOperator(operator === o ? "" : o)}>{o}</button>)}
            </div>
          </Field>}
          <div style={row("1fr 1fr 1fr")}>
            {text("l2b", "Mensalidade L2B (€)", { inputMode: "decimal", placeholder: "Ex.: 89,90" })}
            {text("months", "Meses de permanência", { inputMode: "numeric", placeholder: "Ex.: 24" })}
            <Field label="Fim de fidelização"><DatePicker value={v("loyaltyEnd")} onChange={(d) => setF({ ...f, loyaltyEnd: d })} width={170} ariaLabel="Fim de fidelização" /></Field>
          </div>
          <div style={row("1fr 1fr 1fr")}>
            {text("product", "Produto NOS", { list: "nc-products" })}
            {text("technology", "Tecnologia", { list: "nc-tech", placeholder: "Ex.: Fibra" })}
            {text("portalStatus", "Estado no portal NOS", { list: "nc-portal", placeholder: kind === "NN" ? "Ex.: PROSPECT" : "CLIENTE" })}
          </div>
          <div style={row("1fr 2fr")}>
            {text("nosExitMonth", "Saída da NOS (mês)", { placeholder: "AAAA-MM" })}
            {text("nboCampaign", "Campanha NBO", { list: "nc-nbo" })}
          </div>
          <Field label="Serviços NOS (RGU) · quantidade de cada">
            <div style={{ display: "grid", gridTemplateColumns: "repeat(9, minmax(0, 1fr))", gap: 8 }}>
              {RGU.map(([k, label]) => (
                <label key={k} title={label} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: c.muted, fontWeight: 600 }}>
                  {k}
                  <input aria-label={`RGU ${label}`} style={{ ...full, padding: "0 8px", textAlign: "center" }} inputMode="numeric" value={rgu[k] ?? ""} onChange={(e) => setRgu({ ...rgu, [k]: e.target.value })} />
                </label>
              ))}
            </div>
          </Field>
        </Section>

        <Section title="Tags e nota">
          {allTags.length > 0 ? (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {allTags.map((x) => <button key={x} type="button" style={pill(tags.includes(x))} onClick={() => setTags(tags.includes(x) ? tags.filter((y) => y !== x) : [...tags, x])}>{x}</button>)}
            </div>
          ) : !asPage && <span style={{ fontSize: 13, color: c.muted }}>Sem tags configuradas.</span>}
          <Field label="Nota"><textarea style={{ ...full, height: 64, padding: 10, resize: "vertical" }} value={v("note")} onChange={set("note")} /></Field>
        </Section>
        <p style={{ margin: 0, fontSize: 12, color: c.muted }}>Só o NIF e o nome são obrigatórios. Fica sem carteira e sem campanha. {asPage ? "Se o NIF já existir no CRM, não é criada de novo." : "Se o NIF já existir no CRM, abre a ficha que já existe."}</p>
        <ErrorText>{err}</ErrorText>
      </div>
      {done && <div role="status" style={{ padding: "12px 16px", borderRadius: 12, fontWeight: 700, background: done.ok ? c.okSoft : c.dangerSoft, color: done.ok ? c.ok : c.danger }}>{done.text}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>
        {!asPage && <button type="button" style={btn} onClick={onClose}>Voltar</button>}
        {asPage && <button type="button" style={btn} onClick={() => { reset(); setDone(null); setErr(""); }}>Limpar</button>}
        <button type="button" style={btnDark} disabled={busy || !nifOk || v("name").trim().length < 2} onClick={() => { setDone(null); save(); }}>{busy ? "A criar…" : asPage ? "Criar empresa" : "Criar e abrir a ficha"}</button>
      </div>
    </>
  );
  return asPage ? body : <Modal title="Nova empresa" onClose={onClose} width={820}>{body}</Modal>;
}
