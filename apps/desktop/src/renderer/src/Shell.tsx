import { useEffect, useRef, useState, type ReactNode } from "react";
import { LateTasksBox, TaskBanner, useDueTasks } from "./pages/TaskReminder";
import { HelpAlerts, HelpButton } from "./pages/Help";
import { fmtBalance, fmtHours } from "@basecom/shared";
import { Avatar, btn, btnDark, c, dialPref, ErrorText, fmtInt, font, resizePhoto, TOPBAR_PAGE_ID, TOPBAR_STATES_ID } from "./ui";
import { IncomingBanner, PhoneDialog } from "./pages/Phone";
import { ClientBanner } from "./pages/ClientWork";
import { api, PROFILE_LABEL, profileOf, ROLE_LABEL, WORK_EVENT, type Role, type MyDay, type SearchHit, type User } from "./api";
import { STATE_LABEL, WorkStates } from "./pages/WorkState";
import logo from "./assets/logo-horizontal.webp";
import logoNeg from "./assets/logo-negativo.webp";
import { applyTheme, type ThemePref } from "./theme";
import { Modal } from "./pages/Wallet";
import { SignatureDialog } from "./pages/Signature";

export type PageId = "painel" | "agenda" | "marcacoes" | "empresas" | "novos" | "recebidas" | "clientesnovos" | "atuais" | "carteira" | "pendencias" | "tickets" | "emails" | "oportunidades" | "vendas" | "comissoes" | "equipa" | "objetivos" | "relatorios" | "config";

/** Design v2 (guia, secção 4): grupos do menu. O principal não tem título. */
type NavItem = { id: PageId; label: string; d: string; roles?: Role[]; group: "" | "Carteira" | "Comercial" | "Equipa" | "Configurações" };
export const NAV: NavItem[] = [
  { id: "painel", label: "Resumo", d: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", group: "" },
  { id: "novos", label: "Ligar", d: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2", roles: ["sales", "team_lead"], group: "" },
  { id: "recebidas", label: "Registo de chamadas", d: "M4 6h16M4 12h16M4 18h10M18 15l3 3-3 3", group: "" },
  { id: "agenda", label: "Agenda", d: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4", group: "" },
  { id: "marcacoes", label: "Marcações", d: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4", roles: ["admin", "team_lead", "sales"], group: "" },
  { id: "oportunidades", label: "Oportunidades", d: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 12h.01", group: "" },
  { id: "carteira", label: "Carteira", d: "M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18", group: "" },
  { id: "empresas", label: "Empresas", d: "M4 21V4h9v17M13 9h7v12M2 21h20M7 8h3M7 12h3M7 16h3M16 13h1M16 17h1", group: "Carteira" },
  { id: "clientesnovos", label: "Novos clientes", d: "M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M3 21v-1a7 7 0 0 1 11-5.7M19 14v6M16 17h6", group: "Carteira" },
  { id: "atuais", label: "Clientes atuais", d: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21v-1a7 7 0 0 1 14 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a7 7 0 0 0-4-6.3", group: "Carteira" },
  { id: "vendas", label: "Vendas e ativações", d: "M6 3h9l4 4v14H6zM14 3v5h5M9 12h6M9 16h6", group: "Comercial" },
  { id: "pendencias", label: "Pendências", d: "M12 3l10 18H2zM12 10v4M12 17h.01", group: "Comercial" },
  { id: "tickets", label: "Tickets", d: "M3 7h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM14 7v12", group: "Comercial" },
  { id: "emails", label: "Aprovar emails", d: "M3 6h18v12H3zM3 7l9 6 9-6", roles: ["admin"], group: "Comercial" },
  { id: "comissoes", label: "Comissões", d: "M12 3v18M17 7.5C17 5.6 14.8 4.5 12 4.5S7 5.6 7 7.5s2.2 3 5 3.5 5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3", group: "Comercial" },
  { id: "equipa", label: "Equipa", d: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a6 6 0 0 1 16 0v1", roles: ["admin", "team_lead"], group: "Equipa" },
  { id: "objetivos", label: "Objetivos", d: "M5 21V4M5 4h12l-2 4 2 4H5", group: "Equipa" },
  { id: "relatorios", label: "Relatórios", d: "M4 20V10M10 20V4M16 20v-7M2 20h20", roles: ["admin", "team_lead"], group: "Equipa" },
  { id: "config", label: "Configurações", d: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z", roles: ["admin"], group: "Configurações" },
];

export const Icon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: `0 0 ${size}px`, fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" }}><path d={d} /></svg>
);

function readOpen() { try { return localStorage.getItem("bc_nav") !== "0"; } catch { return true; } }

/** Ecrã estreito (tablet de 11" ao alto, janela pequena): o menu passa a abrir por cima, com o botão ☰. */
export const NARROW_QUERY = "(max-width: 1000px)";
export function useMedia(query: string) {
  const get = () => typeof window !== "undefined" && !!window.matchMedia?.(query).matches;
  const [on, setOn] = useState(get);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const fn = () => setOn(m.matches);
    fn(); m.addEventListener("change", fn);
    return () => m.removeEventListener("change", fn);
  }, [query]);
  return on;
}


export function Shell({ user, page, onNavigate, onLogout, onOpenCompany, onUser, children }: { user: User; page: PageId; onNavigate: (p: PageId) => void; onLogout: () => void; onOpenCompany: (id: string) => void; onUser?: (u: User) => void; children: ReactNode }) {
  const [looks, setLooks] = useState(false);
  const due = useDueTasks(user.id);
  const [wide, setWide] = useState(readOpen);
  const narrow = useMedia(NARROW_QUERY);
  const [drawer, setDrawer] = useState(false);
  // Ecrã estreito: o menu abre por cima do conteúdo (sempre com os nomes) e fecha ao escolher.
  const open = narrow ? true : wide;
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const toggle = () => { if (narrow) { setDrawer(false); return; } const v = !wide; setWide(v); try { localStorage.setItem("bc_nav", v ? "1" : "0"); } catch { /* sem armazenamento */ } };
  const navigate = (p: PageId) => { setDrawer(false); onNavigate(p); };
  const openCompany = (id: string) => { setDrawer(false); onOpenCompany(id); };
  const items = NAV.filter((n) => !n.roles || n.roles.includes(user.role));
  // Números no menu: Agenda, Ligar (não atendidas) e Oportunidades. Atualiza a cada 30 s.
  const [badges, setBadges] = useState<Partial<Record<PageId, number>>>({});
  useEffect(() => {
    const load = () => api.badges().then((b) => setBadges(b as Partial<Record<PageId, number>>)).catch(() => undefined);
    load(); const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [page]);
  // Estado de trabalho (para o cartão do rodapé).
  const [state, setState] = useState<string | null>(null);
  useEffect(() => {
    if (user.role === "admin") return;
    const load = () => api.today().then((d) => setState(d.state)).catch(() => undefined);
    load(); const t = setInterval(load, 15_000); window.addEventListener(WORK_EVENT, load);
    return () => { clearInterval(t); window.removeEventListener(WORK_EVENT, load); };
  }, [user.id]);
  const groups = ["", "Carteira", "Comercial", "Equipa", "Configurações"] as const;

  return (
    <div style={{ display: "flex", height: "100dvh", background: c.surface, color: c.ink, fontFamily: font }}>
      {narrow && drawer && <div aria-hidden="true" onClick={() => setDrawer(false)} style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,0.3)" }} />}
      <nav aria-label="Navegação principal" className="bc-nav" style={{ flex: "0 0 auto", width: open ? 248 : 64, background: c.nav, borderRight: `1px solid ${c.line}`, padding: "14px 12px 12px", boxSizing: "border-box", display: narrow && !drawer ? "none" : "flex", flexDirection: "column", gap: 1, overflow: "auto",
        ...(narrow ? { position: "fixed", top: 0, bottom: 0, left: 0, zIndex: 81, width: 280, boxShadow: c.shadow } : {}) }}>
        {open ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0 14px 8px" }}>
            <img className="only-light" src={logo} alt="BASECOM" style={{ width: 120, height: "auto" }} /><img className="only-dark" src={logoNeg} alt="BASECOM" style={{ width: 120, height: "auto" }} />
            <button onClick={toggle} aria-label={narrow ? "Fechar menu" : "Recolher menu (mostra «O meu dia»)"} title={narrow ? "Fechar menu" : "Recolher menu (mostra «O meu dia»)"} style={{ border: 0, background: "transparent", cursor: "pointer", color: c.faint, width: 28, height: 28, borderRadius: 8 }}>
              <Icon d="M15 18l-6-6 6-6" size={16} />
            </button>
          </div>
        ) : (
          // Menu recolhido (desenho «O meu dia», 30 nov): botão para abrir o menu num quadrado cinzento.
          <button onClick={toggle} aria-label="Abrir menu" title="Abrir menu" style={{ alignSelf: "center", border: 0, background: c.fill, cursor: "pointer", color: c.ink, width: 40, height: 40, borderRadius: 12, marginBottom: 14, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            <Icon d="M15 18l-6-6 6-6" size={16} />
          </button>
        )}
        {open && <SearchBox onOpen={openCompany} />}
        {groups.map((g) => {
          const list = items.filter((n) => n.group === g);
          if (!list.length) return null;
          return (
            <div key={g || "main"} role="group" aria-label={g || "Principal"} style={{ display: "flex", flexDirection: "column", gap: open ? 1 : 4, marginTop: g ? (open ? 14 : 8) : 0, paddingTop: g && !open ? 8 : 0, borderTop: g && !open ? `1px solid ${c.line}` : "none" }}>
              {g && open && <span style={{ fontSize: 12, fontWeight: 600, color: c.faint, padding: "0 10px 4px" }}>{g}</span>}
              {list.map((n) => {
                const on = n.id === page;
                // 14/12/2026: o Administrador não vê contadores de tarefas por fazer (Agenda) — só informação de gestão.
                const b = user.role === "admin" && n.id === "agenda" ? undefined : badges[n.id];
                return (
                  <button key={n.id} className="bc-navitem" onClick={() => navigate(n.id)} title={n.label} aria-current={on ? "page" : undefined}
                    style={{ display: "flex", alignItems: "center", gap: 10, height: open ? 32 : 40, padding: open ? "0 10px" : 0, borderRadius: open ? 8 : 12, border: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 14, textAlign: "left", color: c.ink, background: on ? c.selected : "transparent", fontWeight: on ? 700 : 500, justifyContent: open ? "flex-start" : "center" }}>
                    <span style={{ color: on ? c.accent : c.muted, display: "inline-flex", position: "relative" }}>
                      <Icon d={n.d} />
                      {!open && (!!b || (n.id === "agenda" && due.length > 0)) && <span style={{ position: "absolute", top: -3, right: -5, width: 7, height: 7, borderRadius: 999, background: n.id === "agenda" && due.length > 0 ? c.danger : c.faint }} />}
                    </span>
                    {open && <span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{n.label}</span>}
                    {open && !!b && (
                      <span title={n.id === "recebidas" ? "Chamadas perdidas por retribuir" : n.id === "pendencias" ? "Pendências abertas" : n.id === "tickets" ? "Tickets abertos" : undefined}
                        style={{ fontSize: 12.5, fontWeight: 500, color: c.muted, fontVariantNumeric: "tabular-nums" }}>{b > 99 ? "99+" : b}</span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
        <div style={{ flex: 1, minHeight: 16 }} />
        {open && <LateTasksBox due={due} open={open} onAgenda={() => navigate("agenda")} />}
        {user.role !== "admin" && <HelpButton open={open} />}
        {/* Rodapé (guia v2): cartão com a foto, o nome e o estado; abre Aparência, Telemóvel e Terminar sessão. */}
        <div style={{ position: "relative" }}>
          <button onClick={() => setMenu(!menu)} aria-expanded={menu} title="A minha conta" style={{ width: "100%", border: 0, background: open ? c.card : "transparent", borderRadius: 14, padding: open ? "9px 10px" : "4px 0", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontFamily: "inherit", color: c.ink, textAlign: "left", justifyContent: open ? "flex-start" : "center", boxShadow: open ? "0 1px 2px rgba(0,0,0,.06)" : "none" }}>
            <span style={{ position: "relative", display: "inline-flex" }}>
              <Avatar name={user.name} photo={user.photo} size={open ? 32 : 38} />
              {!open && user.role !== "admin" && <span aria-hidden="true" style={{ position: "absolute", right: -1, bottom: -1, width: 10, height: 10, borderRadius: 999, background: state === "working" ? c.ok : state === "client" ? c.accent : c.faint, boxShadow: `0 0 0 2px ${c.nav}` }} />}
            </span>
            {open && (
              <span style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
                <span style={{ fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{user.name}</span>
                <span style={{ fontSize: 12.5, color: c.muted, display: "flex", alignItems: "center", gap: 5 }}>
                  {user.role === "admin" ? `${ROLE_LABEL[user.role]} · v${__APP_VERSION__}` : <><span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 999, background: state === "working" ? c.ok : state === "client" ? c.accent : c.faint }} />{state ? STATE_LABEL[state as keyof typeof STATE_LABEL] ?? state : "Sem estado"}</>}
                </span>
              </span>
            )}
            {open && <span style={{ color: c.faint }}><Icon d="M9 18l6-6-6-6" size={14} /></span>}
          </button>
          {menu && (
            <div role="menu" onMouseLeave={() => setMenu(false)} style={{ position: "absolute", bottom: "100%", left: 0, marginBottom: 6, width: 236, zIndex: 70, background: c.card, borderRadius: 14, boxShadow: c.shadow, padding: 6, display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 12, color: c.muted, padding: "6px 10px" }}>{PROFILE_LABEL[profileOf(user)]} · v{__APP_VERSION__}</span>
              {([["Aparência e foto", () => setLooks(true)], ["Telemóvel (app BASECOM)", () => setPhoneOpen(true)]] as const).map(([t, fn]) => (
                <button key={t} role="menuitem" onClick={() => { setMenu(false); fn(); }} style={menuItem}>{t}</button>
              ))}
              <div style={{ height: 1, background: c.line, margin: "4px 6px" }} />
              <button role="menuitem" onClick={onLogout} style={{ ...menuItem, color: c.danger }}>Terminar sessão</button>
            </div>
          )}
          {looks && <Appearance user={user} onClose={() => setLooks(false)} onUser={(u) => onUser?.(u)} />}
        </div>
      </nav>
      {/* Menu recolhido: o espaço que ficava com os nomes do menu mostra «O meu dia». */}
      {!open && <MyDayPanel isAdmin={user.role === "admin"} onAgenda={() => onNavigate("agenda")} onOpps={() => onNavigate("oportunidades")} onOpenCompany={onOpenCompany} />}
      <IncomingBanner onOpenCompany={onOpenCompany} bigScript={user.role !== "admin" && !user.fieldSales} />
      <TaskBanner due={due} onOpenCompany={onOpenCompany} />
      <ShellUpdateNote />
      {user.role !== "sales" && <HelpAlerts onOpenCompany={onOpenCompany} />}
      <ClientBanner hidden={page === "novos"} onOpenCompany={onOpenCompany} />
      {phoneOpen && <PhoneDialog onClose={() => setPhoneOpen(false)} />}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {/* Barra de topo (52 px): seletor de estado e sino, à direita. */}
        <header style={{ flex: "0 0 52px", display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 14, padding: narrow ? "0 16px" : "0 24px", borderBottom: `1px solid ${c.line}`, background: c.surface }}>
          {narrow && (
            <button onClick={() => setDrawer(true)} aria-label="Abrir menu" title="Abrir menu" style={{ marginRight: "auto", border: 0, background: c.fill, cursor: "pointer", color: c.ink, width: 40, height: 40, borderRadius: 12, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
              <Icon d="M4 6h16M4 12h16M4 18h16" size={20} />
            </button>
          )}
          <div id={TOPBAR_PAGE_ID} style={{ display: "contents" }} />
          <div id={TOPBAR_STATES_ID} style={{ display: "contents" }} />
          {user.role !== "admin" && page !== "novos" && <WorkStates role={user.role} />}
          <Bell onOpenCompany={onOpenCompany} />
        </header>
        <main style={{ flex: 1, minWidth: 0, padding: narrow ? "18px 20px" : "26px 40px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 18, overflow: "auto" }}>{children}</main>
      </div>
    </div>
  );
}

const menuItem = { border: 0, background: "transparent", textAlign: "left" as const, padding: "8px 10px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit", fontSize: 14, color: c.ink, fontWeight: 500 };

/** Pesquisa global: NIF, telefone, nome, decisor ou email. Enter abre o primeiro resultado. */
function SearchBox({ onOpen }: { onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [sel, setSel] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    const t = setTimeout(() => api.search(q).then((r) => { setHits(r); setSel(0); }).catch(() => setHits([])), 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setHits(null); };
    document.addEventListener("mousedown", out);
    return () => document.removeEventListener("mousedown", out);
  }, []);
  const open = (id: string) => { onOpen(id); setHits(null); setQ(""); };
  return (
    <div ref={box} style={{ position: "relative", marginBottom: 12 }}>
      <span aria-hidden="true" style={{ position: "absolute", left: 10, top: 9, color: c.muted }}><Icon d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4" size={16} /></span>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar" title="NIF, nome, telefone, decisor ou email" aria-label="Pesquisar empresas"
        onKeyDown={(e) => {
          if (!hits?.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((sel + 1) % hits.length); }
          if (e.key === "ArrowUp") { e.preventDefault(); setSel((sel - 1 + hits.length) % hits.length); }
          if (e.key === "Enter" && !hits[sel]!.foreign) open(hits[sel]!.id);
          if (e.key === "Escape") setHits(null);
        }}
        style={{ width: "100%", boxSizing: "border-box", height: 34, border: 0, borderRadius: 10, padding: "0 10px 0 34px", fontSize: 14, background: c.selected, color: c.ink }} />
      {hits && (
        <div role="listbox" style={{ position: "absolute", top: 40, left: 0, width: 340, zIndex: 40, background: c.card, borderRadius: 14, boxShadow: c.shadow, padding: 6 }}>
          <div style={{ fontSize: 12, color: c.muted, padding: "4px 8px" }}>{hits.length ? `${hits.length === 8 ? "Primeiros 8" : hits.length} resultado${hits.length === 1 ? "" : "s"}` : "Sem resultados"}</div>
          {hits.map((h, i) => h.foreign ? (
            <div key={h.id} role="option" aria-selected={false} aria-disabled="true" style={{ display: "flex", flexDirection: "column", gap: 2, padding: 8, borderRadius: 8, background: c.brandSoft }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>NIF {h.nif}</span>
              <span style={{ fontSize: 12, color: c.muted, whiteSpace: "normal" }}>Na carteira de outro comercial.</span>
            </div>
          ) : (
            <button key={h.id} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => open(h.id)}
              style={{ display: "flex", flexDirection: "column", gap: 2, width: "100%", textAlign: "left", border: 0, borderRadius: 8, padding: "8px", cursor: "pointer", background: i === sel ? c.selected : "transparent", color: c.ink, fontFamily: "inherit" }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{h.name}</span>
              <span style={{ fontSize: 12, color: c.muted }}>NIF {h.nif} · {h.municipality ?? "—"} · {h.owner ?? "sem carteira"}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const hhmm = (iso: string) => {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" })} ${t}`;
};

/**
 * «O meu dia» (desenho de 30 nov, menu recolhido): pontos do ciclo num anel, números de hoje, saída prevista e saldo,
 * as próximas tarefas (atrasadas a vermelho, hoje a laranja) e as oportunidades em atraso. Atualiza a cada 30 s.
 */
function MyDayPanel({ isAdmin, onAgenda, onOpps, onOpenCompany }: { isAdmin?: boolean; onAgenda: () => void; onOpps: () => void; onOpenCompany: (id: string) => void }) {
  const [d, setD] = useState<MyDay | null>(null);
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    const load = () => api.myDay().then((x) => { setD(x); setLoadedAt(Date.now()); }).catch(() => undefined);
    load();
    const t = setInterval(load, 30_000);
    // O tempo de trabalho sobe a cada minuto, entre leituras.
    const k = setInterval(() => tick((x) => x + 1), 15_000);
    return () => { clearInterval(t); clearInterval(k); };
  }, []);
  const box = { background: c.card, borderRadius: 18, padding: "16px 18px", boxShadow: "0 1px 2px rgba(0,0,0,.05)", display: "flex", flexDirection: "column" as const, gap: 10 };
  const lab = { fontSize: 12.5, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase" as const, color: c.muted };
  const big = { fontSize: 32, lineHeight: "34px", fontWeight: 800, fontVariantNumeric: "tabular-nums" as const, letterSpacing: "-0.5px" };
  const small = { fontSize: 12.5, color: c.muted };
  const today = new Date().toDateString();
  const mins = (s: number) => `${Math.max(0, Math.round(s / 60))} min`;
  return (
    <aside aria-label="O meu dia" style={{ flex: "0 0 300px", background: c.nav, borderRight: `1px solid ${c.line}`, padding: "22px 16px 16px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 12, overflow: "auto" }}>
      <div style={{ padding: "0 4px 4px" }}>
        <h2 style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: "-0.6px" }}>O meu dia</h2>
        <span style={{ fontSize: 14, color: c.muted }}>{(() => { const t = new Date().toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" }); return t.charAt(0).toUpperCase() + t.slice(1); })()}</span>
      </div>
      {!d ? <span style={{ fontSize: 13, color: c.muted, padding: "0 4px" }}>A carregar…</span> : <>
        {/* Pontos do ciclo: anel laranja (confirmados) e laranja claro (propostas abertas, previsão). */}
        {(() => {
          const p = d.points, goal = p.next?.points ?? Math.max(1, p.confirmed + p.forecast);
          const R = 30, L = 2 * Math.PI * R, f1 = Math.min(1, p.confirmed / goal), f2 = Math.min(1 - f1, p.forecast / goal);
          return (
            <div style={{ ...box, flexDirection: "row", alignItems: "center", gap: 16 }}>
              <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={`${p.confirmed} pontos${p.next ? ` de ${p.next.points}` : ""}`} style={{ flex: "0 0 76px", transform: "rotate(-90deg)" }}>
                <circle cx="38" cy="38" r={R} fill="none" stroke={c.fill} strokeWidth="9" />
                {f2 > 0 && <circle cx="38" cy="38" r={R} fill="none" stroke={c.accent} strokeOpacity="0.3" strokeWidth="9" strokeDasharray={`${(f1 + f2) * L} ${L}`} />}
                <circle cx="38" cy="38" r={R} fill="none" stroke={c.accent} strokeWidth="9" strokeLinecap={f1 > 0 ? "round" : "butt"} strokeDasharray={`${f1 * L} ${L}`} />
              </svg>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span style={{ ...lab, color: c.accent }}>Pontos · {p.cycle}</span>
                <span style={{ ...big, fontSize: 28 }}>{fmtInt(p.confirmed)}</span>
                {p.next && <span style={small}>de {fmtInt(p.next.points)}</span>}
                {p.forecast > 0 && <span style={small}><b style={{ color: c.accent }}>+{fmtInt(p.forecast)}</b> em propostas</span>}
              </div>
            </div>
          );
        })()}
        <div style={box}>
          <span style={lab}>Hoje</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            {([["chamadas", d.calls], ["propostas", d.proposals], ["vendas", d.sales]] as const).map(([k, v]) => (
              <span key={k} style={{ display: "flex", flexDirection: "column" }}><span style={big}>{v}</span><span style={{ fontSize: 13, color: c.muted }}>{k}</span></span>
            ))}
          </div>
          <span style={{ fontSize: 12.5, color: c.faint }}>{d.effective} atendida{d.effective === 1 ? "" : "s"} · {d.refusals ?? 0} recusa{d.refusals === 1 ? "" : "s"} · {d.incoming.received} recebida{d.incoming.received === 1 ? "" : "s"}{d.incoming.toReturn > 0 ? ` · ${d.incoming.toReturn} por retribuir` : ""}</span>
        </div>
        <div style={box}>
          {/* 02 dez: conta para cima — do 0 até às horas previstas do dia (8:00); se passar, continua a contar. */}
          {(() => {
            const open = !!d.ponto.expectedExit;
            const worked = d.ponto.presenceSeconds + (open ? Math.max(0, Math.floor((Date.now() - loadedAt) / 1000)) : 0);
            const goal = d.ponto.expectedSeconds;
            const over = goal > 0 && worked >= goal;
            const hm = (x: number) => `${Math.floor(x / 3600)}:${String(Math.floor((x % 3600) / 60)).padStart(2, "0")}`;
            return <>
              <span style={lab}>Tempo de trabalho</span>
              <span style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ ...big, fontSize: 40, lineHeight: "44px" }}>{hm(worked)}</span>
                {goal > 0 && <span style={small}>de {hm(goal)}</span>}
              </span>
              {goal > 0 && <span aria-hidden="true" style={{ height: 5, borderRadius: 999, background: c.fill, overflow: "hidden" }}><span style={{ display: "block", height: 5, width: `${Math.min(100, (worked / goal) * 100)}%`, background: over ? c.ok : c.accent }} /></span>}
              {over && <span style={{ fontSize: 12.5, color: c.ok, fontWeight: 700 }}>Horas do dia cumpridas · +{hm(worked - goal)}</span>}
            </>;
          })()}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={small}>Entrada</span><b style={{ fontSize: 16, fontVariantNumeric: "tabular-nums" }}>{d.ponto.entrada ? new Date(d.ponto.entrada).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }) : "—"}</b></span>
            <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={small}>Intervalo</span><b style={{ fontSize: 16, color: d.breakUsed > d.breakLimit ? c.danger : c.ink, fontVariantNumeric: "tabular-nums" }}>{Math.round(d.breakUsed / 60)}/{Math.round(d.breakLimit / 60)} min</b>
              <span aria-hidden="true" style={{ height: 3, borderRadius: 999, background: c.fill, overflow: "hidden" }}><span style={{ display: "block", height: 3, width: `${Math.min(100, (d.breakUsed / Math.max(1, d.breakLimit)) * 100)}%`, background: d.breakUsed > d.breakLimit ? c.danger : c.accent }} /></span></span>
            <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={small}>{d.supportSeconds > 0 ? "Apoio" : "Em cliente"}</span><b style={{ fontSize: 16, fontVariantNumeric: "tabular-nums" }}>{mins(d.supportSeconds > 0 ? d.supportSeconds : d.clientSeconds)}</b></span>
          </div>
        </div>
        <div style={box}>
          <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={lab}>A seguir</span>
            {!isAdmin && d.late > 0 && <button onClick={onAgenda} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: c.danger }}>{d.late} atrasada{d.late === 1 ? "" : "s"}</button>}
          </span>
          {d.next.length === 0 && <span style={{ fontSize: 13, color: c.muted }}>Sem tarefas.</span>}
          {d.next.map((t) => {
            const at = new Date(t.dueAt), lateT = at < new Date(), isToday = at.toDateString() === today;
            const bar = lateT ? c.danger : isToday ? c.accent : c.faint;
            return (
              <button key={t.id} onClick={() => onOpenCompany(t.companyId)} style={{ border: 0, background: "transparent", padding: "2px 0 2px 12px", cursor: "pointer", textAlign: "left", fontFamily: "inherit", color: c.ink, boxShadow: `inset 3px 0 0 ${bar}`, display: "flex", flexDirection: "column", gap: 1 }}>
                <b style={{ fontSize: 14 }}>{t.company}</b>
                <span style={{ fontSize: 12.5, color: lateT ? c.danger : c.muted }}>{t.type} · {isToday ? "hoje, " : ""}{hhmm(t.dueAt)}</span>
              </button>
            );
          })}
          <button onClick={onAgenda} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: c.accent, textAlign: "left" }}>Abrir a Agenda</button>
        </div>
        {(d.oppsLate > 0 || d.oppsWarn > 0) && (
          <button onClick={onOpps} style={{ ...box, flexDirection: "row", alignItems: "center", gap: 12, border: 0, cursor: "pointer", fontFamily: "inherit", color: c.ink, textAlign: "left" }}>
            <span aria-hidden="true" style={{ width: 40, height: 40, flex: "0 0 40px", borderRadius: 12, background: d.oppsLate ? c.danger : c.warn, color: "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 12h.01" size={20} /></span>
            <span style={{ flex: 1, display: "flex", flexDirection: "column" }}>
              <b style={{ fontSize: 15 }}>{d.oppsLate + d.oppsWarn} oportunidade{d.oppsLate + d.oppsWarn === 1 ? "" : "s"}</b>
              <span style={{ fontSize: 12.5, color: c.muted }}>{d.oppsLate > 0 ? `${d.oppsLate} em atraso` : ""}{d.oppsLate > 0 && d.oppsWarn > 0 ? " · " : ""}{d.oppsWarn > 0 ? `${d.oppsWarn} em alerta` : ""} · sem atividade</span>
            </span>
            <span style={{ color: c.faint }}><Icon d="M9 18l6-6-6-6" size={14} /></span>
          </button>
        )}
      </>}
    </aside>
  );
}

/** Avisos (sino na barra de topo, guia v2): ponto laranja quando há avisos por ler; popover com a lista. */
function Bell({ onOpenCompany }: { onOpenCompany: (id: string) => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.notifications>> | null>(null);
  const [show, setShow] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const load = () => api.notifications().then(setData).catch(() => undefined);
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!show) return;
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setShow(false); };
    document.addEventListener("mousedown", out);
    return () => document.removeEventListener("mousedown", out);
  }, [show]);
  const toggle = () => { setShow(!show); if (!show && data?.unread) api.readNotifications().then(() => setData({ ...data, unread: 0 })).catch(() => undefined); };
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button onClick={toggle} title="Avisos" aria-label={data?.unread ? `Avisos · ${data.unread} por ler` : "Avisos"} style={{ position: "relative", width: 34, height: 34, borderRadius: 999, border: 0, background: show ? c.fill : "transparent", color: c.muted, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
        <Icon d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" size={19} />
        {!!data?.unread && <span aria-hidden="true" style={{ position: "absolute", top: 6, right: 7, width: 8, height: 8, borderRadius: 999, background: c.accent, boxShadow: `0 0 0 2px ${c.surface}` }} />}
      </button>
      {show && (
        <div role="dialog" aria-label="Avisos" style={{ position: "absolute", right: 0, top: 42, width: 380, maxHeight: 480, overflow: "auto", background: c.card, borderRadius: 16, boxShadow: c.shadow, zIndex: 80, padding: 8 }}>
          <div style={{ padding: "8px 10px 10px", fontSize: 15, fontWeight: 800 }}>Avisos</div>
          {!data?.items.length && <div style={{ padding: "4px 10px 12px", fontSize: 13, color: c.muted }}>Sem avisos.</div>}
          {data?.items.map((n) => (
            <div key={n.id} onClick={() => { if (n.companyId) { onOpenCompany(n.companyId); setShow(false); } }} style={{ padding: "10px", borderTop: `1px solid ${c.line}`, fontSize: 13.5, cursor: n.companyId ? "pointer" : "default", display: "flex", gap: 10 }}>
              <span aria-hidden="true" style={{ marginTop: 6, width: 7, height: 7, flex: "0 0 7px", borderRadius: 999, background: n.read ? "transparent" : c.accent }} />
              <span><span style={{ display: "block" }}>{n.text}</span><span style={{ fontSize: 12, color: c.faint }}>{new Date(n.createdAt).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" })}</span></span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Aparência (desenho 6): tema por pessoa e foto. */
function Appearance({ user, onClose, onUser }: { user: User; onClose: () => void; onUser: (u: User) => void }) {
  const [theme, setThemeState] = useState<ThemePref>(user.theme ?? "light");
  const [signing, setSigning] = useState(false);
  const [err, setErr] = useState("");
  const pick = (t: ThemePref) => { setThemeState(t); applyTheme(t); api.setTheme(t).then(() => onUser({ ...user, theme: t })).catch((e) => setErr(e.message)); };
  const card = (t: ThemePref, label: string, preview: ReactNode, note?: string) => (
    <button role="radio" aria-checked={theme === t} onClick={() => pick(t)} style={{ border: theme === t ? `2px solid ${c.brand}` : `1px solid ${c.line}`, background: theme === t ? c.brandSoft : c.card, borderRadius: 14, padding: theme === t ? 9 : 10, display: "flex", flexDirection: "column", gap: 8, cursor: "pointer", fontFamily: "inherit", textAlign: "left", color: c.ink }}>
      {preview}<b style={{ fontSize: 14 }}>{label}</b>{note && <span style={{ fontSize: 12, color: c.muted, marginTop: -4 }}>{note}</span>}
    </button>
  );
  const mini = (bg: string, side: string, bar: string, panel: string) => (
    <span aria-hidden="true" style={{ height: 72, borderRadius: 10, background: bg, display: "flex", gap: 6, padding: 8, boxSizing: "border-box", border: `1px solid ${c.line}` }}>
      <span style={{ width: 22, borderRadius: 6, background: side }} />
      <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}><span style={{ height: 10, width: "60%", borderRadius: 4, background: bar }} /><span style={{ flex: 1, borderRadius: 6, background: panel }} /></span>
    </span>
  );
  return (
    <Modal title="Aparência" onClose={onClose} width={600}>
      <span style={{ fontSize: 13, color: c.muted }}>Fica guardado para o seu login, em qualquer computador.</span>
      <div role="radiogroup" aria-label="Tema" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
        {card("light", "Claro", mini("#F5F5F7", "#FFFFFF", "#0B0B0B", "#FFFFFF"))}
        {card("dark", "Escuro", mini("#121826", "#0E1320", "#E8ECF4", "#1B2335"))}
        {card("auto", "Automático", <span aria-hidden="true" style={{ height: 72, borderRadius: 10, overflow: "hidden", display: "flex", border: `1px solid ${c.line}` }}><span style={{ flex: 1, background: "#F5F5F7" }} /><span style={{ flex: 1, background: "#121826" }} /></span>, "Segue o Windows ou o Mac")}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, borderTop: `1px solid ${c.line}`, paddingTop: 14 }}>
        <Avatar name={user.name} photo={user.photo} size={56} />
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <b style={{ fontSize: 14 }}>A sua foto</b>
          <span style={{ display: "flex", gap: 8 }}>
            <label style={{ ...btn, height: 34, display: "inline-flex", alignItems: "center", fontSize: 13 }}>Escolher foto
              <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) resizePhoto(f).then((ph) => api.setPhoto(user.id, ph).then(() => onUser({ ...user, photo: ph }))).catch((x) => setErr(x.message)); }} />
            </label>
            {user.photo && <button style={{ ...btn, height: 34, fontSize: 13 }} onClick={() => api.setPhoto(user.id, null).then(() => onUser({ ...user, photo: null })).catch((x) => setErr(x.message))}>Tirar foto</button>}
          </span>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, borderTop: `1px solid ${c.line}`, paddingTop: 14 }}>
        <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><b style={{ fontSize: 14 }}>A sua assinatura</b>
          <span style={{ fontSize: 12, color: c.muted }}>{user.mobile ? `${user.jobTitle ?? ""} · ${user.mobile}` : "Ainda sem assinatura nas mensagens de WhatsApp e email."}</span></span>
        <button style={{ ...btn, height: 34, fontSize: 13 }} onClick={() => setSigning(true)}>{user.mobile ? "Alterar" : "Preencher"}</button>
      </div>
      {signing && <SignatureDialog user={user} onClose={() => setSigning(false)} onDone={() => { setSigning(false); api.me().then((u) => u && onUser(u)).catch(() => undefined); }} />}
      {user.role !== "sales" && <DialPref />}
      <ErrorText>{err}</ErrorText>
      <div style={{ display: "flex", justifyContent: "flex-end" }}><button style={btnDark} onClick={onClose}>Fechar</button></div>
    </Modal>
  );
}

/** Opção pessoal do Administrador: sem telemóvel BASECOM, as chamadas saem pelo computador (Mac: FaceTime → iPhone). */
function DialPref() {
  const [on, setOn] = useState(dialPref.get());
  return (
    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", borderTop: `1px solid ${c.line}`, paddingTop: 14, fontSize: 14, cursor: "pointer" }}>
      <input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); dialPref.set(e.target.checked); }} style={{ marginTop: 3 }} />
      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><b>Ligar pelo computador</b>
        <span style={{ fontSize: 12, color: c.muted }}>Sem telemóvel BASECOM ligado, «Iniciar chamada» abre a chamada no computador (no Mac, pelo FaceTime e o iPhone). No fim, carregue em «Desligar» no CRM. Fica só neste computador.</span></span>
    </label>
  );
}

/** 26 nov: programa do computador antigo (sem caixas por cima de tudo nem ecrã proporcional): pede para reinstalar. */
function ShellUpdateNote() {
  const b = (window as unknown as { basecom?: { version?: string; overlay?: unknown } }).basecom;
  const [hide, setHide] = useState(() => { try { return sessionStorage.getItem("bc_shell_note") === "1"; } catch { return false; } });
  if (!b || b.overlay || hide) return null;
  return (
    <div role="status" style={{ position: "fixed", left: "50%", bottom: 16, transform: "translateX(-50%)", zIndex: 110, background: c.fill, border: "1px solid transparent", borderRadius: 12, boxShadow: "0 8px 24px rgba(0,0,0,.15)", padding: "10px 14px", fontSize: 13, display: "flex", gap: 10, alignItems: "center" }}>
      Há uma versão nova do programa BASECOM CRM para o computador (caixas de chamada por cima de tudo e ecrã proporcional). Peça ao Administrador o instalador.
      <button style={{ border: 0, background: "none", cursor: "pointer", fontWeight: 700, color: c.muted }} onClick={() => { setHide(true); try { sessionStorage.setItem("bc_shell_note", "1"); } catch { /* */ } }}>Fechar</button>
    </div>
  );
}
