import { createRoot } from "react-dom/client";
import { btn, btnDark, c } from "./ui";

export type OpChoice = "change" | "new";
type Conflict = { code: "op_conflict"; openOp: string; newOp: string };

/**
 * 18/12/2026 (Leonardo): cliente com uma OP aberta e o comercial indica outra → pergunta «alterar a OP ou nova?».
 * Corre o pedido; se o servidor responder com o conflito, mostra a pergunta e repete o pedido com a resposta.
 */
export async function withOpChoice<T>(run: (choice?: OpChoice) => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const data = (e as { data?: Partial<Conflict> }).data;
    if (data?.code !== "op_conflict") throw e;
    const choice = await askOpChoice(data.openOp ?? "", data.newOp ?? "");
    if (!choice) throw new Error("Nada foi guardado: escolha se altera a OP ou cria uma oportunidade nova.");
    return run(choice);
  }
}

function askOpChoice(openOp: string, newOp: string): Promise<OpChoice | null> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: OpChoice | null) => { root.unmount(); host.remove(); resolve(v); };
    root.render(
      <div role="dialog" aria-modal="true" aria-label="Cliente com OP aberta" style={{ position: "fixed", inset: 0, zIndex: 80, display: "grid", placeItems: "center", background: "rgba(0,0,0,0.28)" }} onClick={() => done(null)}>
        <div onClick={(e) => e.stopPropagation()} style={{ background: c.card, borderRadius: 22, width: 480, maxWidth: "92vw", padding: "28px 30px", display: "flex", flexDirection: "column", gap: 14, boxShadow: c.shadow }}>
          <h2 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>Cliente com OP aberta</h2>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>Este cliente já tem a <b>OP {openOp}</b> aberta. A OP {newOp} é a mesma negociação (alterar a OP) ou uma negociação nova?</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <button style={btn} onClick={() => done(null)}>Cancelar</button>
            <button style={btn} onClick={() => done("new")}>Nova oportunidade</button>
            <button autoFocus style={btnDark} onClick={() => done("change")}>Alterar para OP {newOp}</button>
          </div>
        </div>
      </div>,
    );
  });
}
