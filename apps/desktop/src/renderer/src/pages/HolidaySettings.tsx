import { holidaysOfYear, type HolidayConfig } from "@basecom/shared";
import { useEffect, useState } from "react";
import { api } from "../api";
import { btn, btnDark, c, card, ErrorText, input } from "../ui";

const small = { ...input, height: 32, fontSize: 13 };
const WEEKDAY = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const fmt = (iso: string) => iso.split("-").reverse().join("/");

/** Configurações › Feriados (07/12/2026): os prazos em dias úteis descontam estes dias. */
export function HolidaySettings() {
  const [v, setV] = useState<HolidayConfig | null>(null);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  const [year, setYear] = useState(new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0));
  useEffect(() => { api.settings().then((s) => setV(s.holidays)).catch((e) => setErr(e.message)); }, []);
  if (!v) return <section style={{ ...card, padding: 24 }}>{err ? <ErrorText>{err}</ErrorText> : "A carregar…"}</section>;
  const up = (p: Partial<HolidayConfig>) => { setV({ ...v, ...p }); setSaved(false); };
  const list = [...holidaysOfYear(year, v).entries()].sort(([a], [b]) => a.localeCompare(b));
  return (
    <section style={{ ...card, padding: "16px 18px", display: "grid", gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 1fr)", gap: 20 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Feriados</h2>
        <span style={{ fontSize: 13, color: c.muted }}>Os prazos em dias úteis (pendências e avisos) saltam os fins de semana e estes dias.</span>
        <b style={{ fontSize: 13 }}>Todos os anos (dia/mês)</b>
        {v.fixed.map((h, i) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input aria-label={`Data do feriado ${i + 1}`} style={{ ...small, width: 72, textAlign: "center" }} value={h.date.split("-").reverse().join("/")}
              onChange={(e) => { const [d = "", m = ""] = e.target.value.split("/"); up({ fixed: v.fixed.map((x, j) => (j === i ? { ...x, date: `${m.padStart(2, "0").slice(0, 2)}-${d.padStart(2, "0").slice(0, 2)}` } : x)) }); }} />
            <input aria-label={`Nome do feriado ${i + 1}`} style={{ ...small, flex: 1 }} value={h.label} onChange={(e) => up({ fixed: v.fixed.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
            <button aria-label={`Tirar ${h.label}`} title="Tirar" style={{ ...btn, width: 32, height: 32, padding: 0 }} onClick={() => up({ fixed: v.fixed.filter((_, j) => j !== i) })}>×</button>
          </div>
        ))}
        <button style={{ ...btn, height: 32, fontSize: 13, alignSelf: "flex-start" }} onClick={() => up({ fixed: [...v.fixed, { date: "01-01", label: "Novo feriado" }] })}>+ Acrescentar feriado</button>
        <b style={{ fontSize: 13, marginTop: 6 }}>Móveis (dependem da Páscoa)</b>
        <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={v.goodFriday} onChange={(e) => up({ goodFriday: e.target.checked })} /> Sexta-feira Santa</label>
        <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={v.corpusChristi} onChange={(e) => up({ corpusChristi: e.target.checked })} /> Corpo de Deus</label>
        <b style={{ fontSize: 13, marginTop: 6 }}>Dias soltos (ex.: tolerância de ponto)</b>
        {v.extra.map((h, i) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="date" aria-label={`Data do dia solto ${i + 1}`} style={{ ...small, width: 150 }} value={h.date} onChange={(e) => up({ extra: v.extra.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) })} />
            <input aria-label={`Nome do dia solto ${i + 1}`} style={{ ...small, flex: 1 }} value={h.label} onChange={(e) => up({ extra: v.extra.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
            <button aria-label="Tirar dia" style={{ ...btn, width: 32, height: 32, padding: 0 }} onClick={() => up({ extra: v.extra.filter((_, j) => j !== i) })}>×</button>
          </div>
        ))}
        <button style={{ ...btn, height: 32, fontSize: 13, alignSelf: "flex-start" }} onClick={() => up({ extra: [...v.extra, { date: `${year}-02-16`, label: "Tolerância de ponto" }] })}>+ Acrescentar dia</button>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 8 }}>
          <button style={btnDark} onClick={() => api.saveSetting("holidays", v).then(() => setSaved(true)).catch((e) => setErr(e.message))}>Guardar feriados</button>
          {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado.</span>}
          <ErrorText>{err}</ErrorText>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, background: c.sunken, borderRadius: 12, padding: 14, alignSelf: "start" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button aria-label="Ano anterior" style={{ ...btn, width: 32, height: 32, padding: 0 }} onClick={() => setYear(year - 1)}>‹</button>
          <b style={{ flex: 1, textAlign: "center" }}>Feriados de {year}</b>
          <button aria-label="Ano seguinte" style={{ ...btn, width: 32, height: 32, padding: 0 }} onClick={() => setYear(year + 1)}>›</button>
        </div>
        {list.map(([d, l]) => {
          const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
          return (
            <div key={d} style={{ display: "flex", gap: 10, fontSize: 13, color: dow === 0 || dow === 6 ? c.muted : c.ink }}>
              <span style={{ width: 82, fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{fmt(d)}</span>
              <span style={{ width: 62, color: c.muted }}>{WEEKDAY[dow]}</span>
              <span style={{ flex: 1 }}>{l}</span>
            </div>
          );
        })}
        <span style={{ fontSize: 12, color: c.muted }}>A cinzento: calha ao fim de semana (já não seria dia útil).</span>
      </div>
    </section>
  );
}
