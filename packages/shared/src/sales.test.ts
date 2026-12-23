import { describe, expect, it } from "vitest";
import { DEFAULT_PENDENCY_TYPES, DEFAULT_PRODUCTS, addWorkingDays, isIncompleteFid, lineTransitionError, lineValue, pendencyDueDate, saleLineError, type SaleLineInput } from "./sales.js";

const base: SaleLineInput = { kind: "NN", productId: "4p", option: "1 Gbps", quantity: 1, monthly: 100, contractMonths: 24 };

describe("valor concluído da linha (Regras de faturação, decisão de 10 nov)", () => {
  it("NN conta a mensalidade inteira", () => expect(lineValue(base)).toBe(100));
  it("XSell e Upsell contam só o aumento", () => {
    expect(lineValue({ ...base, kind: "XSell", monthly: 120, previousMonthly: 80 })).toBe(40);
    expect(lineValue({ ...base, kind: "Upsell", monthly: 65.5, previousMonthly: 60 })).toBe(5.5);
  });
  it("exemplo aprovado: FID 100 € com 25 meses por cumprir, renovado para 36 → 11 meses ganhos = 73,33 €", () => {
    const l = { ...base, kind: "FID" as const, contractMonths: 36 as const, monthsLeft: 25 };
    expect(lineValue(l)).toBe(73.33);
    expect(isIncompleteFid(l)).toBe(true);
  });
  it("FID completa: ≤ 9 meses por cumprir para 24, ou ≤ 21 para 36", () => {
    expect(lineValue({ ...base, kind: "FID", contractMonths: 24, monthsLeft: 9 })).toBe(100);
    expect(lineValue({ ...base, kind: "FID", contractMonths: 36, monthsLeft: 21 })).toBe(100);
    expect(lineValue({ ...base, kind: "FID", contractMonths: 24, monthsLeft: 10 })).toBe(93.33);
    expect(lineValue({ ...base, kind: "FID", contractMonths: 36, monthsLeft: 22 })).toBe(93.33);
  });
  it("FID sem meses ganhos conta 0", () => expect(lineValue({ ...base, kind: "FID", contractMonths: 24, monthsLeft: 30 })).toBe(0));
});

describe("linha de venda: validação", () => {
  it("produto com quantidade e sem quantidade", () => {
    expect(saleLineError({ ...base, productId: "movel", option: null, quantity: 3, monthly: 45 }, DEFAULT_PRODUCTS)).toBeNull();
    expect(saleLineError({ ...base, quantity: 2 }, DEFAULT_PRODUCTS)).toMatch(/não leva quantidade/);
    expect(saleLineError({ ...base, option: null }, DEFAULT_PRODUCTS)).toMatch(/velocidade/);
  });
  it("XSell pede a mensalidade anterior e FID os meses por cumprir", () => {
    expect(saleLineError({ ...base, kind: "XSell" }, DEFAULT_PRODUCTS)).toMatch(/pagava antes/);
    expect(saleLineError({ ...base, kind: "XSell", previousMonthly: 120 }, DEFAULT_PRODUCTS)).toMatch(/maior/);
    expect(saleLineError({ ...base, kind: "FID" }, DEFAULT_PRODUCTS)).toMatch(/meses que faltavam/);
  });
});

describe("estados da linha (Fluxos, fluxo 3)", () => {
  const ok = { isAdmin: true, openPendencies: 0, reasonId: null, activatedOn: "2026-12-07" };
  it("o comercial só submete ou cancela uma Vendida", () => {
    expect(lineTransitionError("sold", "activating", { ...ok, isAdmin: false })).toBeNull();
    expect(lineTransitionError("activating", "active", { ...ok, isAdmin: false })).toMatch(/Administrador/);
  });
  it("pendência aberta impede Ativa; Ativa pede a data", () => {
    expect(lineTransitionError("activating", "active", { ...ok, openPendencies: 1 })).toMatch(/pendência/);
    expect(lineTransitionError("activating", "active", { ...ok, activatedOn: null })).toMatch(/data de ativação/);
    expect(lineTransitionError("activating", "active", ok)).toBeNull();
  });
  it("Cancelada, Não ativada e Desativada exigem motivo; não se salta estados", () => {
    expect(lineTransitionError("activating", "not_activated", ok)).toMatch(/motivo/);
    expect(lineTransitionError("active", "deactivated", { ...ok, reasonId: "Falta de pagamento" })).toBeNull();
    expect(lineTransitionError("sold", "active", ok)).toMatch(/Não é possível/);
    // 23/12/2026: desfazer uma ativação errada — só o Administrador e com justificação.
    expect(lineTransitionError("active", "activating", { ...ok, isAdmin: false, note: "Processo 1/2" })).toMatch(/Administrador/);
    expect(lineTransitionError("active", "activating", ok)).toMatch(/justificação/);
    expect(lineTransitionError("active", "activating", { ...ok, note: "Processo 1 de 2 na NOS" })).toBeNull();
  });
});

describe("prazos das pendências (dias úteis)", () => {
  it("salta o fim de semana", () => {
    expect(addWorkingDays("2026-12-04", 1)).toBe("2026-12-07"); // sexta → segunda
    expect(addWorkingDays("2026-12-07", 3)).toBe("2026-12-11"); // 8/12 é feriado
  });
  it("Rede de Exteriores: estado C na DST = 21 dias úteis; A na NOS = próximo slot (sem prazo)", () => {
    const ext = DEFAULT_PENDENCY_TYPES.find((t) => t.exteriors)!;
    expect(pendencyDueDate(ext, "2026-12-07", undefined, { state: "C", network: "DST" })).toBe("2027-01-12");
    expect(pendencyDueDate(ext, "2026-12-07", undefined, { state: "A", network: "NOS / XGS NOS" })).toBeNull();
    expect(pendencyDueDate(DEFAULT_PENDENCY_TYPES[0]!, "2026-12-07")).toBe("2026-12-11");
  });
});
