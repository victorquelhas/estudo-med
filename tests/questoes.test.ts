import { describe, expect, it } from "vitest";
import * as q from "../src/db/questoes";
import { bancoDeTeste } from "./banco-teste";
import { bancoQuestoes } from "./banco-questoes-teste";

describe("banco de questões", () => {
  it("lista cada questão uma vez, com a especialidade do app", async () => {
    const cs = await q.listarCandidatas(bancoQuestoes());
    expect(cs.map((c) => c.id)).toEqual([1, 2, 3, 4]);       // discursiva fica de fora por padrão
    expect(cs.find((c) => c.id === 3)!.especialidade).toBe("Obstetrícia");
    expect(cs.find((c) => c.id === 4)!.especialidade).toBe("Pediatria");   // pela grande área
    expect(cs.find((c) => c.id === 3)!.ref).toBe("id:3");
  });
  it("filtra por tópico, mesmo quando a questão está em dois tópicos", async () => {
    const cs = await q.listarCandidatas(bancoQuestoes(), { topicos: [{ especialidade: "Cardiologia", topico: "valvopatias" }] });
    expect(cs.map((c) => c.id)).toEqual([1, 2]);
    expect(cs[0].caminho).toBe("Cardiologia › Valvopatias");
  });
  it("filtra por especialidade", async () => {
    const cs = await q.listarCandidatas(bancoQuestoes(), { especialidades: ["Obstetrícia", "Pediatria"] });
    expect(cs.map((c) => c.id)).toEqual([3, 4]);
  });
  it("abre a questão com banca, ano, alternativas e tópicos", async () => {
    const x = (await q.obterQuestao(bancoQuestoes(), 1))!;
    expect([x.banca, x.ano, x.gabarito]).toEqual(["USP RP", 2022, "B"]);
    expect(x.alternativas.map((a) => a.letra)).toEqual(["A", "B", "C"]);
    expect(x.topicos).toEqual(["Cardiologia › Síncope", "Cardiologia › Valvopatias"]);
  });
  it("guarda as tentativas no estudo.db", async () => {
    const db = bancoDeTeste();
    await q.registrarTentativa(db, { ref: "400001", banca: "USP RP", especialidade: "Cardiologia", resposta: "A", acertou: false, modo: "tema" });
    await q.registrarTentativa(db, { ref: "400001", banca: "USP RP", especialidade: "Cardiologia", resposta: "B", acertou: true, modo: "tema" });
    expect([...(await q.questoesFeitas(db))]).toEqual(["400001"]);
    expect(await q.desempenho(db)).toEqual([{ especialidade: "Cardiologia", feitas: 2, acertos: 1 }]);
  });
});

describe("ver e corrigir questões de um tema", () => {
  it("lista, corrige, tira e põe em outro tema", async () => {
    const banco = bancoQuestoes();
    expect((await q.questoesDoTema(banco, "Cardiologia", "valvopatias")).map((x) => x.id)).toEqual([1, 2]);
    await q.editarQuestao(banco, 1, { enunciado: "Novo texto", alternativas: [{ letra: "A", texto: "x" }, { letra: "B", texto: "y" }], gabarito: "A", banca: "usp-sp", ano: 2020 });
    const x = (await q.obterQuestao(banco, 1))!;
    expect([x.enunciado, x.gabarito, x.banca, x.ano, x.alternativas.length]).toEqual(["Novo texto", "A", "USP SP", 2020, 2]);
    await expect(q.editarQuestao(banco, 1, { enunciado: "t", alternativas: [{ letra: "A", texto: "x" }], gabarito: "C", banca: null, ano: null })).rejects.toThrow(/gabarito/);
    await q.tirarDoTema(banco, 2, "Cardiologia", "Valvopatias");
    expect((await q.questoesDoTema(banco, "Cardiologia", "Valvopatias")).map((x) => x.id)).toEqual([1]);
    await q.colocarNoTema(banco, 2, "Cardiologia", "Síncope");
    expect((await q.questoesDoTema(banco, "Cardiologia", "Síncope")).map((x) => x.id).sort()).toEqual([1, 2]);
  });
});
