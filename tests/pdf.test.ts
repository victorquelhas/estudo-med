import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { documentoDoSimulado, gerarPdf, type ItemPdf } from "../src/questoes/pdf";
import type { Questao } from "../src/db/questoes";

const q = (id: number, extra: Partial<Questao> = {}): Questao => ({
  id, ref: `id:${id}`, enunciado: "Gestante de 28 semanas com PA 160/110 mmHg e cefaleia. Qual a conduta inicial?", tipo: "multipla_escolha",
  gabarito: "B", banca: "USP RP", ano: 2024, area: "Ginecologia e Obstetrícia", tem_imagem: 0, topicos: ["Obstetrícia › Hipertensão na gestação"],
  alternativas: [{ letra: "A", texto: "Parto imediato" }, { letra: "B", texto: "Sulfato de magnésio e anti-hipertensivo" }, { letra: "C", texto: "Observar" }], ...extra,
});

describe("PDF do simulado", () => {
  it("monta o resumo e cada questão, com inédita marcada, e gera um PDF válido", async () => {
    const itens: ItemPdf[] = [
      { numero: 1, questao: q(1), resposta: "B", acertou: true, figuras: [] },
      { numero: 2, questao: q(2, { banca: null, ano: null, origem: "claude", comentarios: [{ texto: "Pré-eclâmpsia grave: sulfato de magnésio e controle da PA. Explicação escrita por Claude (IA)", fonte: { titulo: "Protocolo FEBRASGO", url: "https://exemplo.org/febrasgo", consultada: true } }] }), resposta: "A", acertou: false, figuras: [], baseadaEm: ["UNIFESP 2022"] },
      { numero: 3, questao: q(3), resposta: undefined, acertou: false, figuras: [] },
    ];
    const doc = documentoDoSimulado(itens, { titulo: "Simulado", data: new Date(2026, 11, 9), porEspecialidade: [["Obstetrícia", { feitas: 2, acertos: 1 }]] });
    const texto = JSON.stringify(doc);
    expect(texto).toContain("Inédita (IA)");
    expect(texto).toContain("sua resposta");
    expect(texto).toContain("Baseada em: UNIFESP 2022");
    expect(texto).toContain("não respondida");
    expect(texto).toContain('"link":"https://exemplo.org/febrasgo"');
    const bytes = await gerarPdf(doc);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    writeFileSync("/tmp/simulado-teste.pdf", bytes);
  }, 30000);
});
