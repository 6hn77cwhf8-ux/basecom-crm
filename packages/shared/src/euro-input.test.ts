import { describe, expect, it } from "vitest";
import { euroTyping, parseEuroText } from "./euro-input.js";

describe("valores em euros escritos à mão (10/12/2026)", () => {
  it("o ponto passa a vírgula enquanto se escreve", () => {
    expect(euroTyping("40.50")).toBe("40,50");
    expect(euroTyping("40,5")).toBe("40,5");
    expect(euroTyping("70")).toBe("70");
    expect(euroTyping("12.345")).toBe("12,34"); // no máximo 2 casas decimais
    expect(euroTyping("1.234,56")).toBe("1234,56"); // com vírgula, os pontos eram milhares
    expect(euroTyping("40 €")).toBe("40");
  });
  it("lê o valor com ponto ou vírgula", () => {
    expect(parseEuroText("40.50")).toBe(40.5);
    expect(parseEuroText("40,50")).toBe(40.5);
    expect(parseEuroText("1.234,56")).toBe(1234.56);
    expect(parseEuroText("70 €")).toBe(70);
    expect(parseEuroText("")).toBeNaN();
  });
});
