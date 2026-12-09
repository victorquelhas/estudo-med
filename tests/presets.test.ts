import { describe, expect, it } from "vitest";
import { arquivoDePresets, lerArquivoPresets, perfilDoEditor, pesosEmPercentual } from "../src/provas/arquivo";
import { pesosPorEspecialidade } from "../src/simulado/planejar";
import * as repo from "../src/db/repo";
import { bancoDeTeste } from "./banco-teste";
import presets from "../src/db/presets-provas.json";
import seed from "../src/db/topicos-seed.json";
import type { PerfilProva } from "../src/simulado/perfil";

const ESP = (seed as { especialidade: string }[]).map((e) => e.especialidade.normalize("NFC"));

describe("arquivo de presets", () => {
  it("lê o atalho de pesos, casa especialidades sem acento e avisa o que não conhece", () => {
    const { presets: [p], avisos } = lerArquivoPresets(JSON.stringify({
      formato: "estudo-med/presets-provas", versao: 1,
      presets: [{ nome: "SES-DF", siglasNoBanco: ["ses df"], pesos: { pediatria: 20, "Obstetricia": 10, Cirurgia: "20%", Astrologia: 5 },
        temas: [{ nome: "Bronquiolite", percentual: 12, especialidade: "Pediatria" }],
        destaques: [{ nome: "Sífilis congênita", especialidade: "Pediatria", palavras: ["Sífilis"], tipo: "incidencia", valor: 3 }],
        bancasIrmas: [{ sigla: "ses go", similaridade: "70" }] }],
    }), ESP);
    expect(p.id).toBe("ses-df");
    expect(p.siglasNoBanco).toEqual(["SES DF"]);
    const w = pesosPorEspecialidade(p);
    expect(Math.round(w.Pediatria * 100)).toBe(40);
    expect(Math.round(w["Obstetrícia"] * 100)).toBe(20);
    expect(p.areas.find((a) => a.peso === 0)?.temas[0].nome).toBe("Bronquiolite");
    expect(p.destaques[0].palavras).toEqual(["sifilis"]);
    expect(p.bancasIrmas[0]).toMatchObject({ sigla: "SES GO", nome: "SES GO", similaridade: 70 });
    expect(avisos.join(" ")).toMatch(/Astrologia/);
  });

  it("lê o próprio arquivo exportado e os presets do app sem mudar os pesos", () => {
    const originais = presets.presets as unknown as PerfilProva[];
    const { presets: lidos, avisos } = lerArquivoPresets(arquivoDePresets(originais), ESP);
    expect(lidos.map((p) => p.id)).toEqual(originais.map((p) => p.id));
    expect(avisos).toEqual([]);
    for (let i = 0; i < lidos.length; i++) {
      const a = pesosPorEspecialidade(originais[i]), b = pesosPorEspecialidade(lidos[i]);
      for (const e of Object.keys(a)) expect(b[e]).toBeCloseTo(a[e], 6);
    }
  });

  it("recusa JSON inválido e preset sem pesos", () => {
    expect(() => lerArquivoPresets("{", ESP)).toThrow(/JSON/);
    expect(() => lerArquivoPresets(JSON.stringify({ nome: "X" }), ESP)).toThrow(/sem pesos/);
  });

  it("editor: pesos finais iguais aos digitados, temas do original mantidos", () => {
    const usp = (presets.presets as unknown as PerfilProva[]).find((p) => p.id === "usp-sp")!;
    const pesos = pesosEmPercentual(usp);
    const p = perfilDoEditor(usp, { nome: "USP-SP (meu)", instituicao: "HC", siglasNoBanco: ["USP SP"], pesos, bancasIrmas: usp.bancasIrmas, notas: [] });
    const w = pesosPorEspecialidade(p);
    for (const [e, v] of Object.entries(pesos)) expect(w[e] * 100).toBeCloseTo(v, 0);
    expect(p.areas.some((a) => a.peso === 0 && a.temas.length)).toBe(true);
  });
});

describe("presets do usuário no banco", () => {
  it("grava, atualiza pelo mesmo id e apaga tirando das provas-alvo", async () => {
    const db = bancoDeTeste();
    await repo.semearProvas(db);
    const { presets: [p] } = lerArquivoPresets(JSON.stringify({ nome: "SES-DF", siglasNoBanco: ["SES DF"], pesos: { Pediatria: 50, Cirurgia: 50 } }), ESP);
    const a = await repo.salvarProvaUsuario(db, p);
    expect(a.novo).toBe(true);
    const b = await repo.salvarProvaUsuario(db, { ...p, nome: "SES-DF 2025" });
    expect(b).toEqual({ id: a.id, novo: false });
    expect((await repo.listarProvas(db)).find((x) => x.id === a.id)?.nome).toBe("SES-DF 2025");
    expect(await repo.idLivreDePreset(db, "ses-df")).toBe("ses-df-2");
    await repo.definirProvasAlvo(db, [1, a.id]);
    await repo.apagarProva(db, a.id);
    expect((await repo.obterProvasAlvo(db)).map((x) => x.id)).toEqual([1]);
    await expect(repo.apagarProva(db, 1)).rejects.toThrow(/não podem/);
  });
});
