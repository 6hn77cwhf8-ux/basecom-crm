import { useEffect, useState, type FormEvent } from "react";
import { DEFAULT_SCRIPTS } from "@basecom/shared";
import { api, type Campaign, type CampaignPreview, type CompanyFilters } from "../api";
import { btn, btnDark, c, ErrorText, Field, fmtEur, fmtInt, input } from "../ui";
import { Modal } from "./Wallet";

/**
 * 10 dez: campanha de marcações do comercial (ex.: segunda-feira, dia de marcação de reuniões).
 * Criada no ecrã Empresas com os filtros escolhidos; fica guardada e aparece só a ele no Ligar.
 * Entram empresas da carteira dele e sem carteira; pode partilhar empresas com as campanhas da empresa.
 */

/** Só os filtros da lista (sem pesquisa vazia, ordenação nem páginas). */
export function listOnly(f: CompanyFilters): CompanyFilters {
  const { sort: _s, dir: _d, offset: _o, limit: _l, status: _st, ...rest } = f;
  return Object.fromEntries(Object.entries(rest).filter(([, v]) => (Array.isArray(v) ? v.length : v != null && v !== ""))) as CompanyFilters;
}

const day = (d?: string) => (d ? d.split("-").reverse().join("/") : "…");
const range = (a?: number | string, b?: number | string, fmt: (x: never) => string = String) => (a != null && b != null ? `${fmt(a as never)} a ${fmt(b as never)}` : a != null ? `desde ${fmt(a as never)}` : `até ${fmt(b as never)}`);

/** Resumo em português dos filtros guardados (para o comercial saber o que entra). */
export function describeList(f: CompanyFilters): string[] {
  const out: string[] = [];
  const many = (label: string, v?: string[]) => { if (v?.length) out.push(`${label}: ${v.length > 4 ? `${v.slice(0, 4).join(", ")} +${v.length - 4}` : v.join(", ")}`); };
  if (f.q) out.push(`Pesquisa: «${f.q}»`);
  if (f.accountType) out.push(f.accountType === "client" ? "Clientes NOS" : "Prospetos (NN)");
  if (f.owner === "none") out.push("Só sem carteira"); else if (f.owner && f.owner !== "any") out.push("Só a minha carteira");
  if (f.wallet) out.push(`Carteira ${f.wallet}`);
  many("Distrito", f.district); many("Concelho", f.municipality); many("Setor", f.sector); many("Tag", f.tag); many("Operadora", f.operator); many("Dimensão", f.size);
  if (f.l2bMin != null || f.l2bMax != null) out.push(`L2B ${range(f.l2bMin, f.l2bMax, fmtEur as never)}`);
  if (f.loyaltyFrom || f.loyaltyTo) out.push(`Fim de fidelização ${range(f.loyaltyFrom, f.loyaltyTo, day as never)}`);
  if (f.foundedFrom || f.foundedTo) out.push(`Constituída ${range(f.foundedFrom, f.foundedTo, day as never)}`);
  if (f.revenueMin != null || f.revenueMax != null) out.push(`Faturação ${range(f.revenueMin, f.revenueMax, fmtEur as never)}`);
  return out;
}

const todayLabel = () => {
  const d = new Date();
  return `Marcações ${d.toLocaleDateString("pt-PT", { weekday: "long" })} ${d.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" })}`;
};

/** Criar (a partir dos filtros) ou editar (nome e script) a campanha de marcações. */
export function MyCampaignDialog({ filters, campaign, onClose, onDone }: { filters?: CompanyFilters; campaign?: Campaign; onClose: () => void; onDone: (msg: string, id?: string) => void }) {
  const list = campaign ? campaign.filters.list ?? {} : listOnly(filters ?? {});
  const [name, setName] = useState(campaign?.name ?? todayLabel());
  const [script, setScript] = useState(campaign?.script || DEFAULT_SCRIPTS.opening);
  const [count, setCount] = useState<CampaignPreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lines = describeList(list);

  useEffect(() => { if (!campaign) api.previewMyCampaign(list).then(setCount).catch((e) => setError(e.message)); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (campaign) { await api.updateMyCampaign(campaign.id, { name, script }); onDone(`Campanha «${name.trim()}» guardada.`); }
      else { const r = await api.createMyCampaign({ name, script, list }); onDone(`Campanha «${name.trim()}» criada com ${fmtInt(r.added)} empresa${r.added === 1 ? "" : "s"}. Já está no Ligar.`, r.id); }
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function remove() {
    if (!campaign || !confirm(`Apagar a campanha «${campaign.name}»? As empresas por ligar ficam livres. O histórico das chamadas fica.`)) return;
    setBusy(true);
    try { await api.updateMyCampaign(campaign.id, { status: "ended" }); onDone(`Campanha «${campaign.name}» apagada.`); } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  const out = count ? [[count.other_wallet, "da carteira de colegas"], [count.no_phone, "sem telefone válido"], [count.cooldown, "em prazo de reutilização"], [count.sold ?? 0, "já ganhas"], [count.blocked, "«Não contactar» ou encerradas"]].filter(([n]) => (n as number) > 0) : [];

  return (
    <Modal title={campaign ? `Editar «${campaign.name}»` : "Criar campanha de marcações"} onClose={onClose} width={640}>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="Nome"><input style={input} value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={120} /></Field>
        <div style={{ border: `1px solid ${c.line}`, borderRadius: 12, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
          <b style={{ fontSize: 13 }}>Filtros guardados</b>
          {lines.length ? <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: "flex", flexDirection: "column", gap: 2 }}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
            : <span style={{ fontSize: 13, color: c.muted }}>Sem filtros: entram todas as empresas que pode trabalhar.</span>}
          {!campaign && (count ? <span style={{ fontSize: 13.5 }}><b>{fmtInt(count.total)}</b> empresa{count.total === 1 ? "" : "s"} entra{count.total === 1 ? "" : "m"} na campanha{out.length ? <span style={{ color: c.muted }}> · ficam de fora: {out.map(([n, l]) => `${fmtInt(n as number)} ${l}`).join(", ")}</span> : null}</span>
            : <span style={{ fontSize: 13, color: c.muted }}>A contar…</span>)}
          <span style={{ fontSize: 12, color: c.muted }}>Entram empresas da sua carteira e sem carteira. Pode repetir a campanha na semana seguinte: voltam as que não atenderam e entram as novas.</span>
        </div>
        <Field label="Script (abertura da chamada)">
          <textarea style={{ ...input, height: 180, padding: 10, lineHeight: 1.45, resize: "vertical", fontFamily: "inherit" }} value={script} onChange={(e) => setScript(e.target.value)} />
        </Field>
        <span style={{ fontSize: 12, color: c.muted, marginTop: -6 }}>Pode usar {"{decisor}"}, {"{empresa}"} e {"{comercial}"}.</span>
        <ErrorText>{error}</ErrorText>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
          {campaign && <button type="button" style={{ ...btn, color: c.danger, marginRight: "auto" }} disabled={busy} onClick={remove}>Apagar campanha</button>}
          <button type="button" style={btn} onClick={onClose}>Cancelar</button>
          <button style={btnDark} disabled={busy || (!campaign && count?.total === 0)}>{busy ? "A guardar…" : campaign ? "Guardar" : "Criar campanha"}</button>
        </div>
      </form>
    </Modal>
  );
}
