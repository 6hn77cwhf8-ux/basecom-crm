/**
 * Feriados (decisão de 07/12/2026): os dias úteis descontam os feriados nacionais, o dia de S. João (24/06),
 * o dia 24/12 e o dia 31/12. Configurável pelo Administrador (Configurações › Feriados).
 */
export type HolidayConfig = {
  /** Feriados de data fixa, «MM-DD». */
  fixed: { date: string; label: string }[];
  /** Feriados móveis (dependem da Páscoa). */
  goodFriday: boolean;
  corpusChristi: boolean;
  /** Dias soltos, «AAAA-MM-DD» (ex.: tolerância de ponto). */
  extra: { date: string; label: string }[];
};

export const DEFAULT_HOLIDAYS: HolidayConfig = {
  fixed: [
    { date: "01-01", label: "Ano Novo" },
    { date: "04-25", label: "Dia da Liberdade" },
    { date: "05-01", label: "Dia do Trabalhador" },
    { date: "06-10", label: "Dia de Portugal" },
    { date: "06-24", label: "S. João" },
    { date: "08-15", label: "Assunção de Nossa Senhora" },
    { date: "10-05", label: "Implantação da República" },
    { date: "11-01", label: "Todos os Santos" },
    { date: "12-01", label: "Restauração da Independência" },
    { date: "12-08", label: "Imaculada Conceição" },
    { date: "12-24", label: "Véspera de Natal" },
    { date: "12-25", label: "Natal" },
    { date: "12-31", label: "Véspera de Ano Novo" },
  ],
  goodFriday: true,
  corpusChristi: true,
  extra: [],
};

/** Domingo de Páscoa (calendário gregoriano), «AAAA-MM-DD». */
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const shift = (iso: string, days: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

/** Feriados de um ano, com o nome: «AAAA-MM-DD» → nome. */
export function holidaysOfYear(year: number, cfg: HolidayConfig = DEFAULT_HOLIDAYS): Map<string, string> {
  const out = new Map<string, string>();
  for (const h of cfg.fixed) out.set(`${year}-${h.date}`, h.label);
  const easter = easterSunday(year);
  if (cfg.goodFriday) out.set(shift(easter, -2), "Sexta-feira Santa");
  if (cfg.corpusChristi) out.set(shift(easter, 60), "Corpo de Deus");
  for (const h of cfg.extra) if (h.date.startsWith(`${year}-`)) out.set(h.date, h.label);
  return out;
}

/** Diz se o dia é útil: segunda a sexta e não feriado. */
export function isWorkingDay(isoDay: string, cfg: HolidayConfig | null = DEFAULT_HOLIDAYS): boolean {
  const dow = new Date(`${isoDay}T12:00:00Z`).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !cfg || !holidaysOfYear(Number(isoDay.slice(0, 4)), cfg).has(isoDay);
}
