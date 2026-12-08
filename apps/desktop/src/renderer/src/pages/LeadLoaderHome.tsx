import { useRef, useState } from "react";
import { api, type User } from "../api";
import { btn, c, card } from "../ui";
import logo from "../assets/logo-horizontal.webp";
import logoNeg from "../assets/logo-negativo.webp";
import { NewCompanyDialog } from "./NewCompany";

/**
 * Perfil «Carregador de leads» (07/12/2026): o único ecrã é a «Nova empresa».
 * Não há menu, pesquisa, lista de empresas nem fichas; o servidor recusa tudo o resto.
 */
export function LeadLoaderHome({ user, onLogout }: { user: User; onLogout: () => void }) {
  return (
    <div style={{ minHeight: "100vh", background: c.surface, color: c.ink }}>
      <header style={{ display: "flex", alignItems: "center", gap: 16, padding: "14px 28px", borderBottom: `1px solid ${c.line}`, background: c.card }}>
        <img className="only-light" src={logo} alt="BASECOM" style={{ width: 120, height: "auto" }} /><img className="only-dark" src={logoNeg} alt="BASECOM" style={{ width: 120, height: "auto" }} />
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 14, color: c.muted }}>{user.name} · Carregador de leads</span>
        <button style={{ ...btn, height: 32 }} onClick={onLogout}>Sair</button>
      </header>
      <main style={{ maxWidth: 880, margin: "0 auto", padding: "28px 24px 48px", display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 16 }}>
          <div style={{ flex: 1 }}>
            <h1 style={{ margin: 0, fontSize: 30 }}>Nova empresa</h1>
            <p style={{ margin: "6px 0 0", color: c.muted, fontSize: 14 }}>Este acesso só cria empresas novas, uma a uma ou por Excel (o mesmo modelo da importação). Não mostra a base de dados nem os contactos.</p>
          </div>
          <LoadExcel />
        </div>
        <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, padding: "20px 24px" }}>
          <NewCompanyDialog asPage onClose={() => undefined} onOpen={() => undefined} />
        </section>
      </main>
    </div>
  );
}

type LoadResult = Awaited<ReturnType<typeof api.importLeads>>;
const n = (x: number) => x.toLocaleString("pt-PT");

/**
 * 08/12/2026: «Carregar Excel» — o mesmo ficheiro da importação de empresas.
 * Só entram empresas novas, sem carteira, e ficam logo disponíveis no Ligar. As que já existem não mudam.
 */
function LoadExcel() {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<LoadResult | null>(null);
  const [err, setErr] = useState("");
  async function pick(f: File | undefined) {
    if (!f) return;
    setBusy(true); setErr(""); setRes(null);
    try { setRes(await api.importLeads(f)); } catch (e) { setErr(e instanceof Error ? e.message : "Não foi possível carregar o ficheiro."); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  }
  return (
    <>
      <input ref={input} type="file" accept=".xlsx" style={{ display: "none" }} onChange={(e) => void pick(e.target.files?.[0])} />
      <button style={{ ...btn, background: c.brand, color: "#fff", borderColor: c.brand, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "A carregar…" : "Carregar Excel"}
      </button>
      {(res || err) && (
        <div role="dialog" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 90 }} onClick={() => { setRes(null); setErr(""); }}>
          <div style={{ ...card, background: c.card, border: `1px solid ${c.line}`, padding: "22px 26px", width: 420 }} onClick={(e) => e.stopPropagation()}>
            {err ? (
              <>
                <h2 style={{ margin: "0 0 8px", fontSize: 20 }}>Ficheiro não carregado</h2>
                <p style={{ margin: 0, color: c.danger, fontSize: 14 }}>{err}</p>
              </>
            ) : res && (
              <>
                <h2 style={{ margin: "0 0 12px", fontSize: 20 }}>Ficheiro carregado</h2>
                <Line label="Empresas novas (já disponíveis no Ligar)" value={n(res.created)} strong />
                <Line label="Já existiam no CRM (não foram alteradas)" value={n(res.existed)} />
                <Line label="Não entraram (sem NIF, sem nome ou a rever)" value={n(res.notImported)} />
                {res.toCheck > 0 && <p style={{ margin: "10px 0 0", fontSize: 13, color: c.muted }}>{n(res.toCheck)} das novas ficaram marcadas para o Administrador verificar (NIF ou possível duplicado).</p>}
              </>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}><button style={btn} onClick={() => { setRes(null); setErr(""); }}>Fechar</button></div>
          </div>
        </div>
      )}
    </>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: `1px solid ${c.line}`, fontSize: 14 }}>
      <span style={{ color: strong ? c.ink : c.muted }}>{label}</span><b style={{ color: strong ? c.brand : c.ink }}>{value}</b>
    </div>
  );
}
