import { describe, expect, it } from "vitest";
import { bancoDeTeste } from "./banco-teste";
import { bancoQuestoes } from "./banco-questoes-teste";
import { buscarTudo, buscarQuestoes, trechoEmVolta } from "../src/db/busca";
import * as repo from "../src/db/repo";
import * as fc from "../src/db/flashcards";
import * as bb from "../src/db/biblioteca";

describe("busca geral", () => {
  it("acha questões pelo enunciado sem ligar para acento, e pelo ano", async () => {
    const banco = bancoQuestoes();
    const r = await buscarQuestoes(banco, "sincope");
    expect(r.map((q) => q.id)).toEqual([1]);
    expect(r[0].tema).toMatch(/Cardiologia › /);
    expect((await buscarQuestoes(banco, "Síncope")).map((q) => q.id)).toEqual([1]);
    expect((await buscarQuestoes(banco, "2021")).map((q) => q.id)).toEqual([3]);
    expect(await buscarQuestoes(banco, "x")).toEqual([]);
  });

  it("junta matérias, temas, cards e materiais", async () => {
    const db = bancoDeTeste();
    await repo.semearTopicosSeVazio(db);
    const s = await repo.criarSemestre(db, "2027.1");
    await repo.criarMateria(db, s, "Clínica Médica I", null);
    const b = await fc.criarBaralho(db, "Cardio");
    await fc.criarCards(db, b, { frente: "Conduta na <b>síncope</b> vasovagal?", verso: "Tranquilizar" });
    await fc.criarCards(db, b, { frente: "Outra coisa", verso: "nada" });
    await bb.criarMaterial(db, { titulo: "Resumo de síncope", tipo: "resumo", conteudo: "texto" });
    const r = await buscarTudo(db, bancoQuestoes(), "sincope");
    expect(r.cards.map((c) => c.frente)).toEqual(["Conduta na síncope vasovagal?"]);
    expect(r.materiais.map((m) => m.titulo)).toEqual(["Resumo de síncope"]);
    expect(r.questoes.length).toBe(1);
    expect((await buscarTudo(db, null, "clinica medica")).materias.map((m) => m.nome)).toEqual(["Clínica Médica I"]);
    const temas = (await buscarTudo(db, null, "cardiologia")).temas;
    expect(temas[0].especialidade).toBe("Cardiologia");
  });

  it("recorta o trecho em volta da palavra", () => {
    const t = "a ".repeat(200) + "achado importante " + "b ".repeat(200);
    const r = trechoEmVolta(t, ["achado"], 60);
    expect(r).toContain("achado");
    expect(r.startsWith("…")).toBe(true);
  });
});
