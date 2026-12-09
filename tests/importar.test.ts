import { describe, expect, it } from "vitest";
import { lerTextoColado } from "../src/importar/colar";
import * as q from "../src/db/questoes";
import { bancoQuestoes } from "./banco-questoes-teste";

describe("texto colado", () => {
  it("lê banca, ano, enunciado, alternativas e gabarito", () => {
    const [x] = lerTextoColado(`(USP-RP 2023)
Mulher de 30 anos com palpitações.
Qual o próximo passo?
A) Holter
B) Ecocardiograma
   transtorácico
C) Teste ergométrico
D) Cateterismo
Gabarito: B`);
    expect(x.banca).toBe("USP RP");
    expect(x.ano).toBe(2023);
    expect(x.enunciado).toBe("Mulher de 30 anos com palpitações.\nQual o próximo passo?");
    expect(x.alternativas.map((a) => a.letra)).toEqual(["A", "B", "C", "D"]);
    expect(x.alternativas[1].texto).toBe("Ecocardiograma transtorácico");
    expect(x.gabarito).toBe("B");
  });
  it("separa várias questões por 'Questão N'", () => {
    const qs = lerTextoColado("Questão 1\nEnunciado um\na. x\nb. y\nResposta: letra a\nQuestão 2\nEnunciado dois\n(A) p\n(B) q");
    expect(qs).toHaveLength(2);
    expect(qs[0].gabarito).toBe("A");
    expect(qs[1].alternativas.map((a) => a.texto)).toEqual(["p", "q"]);
    expect(qs[1].banca).toBeNull();
  });
  it("não confunde uma frase com letra no começo com alternativa fora de ordem", () => {
    const [x] = lerTextoColado("Paciente de 40 anos.\nC) não é alternativa porque falta A\nA) sim\nB) também");
    expect(x.alternativas.map((a) => a.texto)).toEqual(["sim", "também"]);
  });
});

describe("importar para o banco", () => {
  const nova = { enunciado: "Gestante com 32 semanas e PA 160x110.", alternativas: [{ letra: "A", texto: "Sulfato de magnésio" }, { letra: "B", texto: "Alta" }], gabarito: "A", banca: "unicamp", ano: 2024 };
  it("grava com origem usuario, tópico e fonte, e não duplica", async () => {
    const banco = bancoQuestoes();
    const r1 = await q.importarQuestoes(banco, [nova], { fonte: "colado", topicos: [{ especialidade: "Obstetrícia", topico: "Pré-natal" }] });
    expect(r1).toMatchObject({ novas: 1, duplicadas: 0 });
    const x = (await q.obterQuestao(banco, r1.ids[0]))!;
    expect([x.banca, x.ano, x.gabarito]).toEqual(["UNICAMP", 2024, "A"]);
    expect(x.topicos).toEqual(["Obstetrícia › Pré-natal"]);
    const [{ origem }] = await banco.select<{ origem: string }>("SELECT origem FROM questoes WHERE id = ?", [r1.ids[0]]);
    expect(origem).toBe("usuario");
    // Mesma questão com espaçamento diferente: duplicada.
    const r2 = await q.importarQuestoes(banco, [{ ...nova, enunciado: "Gestante  com 32 semanas e PA 160x110 " }], { fonte: "colado de novo" });
    expect(r2).toMatchObject({ novas: 0, duplicadas: 1 });
  });
  it("reconhece questão já existente pelo código da Estratégia", async () => {
    const banco = bancoQuestoes();
    const r = await q.importarQuestoes(banco, [{ ...nova, enunciado: "Outro texto", codigoExt: "400001" }], { fonte: "pdf" });
    expect(r.duplicadas).toBe(1);
  });
  it("cria o tópico no banco se ele só existir no app", async () => {
    const banco = bancoQuestoes();
    const r = await q.importarQuestoes(banco, [nova], { fonte: "x", topicos: [{ especialidade: "Pediatria", topico: "Tema novo" }] });
    expect((await q.obterQuestao(banco, r.ids[0]))!.topicos).toEqual(["Pediatria › Tema novo"]);
  });
});

import { bancaAnoDoArquivo, lerPaginas, type Linha } from "../src/importar/estrategia";

const L = (txt: string, o: { negrito?: boolean; tamanho?: number; x?: number } = {}): Linha =>
  txt.split(" ").map((t, i) => ({ texto: t, x: (o.x ?? 50) + i * 10, negrito: o.negrito ?? false, tamanho: o.tamanho ?? 10 }));

describe("PDF da Estratégia", () => {
  it("lê questões, etiquetas, alternativas, código e a chave de respostas", () => {
    const cab: Linha = [{ texto: "Questão", x: 50, negrito: true, tamanho: 11 }, { texto: "1", x: 100, negrito: true, tamanho: 11 }, { texto: "Síncope", x: 150, negrito: true, tamanho: 8 }];
    const paginas = [[
      cab,
      L("Homem de 60 anos desmaia ao urinar."),
      L("Qual o diagnóstico?"),
      L("A Síncope situacional", { x: 55 }),
      L("B Arritmia", { x: 55 }),
      L("continuação da B", { x: 80 }),
      L("4000 1234 56"),
    ], [
      L("Respostas:"),
      L("1 A"),
    ]];
    const [q] = lerPaginas(paginas, "UNICAMP", 2022);
    expect(q.enunciado).toBe("Homem de 60 anos desmaia ao urinar. Qual o diagnóstico?");
    expect(q.alternativas).toEqual([{ letra: "A", texto: "Síncope situacional" }, { letra: "B", texto: "Arritmia continuação da B" }]);
    expect(q.codigoExt).toBe("4000123456");
    expect(q.gabarito).toBe("A");
    expect(q.tags).toEqual(["Síncope"]);
    expect([q.banca, q.ano]).toEqual(["UNICAMP", 2022]);
  });
  it("PDF de outro formato usa o leitor de texto", () => {
    const [q] = lerPaginas([[L("Enunciado qualquer"), L("A) um"), L("B) dois"), L("Gabarito: B")]], null, null);
    expect(q.alternativas).toHaveLength(2);
    expect(q.gabarito).toBe("B");
  });
  it("tira banca e ano do nome do arquivo", () => {
    expect(bancaAnoDoArquivo("USP RP 2022.pdf")).toEqual({ banca: "USP RP", ano: 2022 });
    expect(bancaAnoDoArquivo("ENARE 2024 R1.pdf")).toEqual({ banca: "ENARE", ano: 2024 });
    expect(bancaAnoDoArquivo("caderno.pdf")).toEqual({ banca: null, ano: null });
  });
});

import { juntarFragmentos } from "../src/importar/estrategia";
describe("texto justificado", () => {
  it("cola letras soltas que não são palavras", () => {
    expect(juntarFragmentos("há dois d i a s sem melhora")).toBe("há dois dias sem melhora");
    expect(juntarFragmentos("mãe de dois filho s biológicos, dores e m cólica")).toBe("mãe de dois filhos biológicos, dores em cólica");
    expect(juntarFragmentos("pai e o filho, a casa é dele")).toBe("pai e o filho, a casa é dele");
  });
});

describe("tema amplo", () => {
  it("especialidade inteira no filtro e na importação", async () => {
    const banco = bancoQuestoes();
    const r = await q.importarQuestoes(banco, [{ enunciado: "Questão de cardio sem tópico", alternativas: [], gabarito: null, banca: null, ano: null }], { fonte: "x", topicos: [{ especialidade: "Cardiologia", topico: "" }] });
    const cs = await q.listarCandidatas(banco, { topicos: [{ especialidade: "Cardiologia", topico: "" }], discursivas: true });
    expect(cs.map((c) => c.id)).toEqual([1, 2, r.ids[0]]);
  });
});
