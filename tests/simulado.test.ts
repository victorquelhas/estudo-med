import { describe, expect, it } from "vitest";
import presets from "../src/db/presets-provas.json";
import type { PerfilProva } from "../src/simulado/perfil";
import { aplicarUsoDasBancas, cotas, ehBancaAlvo, escolherQuestoes, perfilCombinado, montarSimulado, pesoDaBanca, pesoDoTema, pesosPorEspecialidade, type Candidata } from "../src/simulado/planejar";
import seed from "../src/db/topicos-seed.json";

const P = (id: string) => (presets.presets as unknown as PerfilProva[]).find((p) => p.id === id)!;
const especialidadesDoApp = new Set((seed as { especialidade: string }[]).map((e) => e.especialidade));

function lcg(seedN = 42) { let s = seedN; return () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32); }

describe("presets de provas", () => {
  it("tem as cinco provas pedidas", () => {
    expect(presets.presets.map((p) => p.id)).toEqual(["enamed", "usp-sp", "usp-rp", "unicamp", "unifesp"]);
  });
  it("pesos por especialidade somam 1 e só usam especialidades da árvore", () => {
    for (const p of presets.presets as unknown as PerfilProva[]) {
      const w = pesosPorEspecialidade(p);
      expect(Object.values(w).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6);
      for (const e of Object.keys(w)) expect(especialidadesDoApp).toContain(e);
    }
  });
  it("ENAMED segue o guia: Pediatria pesa mais que Cardiologia", () => {
    const w = pesosPorEspecialidade(P("enamed"));
    expect(w["Pediatria"]).toBeGreaterThan(w["Cardiologia"] * 3);
  });
  it("USP-SP: cada grande área vale 20%", () => {
    const w = pesosPorEspecialidade(P("usp-sp"));
    expect(w["Pediatria"]).toBeCloseTo(0.2, 2);
    expect(w["Ginecologia"] + w["Obstetrícia"]).toBeCloseTo(0.2, 2);
    expect(w["Cardiologia"]).toBeGreaterThan(w["Hematologia"]);
  });
});

describe("cotas", () => {
  it("distribui exatamente o total", () => {
    const c = cotas({ a: 0.5, b: 0.3, c: 0.2 }, 7);
    expect(Object.values(c).reduce((s, v) => s + v, 0)).toBe(7);
  });
});

describe("bancas irmãs", () => {
  it("própria > irmã mais parecida > irmã menos parecida > outra", () => {
    const p = P("unicamp");
    const propria = pesoDaBanca(p, "UNICAMP").peso;
    const hiae = pesoDaBanca(p, "HIAE").peso;     // 83,13%
    const uepa = pesoDaBanca(p, "UEPA").peso;     // 80,52%
    const outra = pesoDaBanca(p, "UFRJ").peso;
    expect(propria).toBeGreaterThan(hiae);
    expect(hiae).toBeGreaterThan(uepa);
    expect(uepa).toBeGreaterThan(outra);
  });
  it("aceita a sigla com hífen ou espaço", () => {
    expect(pesoDaBanca(P("usp-rp"), "USP-RP").origem).toBe("propria");
  });
});

describe("tema", () => {
  it("destaque de incidência puxa mais questões do tema", () => {
    const p = P("unicamp");
    const base: Candidata = { id: 1, banca: "UNICAMP", especialidade: "Medicina Preventiva", caminho: "Medicina Preventiva › Ética médica" };
    const vig: Candidata = { ...base, id: 2, caminho: "Medicina Preventiva › Vigilância em saúde" };
    expect(pesoDoTema(p, vig)).toBeGreaterThan(pesoDoTema(p, base));
  });
});

describe("montarSimulado", () => {
  const banco: Candidata[] = [];
  let id = 0;
  const esp = ["Pediatria", "Cirurgia", "Medicina Preventiva", "Ginecologia", "Obstetrícia", "Cardiologia", "Infectologia", "Nefrologia"];
  for (const e of esp) for (const b of ["USP RP", "UNESP", "UFRJ"]) for (let i = 0; i < 20; i++)
    banco.push({ id: ++id, banca: b, especialidade: e, caminho: `${e} › Tema ${i}`, jaFeita: i % 4 === 0 });

  it("prefere a própria banca, depois as irmãs", () => {
    const r = montarSimulado(P("usp-rp"), banco, { total: 40, aleatorio: lcg() });
    expect(r.questoes).toHaveLength(40);
    expect(new Set(r.questoes.map((q) => q.id)).size).toBe(40);
    expect(r.porOrigem.propria).toBeGreaterThan(r.porOrigem.irmas);
    expect(r.porOrigem.irmas).toBeGreaterThan(r.porOrigem.outras);
  });
  it("sem a própria banca no banco, usa as irmãs", () => {
    const semPropria = banco.filter((q) => q.banca !== "USP RP");
    const r = montarSimulado(P("usp-rp"), semPropria, { total: 30, aleatorio: lcg(7), completarComOutras: false });
    expect(r.questoes.every((q) => q.banca === "UNESP")).toBe(true);
    expect(r.questoes).toHaveLength(30);
  });
  it("avisa quando faltam questões", () => {
    const r = montarSimulado(P("enamed"), banco.slice(0, 5), { total: 20, aleatorio: lcg() });
    expect(r.faltaram).toBe(15);
  });
});

describe("divisão dentro da grande área", () => {
  it("Unicamp: Cirurgia geral pesa mais que Ortopedia mesmo com Ortopedia acima da média", () => {
    const w = pesosPorEspecialidade(P("unicamp"));
    expect(w["Cirurgia"]).toBeGreaterThan(w["Ortopedia"]);
    expect(w["Ortopedia"]).toBeGreaterThan(w["Oftalmologia"]);
  });
  it("USP-SP: Gastro e Hepato citados na área de Cirurgia entram no peso", () => {
    const w = pesosPorEspecialidade(P("usp-sp"));
    expect(w["Gastroenterologia"]).toBeGreaterThan(w["Hematologia"]);
  });
});

describe("várias provas-alvo", () => {
  const tema: Candidata[] = [];
  let id = 1000;
  for (const b of ["USP SP", "UNICAMP", "HIAE", "UFRJ", "SES DF"]) for (let i = 0; i < 30; i++)
    tema.push({ id: ++id, banca: b, especialidade: "Cardiologia", caminho: "Cardiologia › Taquiarritmias" });

  it("treino por tema puxa as bancas escolhidas, depois as irmãs", () => {
    const r = escolherQuestoes([P("usp-sp"), P("unicamp")], tema, 40, lcg(3));
    expect(r.porOrigem.propria).toBeGreaterThan(r.porOrigem.irmas);
    expect(r.porOrigem.irmas).toBeGreaterThan(r.porOrigem.outras);
  });
  it("sem preferência, todas as bancas entram por igual", () => {
    const r = escolherQuestoes([], tema, 100, lcg(5));
    const porBanca = new Map<string, number>();
    for (const q of r.questoes) porBanca.set(q.banca, (porBanca.get(q.banca) ?? 0) + 1);
    for (const n of porBanca.values()) expect(n).toBeGreaterThan(10);
  });
  it("perfil combinado soma 1 e une bancas e irmãs", () => {
    const c = perfilCombinado([P("usp-sp"), P("unifesp")])!;
    expect(Object.values(pesosPorEspecialidade(c)).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6);
    expect(c.siglasNoBanco).toEqual(expect.arrayContaining(["USP SP", "UNIFESP"]));
    expect(c.bancasIrmas.map((b) => b.sigla)).not.toContain("UNIFESP");
    expect(perfilCombinado([])).toBeNull();
  });
});

describe("origem das questões", () => {
  it("mesmo com muitas questões de outras bancas, a maioria vem da prova-alvo e das irmãs", () => {
    const banco: Candidata[] = [];
    let id = 5000;
    for (let i = 0; i < 40; i++) banco.push({ id: ++id, banca: "USP RP", especialidade: "Pediatria", caminho: "Pediatria" });
    for (let i = 0; i < 200; i++) banco.push({ id: ++id, banca: "UNESP", especialidade: "Pediatria", caminho: "Pediatria" });
    for (let i = 0; i < 5000; i++) banco.push({ id: ++id, banca: "", especialidade: "Pediatria", caminho: "Pediatria" });
    const r = escolherQuestoes([P("usp-rp")], banco, 40, lcg(11));
    expect(r.porOrigem.propria).toBeGreaterThanOrEqual(18);
    expect(r.porOrigem.outras).toBeLessThanOrEqual(6);
  });
});

describe("inéditas (IA) no simulado", () => {
  const real = (id: number, caminho: string) => ({ id, banca: "USP RP", especialidade: caminho.split(" › ")[0], caminho });
  const reais = [real(1, "Preventiva › Epidemiologia"), real(2, "Preventiva › Epidemiologia"), real(3, "Cirurgia › Trauma"), real(4, "Pediatria › Asma")];
  const ia = [real(101, "Preventiva › Epidemiologia"), real(102, "Preventiva › Epidemiologia"), real(103, "Obstetrícia › Sífilis")];
  it("troca só pelo mesmo tema e respeita a fração", async () => {
    const { misturarIneditas } = await import("../src/simulado/planejar");
    const r = misturarIneditas(reais, ia, 0.5);
    expect(r.pedidas).toBe(2);
    expect(r.trocadas).toBe(2);
    expect(r.questoes.filter((q) => q.id > 100).every((q) => q.caminho === "Preventiva › Epidemiologia")).toBe(true);
    expect(r.questoes.map((q) => q.caminho)).toEqual(reais.map((q) => q.caminho));
    // 100%: só há inéditas de um tema; o resto continua real.
    expect(misturarIneditas(reais, ia, 1).trocadas).toBe(2);
    // Livre (simulado de tema): completa com qualquer inédita do pool.
    expect(misturarIneditas(reais, ia, 1, { livre: true }).trocadas).toBe(3);
    expect(misturarIneditas(reais, ia, 0).questoes).toBe(reais);
  });
});

describe("opção única de bancas-alvo", () => {
  const cands: Candidata[] = [
    { id: 1, banca: "UNICAMP", especialidade: "Pediatria", caminho: "Pediatria › Imunizações" },
    { id: 2, banca: "UEPA", especialidade: "Pediatria", caminho: "Pediatria › Imunizações" },
    { id: 3, banca: "BANCA QUALQUER", especialidade: "Pediatria", caminho: "Pediatria › Imunizações" },
  ];
  it("priorizar mantém todas e os perfis; ignorar tira os perfis", () => {
    expect(aplicarUsoDasBancas("priorizar", [P("unicamp")], cands)).toEqual({ cands, perfis: [P("unicamp")] });
    expect(aplicarUsoDasBancas("ignorar", [P("unicamp")], cands)).toEqual({ cands, perfis: [] });
  });
  it("só elas deixa a banca da prova e as irmãs; sem prova-alvo, não filtra", () => {
    const so = aplicarUsoDasBancas("so", [P("unicamp")], cands).cands.map((c) => c.banca);
    expect(so).toContain("UNICAMP");
    expect(so).not.toContain("BANCA QUALQUER");
    expect(aplicarUsoDasBancas("so", [], cands).cands).toEqual(cands);
    expect(ehBancaAlvo([], null)).toBe(true);
  });
});
