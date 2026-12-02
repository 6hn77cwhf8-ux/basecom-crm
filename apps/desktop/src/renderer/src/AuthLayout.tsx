import type { ReactNode } from "react";
import { c } from "./ui";
import logo from "./assets/logo-horizontal.webp";
import logoNeg from "./assets/logo-negativo.webp";

/**
 * Ecrãs de entrada (login, 2FA, nova palavra-passe) — design v2 (guia, secção 9): janela centrada sobre o fundo do menu
 * lateral, com o logótipo e os campos agrupados.
 */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, boxSizing: "border-box", background: c.nav, color: c.ink }}>
      <section style={{ width: "100%", maxWidth: 440, background: c.card, borderRadius: 22, boxShadow: c.shadow, padding: "36px 36px 30px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 22 }}>
        <img className="only-light" src={logo} alt="BASECOM" style={{ width: 150, height: "auto" }} />
        <img className="only-dark" src={logoNeg} alt="BASECOM" style={{ width: 150, height: "auto" }} />
        <header style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 28, lineHeight: "34px", fontWeight: 800, letterSpacing: "-0.6px" }}>{title}</h1>
          {subtitle && <p style={{ margin: 0, fontSize: 14.5, lineHeight: "21px", color: c.muted }}>{subtitle}</p>}
        </header>
        {children}
        <p style={{ margin: 0, fontSize: 12.5, color: c.faint }}>Acesso reservado à equipa BASECOM · versão {__APP_VERSION__}</p>
      </section>
    </main>
  );
}
