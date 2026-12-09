import { describe, expect, it } from "vitest";
import presets from "../src/db/presets-provas.json";
import type { PerfilProva } from "../src/simulado/perfil";
import { mapaDeFrequencia, frequenciaNoMapa, montarSimulado, pesoDoTema, perfilCombinado, sinaisDoTema, type Candidata } from "../src/simulado/planejar";

const P = (presets as { presets: PerfilProva[] }).presets;
const rp = P.find((p) => p.id === "usp-rp")!;
const sp = P.find((p) => p.id === "usp-sp")!;
const tema = (especialidade: string, topico: string) => ({ especialidade, caminho: `${especialidade} › ${topico}` });

describe("incidência por tema", () => {
  it("liga nomes do guia a temas do banco pelo mapa revisado", () => {
    // "Doença arterial periférica" (assuntos top da USP-RP) não bate pelo nome; o mapa liga a Cirurgia Vascular.
    expect(new Set(sinaisDoTema(rp, tema("Cirurgia", "Cirurgia Vascular")).map((s) => s.tipo))).toEqual(new Set(["incidencia", "top"]));
    expect(pesoDoTema(rp, tema("Cirurgia", "Cirurgia Vascular"))).toBeGreaterThan(5);
    expect(pesoDoTema(rp, tema("Hepatologia", "Cirrose Hepática"))).toBeCloseTo(0.3);
    expect(pesoDoTema(rp, tema("Cardiologia", "Síncope"))).toBe(1);
  });

  it("várias provas-alvo: os temas de cada uma continuam valendo", () => {
    const comb = perfilCombinado([rp, sp])!;
    const t = tema("Cirurgia", "Cirurgia Vascular");
    expect(pesoDoTema(comb, t)).toBe(Math.max(pesoDoTema(rp, t), pesoDoTema(sp, t)));
  });

  it("simulado: dentro da especialidade, tema muito cobrado sai mais que tema pouco cobrado", () => {
    const banco: Candidata[] = [];
    let id = 1;
    for (let i = 0; i < 200; i++) banco.push({ id: id++, banca: "USP RP", ...tema("Hepatologia", "Cirrose Hepática") });
    for (let i = 0; i < 200; i++) banco.push({ id: id++, banca: "USP RP", ...tema("Hepatologia", "Hepatites Virais") });
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const soHepato: PerfilProva = { ...rp, areas: [{ area: "Hepato", peso: 100, especialidades: ["Hepatologia"], temas: [], assuntosTop: [] }] };
    const r = montarSimulado(soHepato, banco, { total: 100, aleatorio: rnd });
    const cirrose = r.questoes.filter((q) => q.caminho.endsWith("Cirrose Hepática")).length;
    expect(cirrose).toBeLessThan(40); // peso 0,3 contra 1: espera ~23
  });

  it("simulado: parte da cota vai para temas fora dos mais cobrados, espalhada entre eles", () => {
    const banco: Candidata[] = [];
    let id = 1;
    for (let i = 0; i < 300; i++) banco.push({ id: id++, banca: "USP RP", ...tema("Cirurgia", "Cirurgia Vascular") });
    const pequenos = ["Apendicite Aguda", "Cirurgia Plástica", "Cirurgia Torácica", "Cicatrização de Feridas", "Abdome Agudo Obstrutivo"];
    for (const t of pequenos) for (let i = 0; i < 15; i++) banco.push({ id: id++, banca: "USP RP", ...tema("Cirurgia", t) });
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const soCir: PerfilProva = { ...rp, areas: [{ area: "Cirurgia", peso: 100, especialidades: ["Cirurgia"], temas: [], assuntosTop: [] }] };
    const r = montarSimulado(soCir, banco, { total: 20, aleatorio: rnd });
    const fora = r.questoes.filter((q) => !q.caminho.endsWith("Cirurgia Vascular"));
    expect(r.questoes.length).toBe(20);
    expect(fora.length).toBeGreaterThanOrEqual(5);
    expect(new Set(fora.map((q) => q.caminho)).size).toBeGreaterThanOrEqual(3);
  });

  it("marcador: alta, acima da média e pouco cobrado", () => {
    const temas = [tema("Cirurgia", "Cirurgia Vascular"), tema("Hematologia", "Hemostasia II Doenças Hemostáticas"), tema("Hepatologia", "Cirrose Hepática"), tema("Cardiologia", "Síncope")];
    const m = mapaDeFrequencia([rp], temas);
    expect(frequenciaNoMapa(m, "Cirurgia › Cirurgia Vascular")?.nivel).toBe("alta");
    expect(frequenciaNoMapa(m, "Cirurgia › Cirurgia Vascular")?.motivo).toMatch(/5,5% da prova/);
    expect(frequenciaNoMapa(m, "Hematologia › Hemostasia II Doenças Hemostáticas")?.nivel).toBe("acima");
    expect(frequenciaNoMapa(m, "Hepatologia › Cirrose Hepática")?.nivel).toBe("baixa");
    expect(frequenciaNoMapa(m, "Cardiologia › Síncope")).toBeNull();
    expect(mapaDeFrequencia([], temas).size).toBe(0);
  });
});

describe("calibragem com provas reais", () => {
  it("usa só anos completos e puxa as áreas para o que a banca cobra", async () => {
    const { pesosCalibrados, provasCompletas, grandeArea } = await import("../src/simulado/planejar");
    const banco: Candidata[] = [];
    let id = 1;
    const areas = ["Clínica Médica", "Cirurgia", "Pediatria", "Ginecologia", "Obstetrícia", "Medicina Preventiva"];
    for (const ano of [2022, 2023]) for (let i = 0; i < 100; i++) {
      const area = i < 50 ? "Clínica Médica" : areas[1 + (i % 5)];
      banco.push({ id: id++, banca: "USP RP", ano, area, especialidade: area === "Clínica Médica" ? "Cardiologia" : area, caminho: "x" });
    }
    for (let i = 0; i < 20; i++) banco.push({ id: id++, banca: "USP RP", ano: 2024, area: "Cirurgia", especialidade: "Cirurgia", caminho: "x" });
    expect(new Set(provasCompletas(rp, banco).map((q) => q.ano))).toEqual(new Set([2022, 2023]));
    const w = pesosCalibrados(rp, banco);
    const clinica = Object.entries(w).filter(([e]) => grandeArea(e) === "Clínica Médica").reduce((s, [, v]) => s + v, 0);
    expect(clinica).toBeGreaterThan(0.38); // guia ~0,26; provas 0,50
    expect(Object.values(w).reduce((s, v) => s + v, 0)).toBeCloseTo(1);
  });
});
