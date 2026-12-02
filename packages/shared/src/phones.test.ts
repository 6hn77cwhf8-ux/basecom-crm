import { describe, expect, it } from "vitest";
import { isMobileNumber, orderPhones } from "./catalogs.js";

describe("telemóveis primeiro (02 dez)", () => {
  const fixoPrincipal = { value: "220000021", phoneType: "landline", isPrimary: true };
  const movel = { value: "912345678", phoneType: "mobile", isPrimary: false };
  const movelSemTipo = { value: "934257533", phoneType: null, isPrimary: false };
  it("telemóveis antes dos fixos, mesmo com um fixo principal", () => {
    expect(orderPhones([fixoPrincipal, movel, movelSemTipo]).map((p) => p.value)).toEqual(["912345678", "934257533", "220000021"]);
  });
  it("sem telemóveis válidos (incorretos ou «Não atende permanentemente» já saíram da lista), liga para o fixo", () => {
    expect(orderPhones([fixoPrincipal])[0]!.value).toBe("220000021");
  });
  it("regra desligada: mantém a ordem (principal primeiro)", () => {
    expect(orderPhones([fixoPrincipal, movel], false)[0]!.value).toBe("220000021");
  });
  it("reconhece telemóvel pelo número quando o tipo falta", () => {
    expect(isMobileNumber({ value: "+351 934 257 533" })).toBe(true);
    expect(isMobileNumber({ value: "229000000" })).toBe(false);
  });
});
