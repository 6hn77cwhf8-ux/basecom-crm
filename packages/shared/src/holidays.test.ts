import { describe, expect, it } from "vitest";
import { addWorkingDays, DEFAULT_PENDENCY_TYPES, pendencyDueDate } from "./sales.js";
import { DEFAULT_HOLIDAYS, easterSunday, holidaysOfYear, isWorkingDay } from "./holidays.js";

describe("feriados (decisão de 07/12/2026: nacionais + S. João + 24/12 + 31/12)", () => {
  it("Páscoa e feriados móveis", () => {
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    const y = holidaysOfYear(2026);
    expect(y.get("2026-04-03")).toBe("Sexta-feira Santa");
    expect(y.get("2026-06-04")).toBe("Corpo de Deus");
    expect(holidaysOfYear(2027).get("2027-05-27")).toBe("Corpo de Deus");
  });
  it("S. João, 24/12 e 31/12 não são dias úteis", () => {
    expect(isWorkingDay("2026-06-24")).toBe(false);
    expect(isWorkingDay("2026-12-24")).toBe(false);
    expect(isWorkingDay("2026-12-31")).toBe(false);
    expect(isWorkingDay("2026-12-08")).toBe(false);
    expect(isWorkingDay("2026-12-09")).toBe(true);
    expect(isWorkingDay("2026-12-12")).toBe(false); // sábado
  });
  it("os prazos saltam fins de semana e feriados", () => {
    expect(addWorkingDays("2026-12-07", 3)).toBe("2026-12-11"); // 8/12 é feriado
    expect(addWorkingDays("2026-12-23", 1)).toBe("2026-12-28"); // 24, 25 e fim de semana
    expect(addWorkingDays("2026-12-30", 1)).toBe("2027-01-04"); // 31/12, 1/1 e fim de semana
    expect(addWorkingDays("2026-12-07", 3, null)).toBe("2026-12-10"); // sem calendário
  });
  it("Rede de Exteriores C na DST a partir de 07/12/2026 (21 dias úteis)", () => {
    const ext = DEFAULT_PENDENCY_TYPES.find((t) => t.exteriors)!;
    expect(pendencyDueDate(ext, "2026-12-07", undefined, { state: "C", network: "DST" })).toBe("2027-01-12");
  });
  it("o Administrador pode desligar um feriado ou acrescentar um dia", () => {
    const cfg = { ...DEFAULT_HOLIDAYS, fixed: DEFAULT_HOLIDAYS.fixed.filter((h) => h.date !== "06-24"), extra: [{ date: "2027-02-09", label: "Carnaval (tolerância)" }] };
    expect(isWorkingDay("2026-06-24", cfg)).toBe(true);
    expect(isWorkingDay("2027-02-09", cfg)).toBe(false);
  });
});
