import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** Cores do Design System BASECOM. */
/** Cores do Design System BASECOM, em variáveis do tema (claro ou escuro, escolhido por cada pessoa). */
export const c = {
  surface: "var(--bc-surface)", card: "var(--bc-card)", line: "var(--bc-line)", ink: "var(--bc-ink)", muted: "var(--bc-muted)", brand: "#FF5A00",
  brandSoft: "var(--bc-brand-soft)", danger: "var(--bc-danger)", dangerSoft: "var(--bc-danger-soft)", ok: "var(--bc-ok)", okSoft: "var(--bc-ok-soft)",
  warn: "var(--bc-warn)", warnSoft: "var(--bc-warn-soft)", sunken: "var(--bc-sunken)", onInk: "var(--bc-on-ink)", nav: "var(--bc-nav)",
  /** Design v2: cartões e campos cinzentos, item ativo, texto terciário, botão principal (preto; branco no escuro). */
  raised: "var(--raised)", fill: "var(--bc-fill)", selected: "var(--bc-selected)", faint: "var(--bc-faint)", button: "var(--bc-button)", accent: "var(--accent)", shadow: "var(--shadow-float)",
};
/** Lugar na barra de topo onde o Ligar põe o seu seletor de estado (nos outros ecrãs, a barra mostra o seu). */
export const TOPBAR_STATES_ID = "bc-topbar-states";
/** Lugar na barra de topo para os controlos do ecrã (ex.: Oportunidades: Por etapa · Por comercial · Fechadas). */
export const TOPBAR_PAGE_ID = "bc-topbar-page";
/** Controlo segmentado (guia v2): o selecionado fica branco com sombra leve. */
export const segWrap: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 2, padding: 3, borderRadius: 11, background: "var(--bc-fill)" };
export const segItem = (on: boolean): CSSProperties => ({ height: 30, padding: "0 14px", borderRadius: 8, border: 0, background: on ? "var(--bc-card)" : "transparent", boxShadow: on ? "0 1px 3px rgba(0,0,0,.12)" : "none", color: "var(--bc-ink)", fontWeight: on ? 700 : 500, fontSize: 13.5, fontFamily: "inherit", cursor: on ? "default" : "pointer", whiteSpace: "nowrap" });
export const font = "Manrope, -apple-system, 'Segoe UI', sans-serif";
/* Design v2 (guia, secção 5): campos cinzentos sem moldura; botões em pílula; cartões cinzentos sem moldura nem sombra. */
export const input: CSSProperties = { fontFamily: "inherit", fontSize: 14, height: 38, padding: "0 12px", border: "1px solid transparent", borderRadius: 11, background: c.fill, color: c.ink, boxSizing: "border-box" };
export const btn: CSSProperties = { fontFamily: "inherit", fontSize: 14, fontWeight: 600, height: 36, padding: "0 16px", borderRadius: 999, border: "1px solid transparent", background: c.fill, color: c.ink, cursor: "pointer" };
export const btnDark: CSSProperties = { ...btn, background: c.button, color: c.onInk, borderColor: "transparent" };
/** Destrutivo (só em confirmações): pílula vermelha. */
export const btnDanger: CSSProperties = { ...btn, background: c.danger, color: "#FFFFFF", borderColor: "transparent" };
/** Ligação: texto laranja (ex.: «Ver ficha», «Editar»). */
export const btnLink: CSSProperties = { border: 0, background: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, color: c.accent };
export const card: CSSProperties = { background: c.fill, border: "1px solid transparent", borderRadius: 18 };
/** Rótulo de secção (13 px / 700, cinzento, sem maiúsculas). */
export const sectionLabel: CSSProperties = { fontSize: 13, fontWeight: 700, color: c.muted };

export function Chip({ tone = "neutral", children }: { tone?: "neutral" | "ok" | "warn" | "bad" | "brand"; children: ReactNode }) {
  // Design v2: etiquetas neutras (pílula cinzenta); os estados vão em ponto e texto, sem caixa de cor.
  if (tone === "neutral" || tone === "brand") return <span style={{ display: "inline-flex", alignItems: "center", height: 22, padding: "0 9px", borderRadius: 999, fontSize: 12, fontWeight: 600, background: c.fill, color: c.muted, whiteSpace: "nowrap" }}>{children}</span>;
  const col = { ok: c.ok, warn: c.warn, bad: c.danger }[tone];
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, fontSize: 12.5, fontWeight: 600, color: col, whiteSpace: "nowrap" }}><span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 999, background: col }} />{children}</span>;
}

export function PageHeader({ eyebrow, title, actions }: { eyebrow: string; title: string; actions?: ReactNode }) {
  return (
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <h1 style={{ margin: 0, fontSize: 32, lineHeight: "38px", fontWeight: 800, letterSpacing: "-0.8px" }}>{title}</h1>
        {eyebrow && <span style={{ fontSize: 15, color: c.muted }}>{eyebrow}</span>}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>{actions}</div>
    </header>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  // Design v2: «· obrigatório» em cinzento, nunca asterisco vermelho.
  const [main, ...rest] = label.split(" · ");
  return <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 700 }}><span>{main}{rest.length > 0 && <span style={{ fontWeight: 500, color: c.faint }}> · {rest.join(" · ")}</span>}</span>{children}</label>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p role="alert" style={{ margin: 0, fontSize: 13, color: c.danger, fontWeight: 600 }}>{children}</p> : null;
}

/**
 * Nome de empresa em capitalização normal (guia v2: nunca em maiúsculas). Só muda a forma de mostrar; o nome guardado
 * fica como veio da base. «CAFÉ CENTRAL FICTÍCIO, UNIPESSOAL LDA» → «Café Central Fictício, Unipessoal Lda».
 */
const SMALL = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "em", "para", "com"]);
const KEEP: Record<string, string> = { lda: "Lda", "lda.": "Lda.", sa: "S.A.", "s.a.": "S.A.", "s.a": "S.A.", crl: "CRL", ipss: "IPSS", nos: "NOS", tv: "TV", ii: "II", iii: "III" };
export function nameCase(name: string | null | undefined) {
  if (!name) return name ?? "";
  if (name !== name.toUpperCase() || !/[A-ZÀ-Ý]/.test(name)) return name;
  return name.toLowerCase().split(/(\s+)/).map((w, i) => {
    if (/^\s+$/.test(w)) return w;
    const core = w.replace(/[,;:]$/, ""), tail = w.slice(core.length);
    if (KEEP[core]) return KEEP[core] + tail;
    if (i > 0 && SMALL.has(core)) return w;
    return core.replace(/(^|[-/&(.])(\p{L})/gu, (_m, p: string, ch: string) => p + ch.toUpperCase()) + tail;
  }).join("");
}

export const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-PT") : "—");
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" });

/** 21225 → «21.225» (separador de milhares com ponto, como pedido para o CRM). */
export const fmtInt = (n: number | null | undefined) => (n == null ? "—" : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "."));
/** 1234.5 → «1.234,50 €». */
export const fmtEur = (v: number | string | null | undefined) => {
  if (v == null || v === "") return "—";
  const [i, d] = Number(v).toFixed(2).split(".");
  return `${fmtInt(Number(i))},${d} €`;
};

export function Kpi({ label, value, hint, active, onClick }: { label: string; value: ReactNode; hint?: ReactNode; active?: boolean; onClick?: () => void }) {
  const style: CSSProperties = { ...card, flex: 1, minWidth: 0, padding: "16px 18px", textAlign: "left", display: "flex", flexDirection: "column", gap: 4, borderColor: active ? c.ink : "transparent", background: active ? c.selected : c.fill, fontFamily: "inherit", color: c.ink };
  const body = (
    <>
      <span style={{ fontSize: 30, lineHeight: "34px", fontWeight: 800, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.5px" }}>{value}</span>
      <span style={{ fontSize: 13, color: c.muted, fontWeight: 600 }}>{label}</span>
      {hint && <span style={{ fontSize: 12, color: c.muted }}>{hint}</span>}
    </>
  );
  return onClick ? <button type="button" onClick={onClick} aria-pressed={active} style={{ ...style, cursor: "pointer" }}>{body}</button> : <div style={style}>{body}</div>;
}

export const th: CSSProperties = { padding: "10px 12px", fontWeight: 600, fontSize: 13, color: c.muted, borderBottom: `1px solid ${c.line}`, textAlign: "left", whiteSpace: "nowrap" };
export const td: CSSProperties = { padding: "10px 12px", borderBottom: `1px solid ${c.line}`, verticalAlign: "middle" };

/** Botão «Copiar» (NIF, OP…): copia o texto e mostra «Copiado ✓» por momentos. */
export function CopyButton({ text, label = "Copiar", small = true }: { text: string; label?: string; small?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" title={`Copiar ${text}`} aria-label={`Copiar ${text}`}
      onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); }).catch(() => undefined); }}
      style={{ ...btn, height: small ? 26 : 32, padding: "0 10px", fontSize: 12, transition: "background .2s, color .2s", ...(done ? { background: c.ok, color: c.onInk, borderColor: c.ok } : {}) }}>
      {done ? "Copiado ✓" : label}
    </button>
  );
}

/** Foto da pessoa (ou as iniciais, se ainda não tiver foto), com aro opcional. */
export function Avatar({ name, photo, size = 32, ring }: { name: string; photo?: string | null; size?: number; ring?: string }) {
  const initials = name.split(" ").filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  const style: CSSProperties = { width: size, height: size, flex: `0 0 ${size}px`, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center",
    fontSize: Math.round(size * 0.36), fontWeight: 700, background: c.selected, color: c.muted, overflow: "hidden", boxShadow: ring ? `0 0 0 2px ${c.card}, 0 0 0 4px ${ring}` : undefined };
  return photo ? <img src={photo} alt={name} title={name} style={{ ...style, objectFit: "cover" }} /> : <span role="img" aria-label={name} title={name} style={style}>{initials}</span>;
}

/** Reduz uma imagem escolhida pela pessoa para 192×192 (JPEG), para guardar como foto. */
export function resizePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = 192, cv = document.createElement("canvas");
      cv.width = s; cv.height = s;
      const ctx = cv.getContext("2d")!;
      const side = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, s, s);
      resolve(cv.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error("Não foi possível ler a imagem (use JPG, PNG ou WEBP)."));
    // Lida como data: (a política de segurança da página não deixa abrir blob:).
    const fr = new FileReader();
    fr.onload = () => { img.src = String(fr.result); };
    fr.onerror = () => reject(new Error("Não foi possível ler a imagem."));
    fr.readAsDataURL(file);
  });
}

/** Ligar pelo computador (opção pessoal, guardada neste computador): sem telemóvel BASECOM, abre «tel:» (no Mac, FaceTime/iPhone). */
export const dialPref = {
  get(): boolean { try { return localStorage.getItem("bc_dial_computer") === "1"; } catch { return false; } },
  set(v: boolean) { try { localStorage.setItem("bc_dial_computer", v ? "1" : "0"); } catch { /* sem armazenamento */ } },
};
export function dialOnComputer(phone: string | null | undefined) {
  if (phone && dialPref.get()) window.open(`tel:+351${phone.replace(/\D/g, "")}`);
}

/**
 * Cores sóbrias (desenho 18 «Cor com calma», aprovado a 17 nov): tons suaves da mesma família, em pequenos apontamentos
 * (ícones do menu, caixas do painel do dia, ponto nos estados, linha nas etapas). Os botões ficam neutros.
 */
export const tone = {
  indigo: "#6B72A8", blue: "#5B7DB1", slate: "#7A8494", sage: "#5E9C76", teal: "#4F9493",
  sand: "#B8924A", rose: "#B07282", plum: "#8A72AE", orange: "#D9773F",
} as const;
/** Fundo suave de um tom (funciona no claro e no escuro). */
export const tint = (hex: string, a = 0.12) => `${hex}${Math.round(a * 255).toString(16).padStart(2, "0")}`;
export const Dot = ({ color, size = 7 }: { color: string; size?: number }) => <span aria-hidden="true" style={{ width: size, height: size, borderRadius: 999, background: color, flex: `0 0 ${size}px`, display: "inline-block" }} />;

/**
 * Menu pequeno ao carregar num número ou email (18 nov): não abre logo a chamada.
 * Número: Ligar · Copiar · Cancelar. Email: Abrir email · Copiar · Cancelar.
 */
export function ContactAction({ kind, value, label, onCall, style }: { kind: "phone" | "email"; value: string; label: string; onCall?: () => void; style?: CSSProperties }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const ref = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node) && !ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    window.addEventListener("mousedown", out); window.addEventListener("keydown", esc, true);
    return () => { window.removeEventListener("mousedown", out); window.removeEventListener("keydown", esc, true); };
  }, [open]);
  const item = { border: 0, background: "transparent", textAlign: "left" as const, padding: "8px 12px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit", fontSize: 13, color: c.ink, fontWeight: 600 };
  return (
    <>
      <button ref={ref} type="button" title={kind === "phone" ? "Ligar ou copiar" : "Abrir email ou copiar"} onClick={() => { const r = ref.current?.getBoundingClientRect(); if (r) setPos({ top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - 200) }); setOpen((o) => !o); setCopied(false); }}
        style={{ border: 0, background: "none", padding: 0, cursor: "pointer", font: "inherit", color: c.ink, textDecoration: "underline", textUnderlineOffset: 3, ...style }}>{label}</button>
      {open && (
        <div ref={box} role="menu" style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 90, minWidth: 180, background: c.card, border: `1px solid ${c.line}`, borderRadius: 12, boxShadow: c.shadow, padding: 6, display: "flex", flexDirection: "column" }}>
          {kind === "phone" ? onCall && <button role="menuitem" style={item} onClick={() => { setOpen(false); onCall(); }}>Ligar (abrir script)</button>
            : <button role="menuitem" style={item} onClick={() => { setOpen(false); window.open(`mailto:${value}`); }}>Abrir email</button>}
          <button role="menuitem" style={item} onClick={() => { navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setOpen(false), 700); }).catch(() => undefined); }}>{copied ? "Copiado ✓" : "Copiar"}</button>
          <button role="menuitem" style={{ ...item, color: c.muted, fontWeight: 500 }} onClick={() => setOpen(false)}>Cancelar</button>
        </div>
      )}
    </>
  );
}

/** «⋯» de uma linha (guia v2): menu com separador antes da ação final, que fica a vermelho. */
export function RowMenu({ label, items }: { label: string; items: [string, () => void][] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", out);
    return () => document.removeEventListener("mousedown", out);
  }, [open]);
  return (
    <span ref={ref} style={{ position: "relative" }}>
      <button aria-label={`Mais ações · ${label}`} title="Mais ações" onClick={() => setOpen(!open)} style={{ width: 32, height: 32, borderRadius: 999, border: 0, background: open ? c.fill : "transparent", color: c.muted, cursor: "pointer", fontSize: 18, fontWeight: 800, lineHeight: 1 }}>⋯</button>
      {open && (
        <div role="menu" style={{ position: "absolute", right: 0, top: 36, zIndex: 50, width: 210, background: c.card, borderRadius: 14, boxShadow: c.shadow, padding: 6, display: "flex", flexDirection: "column" }}>
          {items.map(([t, fn], i) => t === "-" ? <div key={i} style={{ height: 1, background: c.line, margin: "4px 6px" }} /> : (
            <button key={t} role="menuitem" onClick={() => { setOpen(false); fn(); }} style={{ border: 0, background: "transparent", textAlign: "left", padding: "8px 10px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit", fontSize: 14, color: i === items.length - 1 && items.some(([x]) => x === "-") ? c.danger : c.ink }}>{t}</button>
          ))}
        </div>
      )}
    </span>
  );
}


/** «há 3 dias», «hoje», «há 2 meses» — a partir da data de constituição (aaaa-mm-dd). */
export function foundedAgo(d: string) {
  const days = Math.floor((Date.now() - new Date(`${d}T00:00:00`).getTime()) / 86_400_000);
  if (days <= 0) return "hoje";
  if (days === 1) return "ontem";
  if (days < 60) return `há ${days} dias`;
  const m = Math.floor(days / 30.44);
  return m < 24 ? `há ${m} meses` : `há ${Math.floor(m / 12)} anos`;
}


// Valores em euros escritos à mão: o ponto conta como vírgula (regras em @basecom/shared, euro-input.ts).
export { euroTyping, parseEuroText } from "@basecom/shared";

/**
 * Lista com escolha múltipla num botão (10/12/2026): «Concelho: Aveiro +2 ▾» abre uma caixa com pesquisa e caixas de
 * marcar. Vazio = todos.
 */
export function MultiDropdown({ label, all, value, onChange, counts, width = 280 }: { label: string; all: string[]; value?: string[]; onChange: (v: string[] | undefined) => void; counts?: Record<string, number>; width?: number }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", out);
    return () => document.removeEventListener("mousedown", out);
  }, [open]);
  const v = value ?? [];
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const shown = all.filter((x) => !q || norm(x).includes(norm(q))).slice(0, 300);
  const flip = (x: string) => { const n = v.includes(x) ? v.filter((y) => y !== x) : [...v, x]; onChange(n.length ? n : undefined); };
  const text = v.length === 0 ? `${label}: todos` : v.length === 1 ? `${label}: ${v[0]}` : `${label}: ${v[0]} +${v.length - 1}`;
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}
        style={{ ...input, height: 36, display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", maxWidth: 230, fontWeight: v.length ? 700 : 400, whiteSpace: "nowrap" }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{text}</span><span aria-hidden="true" style={{ fontSize: 10 }}>▾</span>
      </button>
      {open && (
        <div role="listbox" aria-multiselectable="true" style={{ position: "absolute", top: "100%", left: 0, marginTop: 6, zIndex: 60, width, maxWidth: "90vw", background: c.card, borderRadius: 14, boxShadow: c.shadow, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <input autoFocus style={{ ...input, height: 34 }} placeholder="Procurar…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div style={{ maxHeight: 300, overflow: "auto", display: "flex", flexDirection: "column" }}>
            {shown.map((x) => (
              <label key={x} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 6px", borderRadius: 8, fontSize: 14, cursor: "pointer" }}>
                <input type="checkbox" checked={v.includes(x)} onChange={() => flip(x)} />
                <span style={{ flex: 1 }}>{x}</span>{counts?.[x] != null && <span style={{ fontSize: 12, color: c.muted }}>{counts[x]!.toLocaleString("pt-PT")}</span>}
              </label>
            ))}
            {!shown.length && <span style={{ fontSize: 13, color: c.muted, padding: 6 }}>Nada encontrado.</span>}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: `1px solid ${c.line}`, paddingTop: 6 }}>
            <span style={{ fontSize: 12.5, color: c.muted }}>{v.length ? `${v.length} escolhido(s)` : "Todos"}</span>
            <span style={{ display: "flex", gap: 6 }}>
              {v.length > 0 && <button type="button" style={{ ...btn, height: 30, fontSize: 13 }} onClick={() => onChange(undefined)}>Limpar</button>}
              <button type="button" style={{ ...btnDark, height: 30, fontSize: 13 }} onClick={() => setOpen(false)}>OK</button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
