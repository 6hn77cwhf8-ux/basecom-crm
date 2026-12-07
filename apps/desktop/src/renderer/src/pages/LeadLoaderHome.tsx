import type { User } from "../api";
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
        <div>
          <h1 style={{ margin: 0, fontSize: 30 }}>Nova empresa</h1>
          <p style={{ margin: "6px 0 0", color: c.muted, fontSize: 14 }}>Este acesso só cria empresas novas. Não mostra a base de dados nem os contactos.</p>
        </div>
        <section style={{ ...card, background: c.card, border: `1px solid ${c.line}`, padding: "20px 24px" }}>
          <NewCompanyDialog asPage onClose={() => undefined} onOpen={() => undefined} />
        </section>
      </main>
    </div>
  );
}
