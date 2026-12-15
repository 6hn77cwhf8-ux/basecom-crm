import { describe, expect, it } from "vitest";
import { chargebackDifference, chargebackDiscount, linePoints, cycleCommission, cycleCommissions, nifChampion, tierCommission, type CommissionLine } from "./commissions.js";
import { nosRevenue } from "./points.js";

const profile = (nn: number, xs: number, fid: number, up: number): CommissionLine[] =>
  ([["NN", nn], ["XSell", xs], ["FID", fid], ["Upsell", up]] as const).filter(([, v]) => v > 0).map(([kind, value]) => ({ kind, value, wallet: "NC" as const }));

describe("comissões — os cinco perfis do plano (documento de faturação, secção 3)", () => {
  const cases: [string, number, number, number, number, number, number, number][] = [
    ["Abaixo dos mínimos", 180, 100, 600, 50, 2005, 2775, 0],
    ["Mínimo", 250, 150, 800, 0, 2750, 3750, 150],
    ["Bom", 350, 250, 1000, 50, 3875, 5325, 700],
    ["Muito bom", 450, 300, 1100, 50, 4725, 6450, 1150],
    ["Top", 600, 400, 1300, 50, 6125, 8325, 1887.5],
  ];
  for (const [name, nn, xs, fid, up, pts, rev, com] of cases) {
    it(name, () => {
      const r = cycleCommission(profile(nn, xs, fid, up));
      expect(r.points).toBe(pts);
      expect(r.total).toBe(com);
      expect(nosRevenue({ NN: nn, XSell: xs, FID: fid, Upsell: up })).toBe(rev);
    });
  }
});

describe("escalões e RAA", () => {
  it("valor fixo por escalão; acima de 5.500 soma 0,30 €/ponto", () => {
    expect(tierCommission(2749)).toEqual({ level: 0, amount: 0 });
    expect(tierCommission(3249)).toEqual({ level: 1, amount: 150 });
    expect(tierCommission(5500)).toEqual({ level: 5, amount: 1700 });
    expect(tierCommission(6125)).toEqual({ level: 5, amount: 1887.5 });
  });
  it("RAA 200 + 50 = 250 cumpre", () => {
    expect(cycleCommission(profile(200, 50, 1950, 0)).penalized).toBe(false);
  });
  it("RAA abaixo de 250 € paga 50 %", () => {
    const r = cycleCommission(profile(80, 160, 2400, 0));
    expect(r).toMatchObject({ points: 3360, base: 400, raa: 240, penalized: true, total: 200 });
  });
  it("FC conta metade em tudo (valor, pontos e RAA)", () => {
    const r = cycleCommission([{ kind: "NN", value: 500, wallet: "FC" }]);
    expect(r).toMatchObject({ points: 1500, raa: 250, penalized: false });
  });
});

describe("Campeão de NIFs", () => {
  const nifLines = (n: number, value: number): CommissionLine[] => Array.from({ length: n }, (_, i) => ({ kind: "NN", value: value / n, wallet: "NC", nif: `5000000${String(i).padStart(2, "0")}` }));
  it("empate em NIFs: ganha quem tem mais RAA", () => {
    expect(nifChampion([{ id: "a", nifs: 15, raa: 200, afterPenalty: 150 }, { id: "b", nifs: 15, raa: 600, afterPenalty: 150 }])).toBe("b");
  });
  it("mesmos NIFs e mesma RAA: ganha quem tem mais NN", () => {
    expect(nifChampion([{ id: "a", nifs: 15, raa: 600, nn: 300, afterPenalty: 150 }, { id: "b", nifs: 15, raa: 600, nn: 450, afterPenalty: 150 }])).toBe("b");
  });
  it("menos de 15 NIFs ou sem comissão não ganha", () => {
    expect(nifChampion([{ id: "a", nifs: 14, raa: 900, afterPenalty: 700 }])).toBeNull();
    expect(nifChampion([{ id: "a", nifs: 20, raa: 900, afterPenalty: 0 }])).toBeNull();
  });
  it("+10 % depois da penalização", () => {
    const { champion, result } = cycleCommissions({
      ana: [...nifLines(15, 600), ...profile(0, 0, 2000, 0)],
      rui: [...nifLines(10, 600), ...profile(0, 0, 2000, 0)],
    });
    expect(champion).toBe("ana");
    expect(result.ana).toMatchObject({ points: 5600, afterPenalty: 1730, bonus: 173, total: 1903 });
    expect(result.rui!.bonus).toBe(0);
  });
});

describe("chargeback — exemplos do plano (secção 4)", () => {
  it("«Bom» perde um upsell de 50 € → mesmo escalão, 0 €", () => {
    const d = chargebackDifference(profile(350, 250, 1000, 50), profile(350, 250, 1000, 0));
    expect(d.after.points).toBe(3850);
    expect(d.difference).toBe(0);
  });
  it("«Top» perde uma FID de 50 € → 15 €", () => {
    const d = chargebackDifference(profile(600, 400, 1300, 50), profile(600, 400, 1250, 50));
    expect(d.after).toMatchObject({ points: 6075, total: 1872.5 });
    expect(d.difference).toBe(15);
  });
  it("«Bom» perde um NN de 120 € → Nível 1, 550 €", () => {
    const d = chargebackDifference(profile(350, 250, 1000, 50), profile(230, 250, 1000, 50));
    expect(d.after).toMatchObject({ points: 3155, level: 1, raa: 480, penalized: false, total: 150 });
    expect(d.difference).toBe(550);
  });
  it("perde 20 € de NN e cai abaixo da RAA → 200 €", () => {
    const d = chargebackDifference(profile(100, 160, 2400, 0), profile(80, 160, 2400, 0));
    expect(d.before).toMatchObject({ points: 3480, total: 400, raa: 260 });
    expect(d.after.total).toBe(200);
    expect(d.difference).toBe(200);
  });
});

describe("chargeback: parte do NIF na comissão (10/12/2026)", () => {
  it("exemplo aprovado: 625 de 2.500 pontos em 200 € → 50 €", () => {
    expect(chargebackDiscount({ cycleTotal: 200, cyclePoints: 2500, lostPoints: 625 })).toEqual({ share: 0.25, amount: 50 });
  });
  it("sem comissão no ciclo não há desconto; nunca mais do que a comissão", () => {
    expect(chargebackDiscount({ cycleTotal: 0, cyclePoints: 2500, lostPoints: 625 }).amount).toBe(0);
    expect(chargebackDiscount({ cycleTotal: 200, cyclePoints: 500, lostPoints: 625 }).amount).toBe(200);
  });
  it("pontos da linha: NN 100 € = 600; FC a metade", () => {
    expect(linePoints("NN", 100, "NC")).toBe(600);
    expect(linePoints("XSell", 50, "FC")).toBe(75);
  });
});

describe("plano do vendedor de rua (PDF 15/12/2026)", async () => {
  const { DEFAULT_FIELD_COMMISSION_PLAN: F, planProposalPoints, planNextTier } = await import("./commissions.js");
  const line = (kind: CommissionLine["kind"], value: number): CommissionLine => ({ kind, value, nif: "500000000", wallet: "NC" } as CommissionLine);
  it("cliente novo a 100 €/mês vale 600 pontos", () => {
    expect(planProposalPoints({ NN: 100 }, "NC", F)).toBe(600);
    expect(planProposalPoints({ XSell: 100, Upsell: 100, FID: 100 }, "NC", F)).toBe(700);
  });
  it("NN 450 € → 2.700 pts → 200 € inteiros", () => {
    const r = cycleCommission([line("NN", 450)], F);
    expect(r.points).toBe(2700);
    expect(r.afterPenalty).toBe(200);
  });
  it("NN 350 + XSell 200 → 2.900 pts → 50 % de 200 € = 100 €", () => {
    const r = cycleCommission([line("NN", 350), line("XSell", 200)], F);
    expect(r.points).toBe(2900);
    expect(r.afterPenalty).toBe(100);
  });
  it("NN 250 + XSell 600 → menos de 300 € de NN → 0 €", () => {
    const r = cycleCommission([line("NN", 250), line("XSell", 600)], F);
    expect(r.points).toBe(3900);
    expect(r.afterPenalty).toBe(0);
  });
  it("NN 1.200 → máximo 2.200 €", () => {
    expect(cycleCommission([line("NN", 1200)], F).afterPenalty).toBe(2200);
    expect(planNextTier(5900, F)).toEqual({ points: 6000, bonus: 2200 });
    expect(planNextTier(6000, F)).toBeNull();
  });
  it("cada pessoa com o seu plano", () => {
    const r = cycleCommissions({ gc: [line("NN", 450)], tel: [line("NN", 450)] }, undefined, null, { gc: F });
    expect(r.result.gc.afterPenalty).toBe(200);
    expect(r.result.tel.afterPenalty).toBe(0);
  });
});
