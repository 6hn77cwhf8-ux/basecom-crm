import { describe, expect, it } from "vitest";
import { nosDate, nosProcessRecords, nosSiteProcess, parseNosProcesses, planNosProcess, splitEqually, type NosProcess, type PlanLine } from "./nos-processes.js";

// Dados inventados, com as mesmas colunas do export da NOS.
const H = ["NIF Cliente", "Nome Cliente", "Comercial", "Estado Processo", "Tipo Movimento", "Nº Processo", "Tarifário", "Subestado", "Concluído em", "Observações"];

describe("leitura do ficheiro de processos", () => {
  it("agrupa os tarifários do mesmo processo numa só entrada", () => {
    const { processes, missing } = parseNosProcesses(H, [
      ["509999999", "Empresa Exemplo", "Ana Teste", "Concluído", "Novo NIF", "P100", "4PRO", "Em Agendamento", "18/06/2026 12:47", "nota"],
      ["509999999", "Empresa Exemplo", "Ana Teste", "Concluído", "Novo NIF", "P100", "PASSE DESPORTO", "Em Agendamento", "18/06/2026 12:47", "nota"],
      ["123456789", "Outra", "Ana Teste", "Pendente", "Up Selling", "P200", "CENTRAL PRO", "Ler o Campo Observações", null, "falta doc"],
    ]);
    expect(missing).toEqual([]);
    expect(processes).toHaveLength(2);
    expect(processes[0]).toMatchObject({ process: "P100", state: "concluded", kind: "NN", concludedOn: "2026-06-18", tariffs: ["4PRO", "PASSE DESPORTO"] });
    expect(processes[1]).toMatchObject({ state: "pending", kind: "Upsell", concludedOn: null });
  });
  it("16 dez: processo com 2 moradas (portal «0/2»): uma morada por linha, cada uma com o seu estado e conclusão", () => {
    const H3 = [...H, "Estado Negócio"];
    const { processes } = parseNosProcesses(H3, [
      ["509999999", "Empresa Exemplo", "Ana Teste", "Em Curso", "Up Selling", "P300", "4PRO", "", "03/12/2026 10:00", "morada A", "concluido"],
      ["509999999", "Empresa Exemplo", "Ana Teste", "Em Curso", "Up Selling", "P300", "4PRO", "Em Agendamento", null, "morada B", "em_curso"],
    ]);
    expect(processes).toHaveLength(1);
    expect(processes[0]!.sites).toEqual([
      { state: "concluded", stateText: "concluido", concludedOn: "2026-12-03", substate: "", notes: "morada A", tariff: "4PRO" },
      { state: "in_progress", stateText: "em_curso", concludedOn: null, substate: "Em Agendamento", notes: "morada B", tariff: "4PRO" },
    ]);
    const s2 = nosSiteProcess(processes[0]!, processes[0]!.sites[1]!);
    expect(s2).toMatchObject({ process: "P300", kind: "Upsell", state: "in_progress", concludedOn: null, substate: "Em Agendamento" });
    // Sem a coluna «Estado Negócio» não há moradas.
    expect(parseNosProcesses(H, [["509999999", "E", "A", "Concluído", "Novo NIF", "P1", "4PRO", "", null, ""]]).processes[0]!.sites).toEqual([]);
    expect(parseNosProcesses(H3, [["5", "E", "A", "Concluído", "Novo NIF", "P1", "4PRO", "", null, "", "anulado"]]).processes[0]!.sites[0]!.state).toBe("cancelled");
  });
  it("16 dez: o valor divide-se em partes iguais pelas moradas (o cêntimo que sobra vai para a última)", () => {
    expect(splitEqually(100, 2)).toEqual([50, 50]);
    expect(splitEqually(50.55, 2)).toEqual([25.27, 25.28]);
    expect(splitEqually(10, 3)).toEqual([3.33, 3.33, 3.34]);
  });
  it("22/12/2026: o contador «Negócios» (1/2) manda, mesmo que as linhas digam todas Concluído", () => {
    const H6 = ["Nº Processo", "NIF Cliente", "Estado Processo", "Tipo Movimento", "Tarifário", "Concluído em", "Negócios"];
    const p = parseNosProcesses(H6, [
      ["P1", "500000000", "Concluído", "Cross Selling", "3PRO", "22/12/2026 17:21", "1/2"],
      ["P1", "500000000", "Concluído", "Cross Selling", "4PRO", "22/12/2026 17:21", "1/2"],
    ]).processes[0]!;
    expect(p.state).toBe("in_progress");
    expect(p.sites.map((x) => [x.state, x.concludedOn])).toEqual([["concluded", "2026-12-22"], ["in_progress", null]]);
    // Uma só linha no ficheiro, mas o portal diz 1/2: também divide.
    const one = parseNosProcesses(H6, [["P2", "5", "Concluído", "Novo NIF", "4PRO", "22/12/2026 10:00", "1/2"]]).processes[0]!;
    expect(one.sites.map((x) => x.state)).toEqual(["concluded", "in_progress"]);
    // 2/2: concluído por inteiro; 0/1 com «Concluído»: não ativa.
    expect(parseNosProcesses(H6, [["P3", "5", "Concluído", "Novo NIF", "4PRO", "22/12/2026 10:00", "2/2"], ["P3", "5", "Concluído", "Novo NIF", "3PRO", "22/12/2026 10:00", "2/2"]]).processes[0]!.state).toBe("concluded");
    expect(parseNosProcesses(H6, [["P4", "5", "Concluído", "Novo NIF", "4PRO", "22/12/2026 10:00", "0/1"]]).processes[0]!.state).toBe("in_progress");
    // Com «Estado Negócio», cada negócio por concluir mantém o seu estado (Em Curso + Pendente, «0 de 2»).
    const H7 = [...H6, "Estado Negócio"];
    const mix = parseNosProcesses(H7, [["P5", "5", "Pendente", "Novo NIF", "4PRO", null, "0 de 2", "Em Curso"], ["P5", "5", "Pendente", "Novo NIF", "3PRO", null, "0 de 2", "Pendente"]]).processes[0]!;
    expect(mix.sites.map((x) => x.state)).toEqual(["in_progress", "pending"]);
  });

  it("22/12/2026: sem «Estado Negócio», um processo com linhas em estados diferentes divide-se por negócio", () => {
    const H5 = ["Processo", "NIF", "Estado", "Tipo Movimento", "Tarifário", "Concluído em", "Observações (negócio)"];
    const r = parseNosProcesses(H5, [
      ["P1", "500000000", "Em Curso", "Cross Selling", "3PRO", null, "Rua A, 26/12 13h 18h"],
      ["P1", "500000000", "Concluído", "Cross Selling", "4PRO", "22/12/2026 17:21", "Rua B"],
    ]).processes[0]!;
    expect(r.state).toBe("in_progress");
    expect(r.sites.map((x) => [x.state, x.concludedOn])).toEqual([["in_progress", null], ["concluded", "2026-12-22"]]);
    // Linhas no mesmo estado (um tarifário por linha): continua um só processo, como antes.
    const same = parseNosProcesses(H5, [["P2", "5", "Em Curso", "Novo NIF", "3PRO", null, ""], ["P2", "5", "Em Curso", "Novo NIF", "4PRO", null, ""]]).processes[0]!;
    expect(same.sites).toEqual([]);
  });

  it("16 dez: sem «Concluído em», a data de ativação é a «Data Instalação»", () => {
    const H4 = ["Processo", "NIF", "Estado", "Tipo Movimento", "Data Instalação"];
    const r = parseNosProcesses(H4, [["P1", "500000000", "Concluído", "Novo NIF", "09/12/2026"]]);
    expect(r.processes[0]).toMatchObject({ state: "concluded", concludedOn: "2026-12-09" });
    const r2 = parseNosProcesses([...H4, "Concluído em"], [["P1", "500000000", "Concluído", "Novo NIF", "09/12/2026", "11/12/2026 10:00"]]);
    expect(r2.processes[0]!.concludedOn).toBe("2026-12-11");
  });
  it("outro ficheiro: diz as colunas que faltam", () => {
    expect(parseNosProcesses(["NIF", "Nome"], []).missing).toContain("Nº Processo");
    // 14/12/2026: export «Processos» (pendentes), com outros nomes de colunas.
    const H2 = ["Processo", "Comercial", "NIF", "Cliente", "Estado", "Ciclo", "Tipo Movimento", "Tarifário", "Subestado Negócio", "Notas (processo)", "Observações (negócio)"];
    const r2 = parseNosProcesses(H2, [
      ["P1000001", "Comercial Teste", "500000000", "Empresa Inventada", "Pendente", "1W-C13.2026", "Novo NIF", "4PRO", "Em Scoring/Em Contencioso", "Ligar ao cliente", "Falta documento"],
      ["P1000001", "Comercial Teste", "500000000", "Empresa Inventada", "Pendente", "1W-C13.2026", "Novo NIF", "CENTRAL PRO", "", "", ""],
      [null, null, null, null, null, null, null, null, null, null, null],
    ]);
    expect(r2.missing).toEqual([]);
    expect(r2.processes).toHaveLength(1);
    expect(r2.processes[0]).toMatchObject({ process: "P1000001", nif: "500000000", name: "Empresa Inventada", state: "pending", kind: "NN",
      substate: "Em Scoring/Em Contencioso", notes: "Falta documento · Ligar ao cliente", tariffs: ["4PRO", "CENTRAL PRO"] });
  });
  it("datas", () => {
    expect(nosDate("05/12/2026 09:00")).toBe("2026-12-05");
    expect(nosDate(new Date("2026-06-12T00:00:00Z"))).toBe("2026-06-12");
    expect(nosDate("")).toBeNull();
  });
});

const proc = (state: NosProcess["state"], extra: Partial<NosProcess> = {}): NosProcess => ({
  process: "P1", nif: "509999999", name: "X", seller: "", state, stateText: { concluded: "Concluído", in_progress: "Em Curso", pending: "Pendente", cancelled: "Cancelado" }[state ?? "pending"],
  kind: "NN", kindText: "Novo NIF", substate: "Ler o Campo Observações", notes: "falta doc", concludedOn: "2026-12-04", tariffs: [], ...extra,
});
const line = (state: PlanLine["state"], extra: Partial<PlanLine> = {}): PlanLine => ({ id: "L1", state, openNos: [], openOther: 0, ...extra });

describe("o que muda em cada linha", () => {
  it("Concluído → Em ativação e Ativa na data «Concluído em»", () => {
    expect(planNosProcess(proc("concluded"), [line("sold")])).toEqual([
      { do: "state", lineId: "L1", to: "activating" },
      { do: "state", lineId: "L1", to: "active", activatedOn: "2026-12-04" },
    ]);
  });
  it("Concluído fecha a pendência da NOS antes de ativar", () => {
    const s = planNosProcess(proc("concluded"), [line("activating", { openNos: [{ id: "N1", typeId: "nos_pending", detail: "x" }] })]);
    expect(s.map((x) => x.do)).toEqual(["resolvePendency", "state"]);
  });
  it("Concluído com pendência do CRM aberta: não ativa, avisa", () => {
    expect(planNosProcess(proc("concluded"), [line("activating", { openOther: 1 })])).toEqual([{ do: "warn", lineId: "L1", message: expect.stringContaining("pendência aberta no CRM") }]);
  });
  it("Em Curso → Em ativação", () => {
    expect(planNosProcess(proc("in_progress"), [line("sold")])).toEqual([{ do: "state", lineId: "L1", to: "activating" }]);
  });
  it("Pendente → abre a pendência da NOS uma só vez e atualiza o texto se mudar", () => {
    expect(planNosProcess(proc("pending"), [line("activating")])).toEqual([{ do: "openPendency", lineId: "L1", typeId: "nos_pending", detail: "Processo P1 · Ler o Campo Observações · falta doc" }]);
    expect(planNosProcess(proc("pending"), [line("activating", { openNos: [{ id: "N1", typeId: "nos_pending", detail: "Processo P1 · Ler o Campo Observações · falta doc" }] })])).toEqual([]);
    expect(planNosProcess(proc("pending", { notes: "doc entregue" }), [line("activating", { openNos: [{ id: "N1", typeId: "nos_pending", detail: "velho" }] })])).toEqual([{ do: "updatePendency", pendencyId: "N1", detail: "Processo P1 · Ler o Campo Observações · doc entregue" }]);
  });
  it("Cancelado NÃO cancela a linha: abre pendência para confirmar com o cliente", () => {
    const s = planNosProcess(proc("cancelled"), [line("activating")]);
    expect(s).toEqual([{ do: "openPendency", lineId: "L1", typeId: "nos_cancelled", detail: expect.any(String) }]);
    expect(s.some((x) => x.do === "state")).toBe(false);
  });
  it("linhas já ativas, canceladas ou não ativadas não mudam", () => {
    for (const st of ["active", "cancelled", "not_activated", "deactivated"] as const) expect(planNosProcess(proc("concluded"), [line(st)])).toEqual([]);
  });
});

describe("agendamento da instalação no comentário da NOS (15/12/2026)", async () => {
  const { nosInstallSlot } = await import("./nos-processes.js");
  const txt = "Em Agendamento · 3 pro Avenida Exemplo, SN, - 07/12 13h-18h Não realizada Cliente Ausente4 pro - Rua Fictícia, 335, 18/12 9h-13h Cliente avisado";
  it("devolve a data que ainda não passou, com a janela", () => {
    expect(nosInstallSlot(txt, "2026-12-15")).toEqual({ date: "2026-12-18", from: "09:00", to: "13:00" });
  });
  it("só datas passadas → nada", () => {
    expect(nosInstallSlot(txt, "2026-12-19")).toBeNull();
  });
  it("janeiro visto em dezembro é do ano seguinte; sem janela não conta", () => {
    expect(nosInstallSlot("instalação 05/01 14h-18h", "2026-12-15")).toEqual({ date: "2027-01-05", from: "14:00", to: "18:00" });
    expect(nosInstallSlot("documento de 20/12", "2026-12-15")).toBeNull();
  });

  it("23/12/2026: ficha do processo — dados do processo e um negócio por linha, como vêm no ficheiro", () => {
    const H = ["Nº Processo", "NIF Cliente", "Estado Processo", "Negócios", "Tarifário", "Estado Negócio", "Concluído em", "Data Instalação", "Observações"];
    const [r] = nosProcessRecords(H, [
      ["P1", "500000000", "Em Curso", "1 de 2", "3PRO", "Em Curso", null, new Date("2026-12-26T00:00:00Z"), "Rua A"],
      ["P1", "500000000", "Em Curso", "1 de 2", "4PRO", "Concluido", new Date("2026-12-22T17:21:00Z"), null, "Rua B"],
    ]);
    expect(r!.fields).toEqual([["Nº Processo", "P1"], ["NIF Cliente", "500000000"], ["Estado Processo", "Em Curso"], ["Negócios", "1 de 2"]]);
    expect(r!.deals).toEqual([
      { tariff: "3PRO", state: "Em Curso", concludedAt: "", installedOn: "26/12/2026", substate: "", notes: "Rua A" },
      { tariff: "4PRO", state: "Concluido", concludedAt: "22/12/2026 17:21", installedOn: "", substate: "", notes: "Rua B" },
    ]);
  });
});
