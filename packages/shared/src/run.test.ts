/** Ficheiros RUN/CB (09/12/2026): formatos variáveis do NOPTIS, com dados inventados. */
import { describe, expect, it } from "vitest";
import { checkChargeback, movementKind, parseCycle, parseRunSheet, type CbLine } from "./run.js";

// Formato «C1»: RUN com muitas colunas, totais à mão ao lado e bloco CB por baixo.
const C1 = [
  ["Função", "Nome do DC", "NIF", "NIF Único", "Nome Cliente", "Tipo Movimento", "Cross-Sell/Up-Sell", "Receita Liquida Cliente_inicio Ciclo", "Receita Liquida Cliente_Final Ciclo", "Receita Liquida", "Receita Ponderada", "Permanência Ponderada final ciclo (meses)", "Ponderador Permanência", "OBS", "Valor do cliente", "MULTIPLO COMISSIONAMENTO 2º ESCALÃO", "VALOR DA COMISSÃO COM PENALIZAÇÕES DE PEX"],
  ["Consultor Comercial", "Ana Teste", 500000001, 1, "ALFA EXEMPLO LDA", "Receita adicionada", "Up-Sell", 100, 150, 50, 50, 36, 1, "__", 50, 1.5, 75],
  ["Líder Equipa", "Leo Teste", 500000002, 1, "BETA FICÇÃO LDA", "Receita angariada", "", 0, 100, 100, 100, 37, 1, "__", 100, 7.5, 750],
  ["Líder Equipa", "Leo Teste", 500000003, 0, "GAMA DEMO LDA", "Receita fidelizada", "", 80, 80, 80, 32, 36, 0.4, "__", 0, 1.5, 0],
  [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, "total", 825],
  ["Nome", "NIF", "Nome Cliente", "Tipo Movimento", "% Chargeback", "CicloPagamento", "Mensalidade Final_Ciclo Comissionamento", "Mensalidade Atual", "Redução de Receita", "Tipo CB", "Multiplos Finais", "Charge Back a atribuir", null, null, null, "cb a reter", -250],
  ["Leo Teste", 500000002, "BETA FICÇÃO LDA", "Receita angariada", 1, "2025/C12", 100, 90, -10, "CB Parcial", 7.5, -75],
  [null, null, null, null, null, null, null, null, null, null, "total cb", -75],
];

describe("RUN/CB: leitura", () => {
  it("separa os blocos, encontra as colunas pelo nome e ignora os totais", () => {
    const f = parseRunSheet(C1);
    expect(f.run).toHaveLength(3);
    expect(f.cb).toHaveLength(1);
    expect(f.run[0]).toMatchObject({ nif: "500000001", kind: "Upsell", weighted: 50, clientValue: 50, multiple: 1.5, commission: 75, dc: "Ana Teste" });
    expect(f.run[1]!.kind).toBe("NN");
    expect(f.run[2]).toMatchObject({ kind: "FID", weighted: 32, clientValue: 0 });
    expect(f.cb[0]).toMatchObject({ nif: "500000002", kind: "NN", percent: 1, originCycle: "C12/2025", type: "partial", multiple: 7.5, amount: -75 });
  });

  it("formato curto (sem Função nem Nome do DC) e só CB provisório com título por cima", () => {
    const short = parseRunSheet([
      ["NIF", "Nome Cliente", "Tipo Movimento", "Cross-Sell/Up-Sell", "Receita Liquida", "Receita Ponderada", "Valor do cliente", "MULTIPLO COMISSIONAMENTO 2º ESCALÃO", "VALOR DA COMISSÃO COM PENALIZAÇÕES DE PEX"],
      [500000004, "DELTA LDA", "Receita adicionada", "Cross-Sell", 20, 20, 20, 4.5, 90],
    ]);
    expect(short.run[0]).toMatchObject({ kind: "XSell", dc: null, commission: 90 });
    const cbOnly = parseRunSheet([
      ["cb provisorio c5"], [],
      ["Nome", "NIF", "Nome Cliente", "Tipo Movimento", "% Chargeback", "CicloPagamento", "Mensalidade Final_Ciclo Comissionamento", "Mensalidade Atual", "Redução de Receita", "Tipo CB", "Multiplos Finais", "Charge Back a atribuir"],
      ["Leo Teste", "500000004", "DELTA LDA", "Receita adicionada", 1, "2026/C04", 221, 211, 10, "CB Parcial", 3.5, -34.27, -9.79, 1.5, -14.69],
    ]);
    expect(cbOnly.run).toHaveLength(0);
    expect(cbOnly.cb[0]).toMatchObject({ originCycle: "C04/2026", kind: "XSell", amount: -34.27 });
  });

  it("lê linhas do RUN coladas por baixo dos chargebacks, sem cabeçalho", () => {
    const f = parseRunSheet([...C1, ["Consultor Comercial", "Ana Teste", 500000005, 1, "EPS LDA", "Receita adicionada", "Up-Sell", 10, 15, 5, 5, 36, 1, "__", 5, 1.5, 7.5]]);
    expect(f.run).toHaveLength(4);
    expect(f.run[3]).toMatchObject({ nif: "500000005", kind: "Upsell", commission: 7.5 });
    expect(f.cb).toHaveLength(1);
    expect(f.warnings.join()).toMatch(/por baixo dos chargebacks/);
  });

  it("ignora notas à mão com NIF dentro do bloco", () => {
    const f = parseRunSheet([C1[0]!, C1[1]!, [null, null, 500000009, "NC", null, 7.45, null, 7.45, "nota", "C3/20206", null, "Leo"]]);
    expect(f.run).toHaveLength(1);
    expect(f.warnings[0]).toMatch(/notas à mão/);
  });

  it("ciclos e tipos", () => {
    expect(parseCycle("RUN___CB_C1_26.xlsx")).toBe("C01/2026");
    expect(parseCycle("2025/C13")).toBe("C13/2025");
    expect(parseCycle("C3/2026")).toBe("C03/2026");
    expect(movementKind("Receita fidelizada")).toBe("FID");
    expect(movementKind("Outra coisa")).toBeNull();
  });
});

describe("RUN/CB: não devolver mais do que ganhámos", () => {
  const cb = (o: Partial<CbLine>): CbLine => ({ row: 1, nif: "500000002", name: null, dc: null, movement: "Receita angariada", kind: "NN", percent: 1, originCycle: "C12/2026", monthlyBefore: 100, monthlyNow: 90, reduction: -10, type: "partial", multiple: 7.5, amount: -75, ...o });
  const origin = { cycle: "C12/2026", commission: 750, multiple: 7.5, revenueNet: 100, previousCb: 0 };

  it("dentro do que a venda rendeu: ok", () => {
    expect(checkChargeback(cb({}), "C13/2026", origin).status).toBe("ok");
  });
  it("chargebacks somados acima da comissão ganha: assinala", () => {
    const r = checkChargeback(cb({ amount: -300 }), "C13/2026", { ...origin, previousCb: -500 });
    expect(r.status).toBe("over");
    expect(r.messages[0]).toMatch(/Devolve 800,00 € .*rendeu 750,00 €/);
  });
  it("múltiplo do CB maior do que o da venda: assinala", () => {
    expect(checkChargeback(cb({ multiple: 8.5 }), "C13/2026", origin).status).toBe("over");
  });
  it("100 % depois de 6 meses e CB depois de 12 meses: aviso", () => {
    expect(checkChargeback(cb({ originCycle: "C03/2026" }), "C13/2026", { ...origin, cycle: "C03/2026" }).messages.join()).toMatch(/devia ser 50 %/);
    expect(checkChargeback(cb({ originCycle: "C01/2025", percent: 0.5 }), "C13/2026", { ...origin, cycle: "C01/2025" }).messages.join()).toMatch(/mais de 12 meses/);
  });
  it("venda original fora do CRM: não verificável", () => {
    expect(checkChargeback(cb({}), "C13/2026", null).status).toBe("unverified");
  });
});
