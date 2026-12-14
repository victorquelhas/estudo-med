import { describe, expect, it } from "vitest";
import { lerComentario, linkDeBusca, trechosComAlternativas } from "../src/questoes/comentario";

describe("lerComentario", () => {
  it("tira a assinatura da IA do corpo e separa a base", () => {
    const l = lerComentario("A alternativa D está correta.\n\nA E é falsa.\n\nExplicação escrita por Claude (IA), com base em: Nota Técnica nº 41/2024 – CGICI (HPV, dose única).");
    expect(l.paragrafos).toEqual(["A alternativa D está correta.", "A E é falsa."]);
    expect(l.autoria).toBe("Explicação escrita por Claude (IA)");
    expect(l.baseadoEm).toBe("Nota Técnica nº 41/2024 – CGICI (HPV, dose única)");
  });
  it("deixa intacto o comentário sem assinatura", () => {
    const l = lerComentario("Só o texto.\nCom quebra simples.");
    expect(l).toEqual({ paragrafos: ["Só o texto.\nCom quebra simples."], autoria: null, baseadoEm: null });
  });
});

describe("trechosComAlternativas", () => {
  it("marca as menções a alternativas", () => {
    const t = trechosComAlternativas("A alternativa D está certa; as alternativas B e C trocam tudo.");
    expect(t.filter((x) => x.destaque).map((x) => x.texto)).toEqual(["alternativa D", "alternativas B e C"]);
    expect(t.map((x) => x.texto).join("")).toBe("A alternativa D está certa; as alternativas B e C trocam tudo.");
  });
  it("não marca palavras soltas", () => {
    expect(trechosComAlternativas("Outra alternativa terapêutica é a cirurgia.").some((x) => x.destaque)).toBe(false);
  });
});

it("linkDeBusca monta uma busca com banca, ano e começo do enunciado", () => {
  const u = linkDeBusca({ banca: "UNIFESP", ano: 2025, enunciado: "Mulher, 20 anos de idade, vem ao ambulatório" });
  expect(u.startsWith("https://www.google.com/search?q=")).toBe(true);
  expect(decodeURIComponent(u)).toContain('UNIFESP 2025 "Mulher, 20 anos de idade, vem ao ambulatório"');
});
