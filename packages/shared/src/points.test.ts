import { describe, expect, it } from "vitest";
import { nextTier, nosRevenue, proposalPoints, proposalValue, saleTypesError } from "./points.js";

describe("previsão de pontos (17 nov 2026)", () => {
  it("pontos por € e FC a 50 %", () => {
    expect(proposalPoints({ NN: 129 })).toBe(774);
    expect(proposalPoints({ FID: 129.9, XSell: 35.5 })).toBe(236);
    expect(proposalPoints({ FID: 100, Upsell: 20 })).toBe(110);
    expect(proposalPoints({ NN: 129 }, "FC")).toBe(387);
    expect(proposalValue({ FID: 129.9, XSell: 35.5 })).toBe(165.4);
  });
  it("combinações: NN sozinho; FID + XSell ou FID + Upsell; nunca XSell + Upsell", () => {
    expect(saleTypesError({ NN: 50 })).toBeNull();
    expect(saleTypesError({ FID: 50, XSell: 10 })).toBeNull();
    expect(saleTypesError({ NN: 50, FID: 10 })).toMatch(/NN/);
    expect(saleTypesError({ XSell: 50, Upsell: 10 })).toMatch(/XSell e Upsell/);
    expect(saleTypesError({})).toMatch(/tipo/);
    expect(saleTypesError({ FID: 0 })).toMatch(/valor/);
  });
  it("próximo escalão", () => {
    expect(nextTier(2156)).toEqual({ points: 2750, bonus: 150 });
    expect(nextTier(2750)).toEqual({ points: 3250, bonus: 400 });
    expect(nextTier(6000)).toBeNull();
  });
});

describe("receita NOS (documento de faturação)", () => {
  it("100 € de aditivo: FID 150 €, Upsell 150 €, XSell 450 €, NN 750 €; FC metade", () => {
    expect(nosRevenue({ FID: 100 })).toBe(150);
    expect(nosRevenue({ Upsell: 100 })).toBe(150);
    expect(nosRevenue({ XSell: 100 })).toBe(450);
    expect(nosRevenue({ NN: 100 })).toBe(750);
    expect(nosRevenue({ NN: 100 }, "FC")).toBe(375);
    expect(nosRevenue({ FID: 100, XSell: 40 })).toBe(330);
  });
});

import { DEFAULT_NOS_MULTIPLIERS, DEFAULT_NOS_REVENUE_PLANS, nosMultipliersFor } from "./points.js";
describe("Receita NOS 2027 por escalões (plano oficial, 16/12/2026)", () => {
  const f = (cycle: string, nn: number) => nosMultipliersFor(cycle, nn, DEFAULT_NOS_MULTIPLIERS, DEFAULT_NOS_REVENUE_PLANS);
  it("ciclos de 2026 ficam com os multiplicadores fixos", () => {
    expect(f("C13/2026", 900)).toEqual({ m: DEFAULT_NOS_MULTIPLIERS, tier: null, plan: null });
  });
  it("escolhe o escalão pelo NN do ciclo da empresa (a partir de = inclui o limite)", () => {
    expect(f("C1/2027", 249.99).m).toEqual({ NN: 6, XSell: 3, Upsell: 1, FID: 1 });
    expect(f("C1/2027", 250).m).toEqual({ NN: 7, XSell: 4, Upsell: 1.5, FID: 1.1 });
    expect(f("C3/2027", 500).m).toEqual({ NN: 8, XSell: 5, Upsell: 2, FID: 1.25 });
    expect(f("C13/2027", 750).m).toEqual({ NN: 9, XSell: 6, Upsell: 2.5, FID: 1.5 });
    expect(f("C1/2028", 5000).tier).toBe(3);
  });
  it("aplica-se a todo o ciclo: 600 € de NN e 100 € de XSell → 600×8 + 100×5", () => {
    const { m } = f("C2/2027", 600);
    expect(nosRevenue({ NN: 600, XSell: 100 }, "NC", m)).toBe(5300);
  });
});
