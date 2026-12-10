/**
 * Valores em euros escritos à mão (10/12/2026): o ponto conta como vírgula decimal.
 * euroTyping — enquanto se escreve: «40.5» fica «40,5»; só números e uma vírgula, no máximo 2 casas.
 * parseEuroText — lê o texto: com vírgula, os pontos são milhares («1.234,56»); sem vírgula, o ponto é decimal («40.50»).
 */
export function euroTyping(raw: string) {
  // Já com vírgula, os pontos eram de milhares («1.234,56» → «1234,56»); sem vírgula, o ponto passa a vírgula.
  const s = (raw.includes(",") ? raw.replace(/\./g, "") : raw.replace(/\./g, ",")).replace(/[^0-9,]/g, "");
  const i = s.indexOf(",");
  return i < 0 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/,/g, "").slice(0, 2);
}
export function parseEuroText(raw: string) {
  const s = raw.replace(/\s|€/g, "");
  if (!s) return NaN;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : NaN;
}
