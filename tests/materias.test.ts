import { describe, expect, it } from "vitest";
import * as repo from "../src/db/repo";
import * as mt from "../src/db/materias";
import * as f from "../src/db/flashcards";
import { extrairPlano, limparLinha } from "../src/plano/extrair";
import { bancoDeTeste } from "./banco-teste";
import { bancoQuestoes } from "./banco-questoes-teste";

async function preparar() {
  const db = bancoDeTeste();
  await repo.semearTopicosSeVazio(db);
  const s = await repo.criarSemestre(db, "2027.1");
  const [cardio] = (await repo.listarEspecialidades(db)).filter((e) => e.nome === "Cardiologia");
  const m = await repo.criarMateria(db, s, "Cardiologia", cardio.id);
  const [sincope] = await repo.buscarTopicos(db, "Síncope");
  await repo.ligarTopico(db, m, sincope.id);
  return { db, m, sincope };
}

describe("questões da matéria", () => {
  it("vêm pelos temas; dá para tirar, devolver e acrescentar outras", async () => {
    const { db, m } = await preparar();
    const banco = bancoQuestoes();
    expect((await mt.questoesDaMateria(db, banco, m)).map((c) => c.id)).toEqual([1]);   // questão 1 está em Síncope
    await mt.ajustarQuestao(db, m, "400001", false);
    expect(await mt.questoesDaMateria(db, banco, m)).toEqual([]);
    expect((await mt.questoesRemovidas(db, banco, m)).map((c) => c.id)).toEqual([1]);
    await mt.desfazerAjusteQuestao(db, m, "400001");
    await mt.ajustarQuestao(db, m, "id:3", true);                                         // questão de outro tema
    expect((await mt.questoesDaMateria(db, banco, m)).map((c) => c.id)).toEqual([1, 3]);
  });
  it("escolha por temas: só os temas marcados, de uma ou várias matérias", async () => {
    const { db, m, sincope } = await preparar();
    const banco = bancoQuestoes();
    const [valvo] = await repo.buscarTopicos(db, "Valvopatias");
    await repo.ligarTopico(db, m, valvo.id);
    const s = (await repo.obterSemestreAtual(db))!.id;
    const [obst] = (await repo.listarEspecialidades(db)).filter((e) => e.nome === "Obstetrícia");
    const o = await repo.criarMateria(db, s, "Obstetrícia", obst.id);
    const prenatal = { id: await repo.criarTopico(db, "Pré-natal", obst.id) };   // nome igual ao do banco de teste
    await repo.ligarTopico(db, o, prenatal.id);
    const ids = async (e: mt.EscolhaMateria[]) => (await mt.questoesDaEscolha(db, banco, e)).map((c) => c.id).sort();
    expect(await ids([{ materiaId: m }])).toEqual([1, 2]);
    expect(await ids([{ materiaId: m, topicoIds: [sincope.id] }])).toEqual([1]);
    expect(await ids([{ materiaId: m, topicoIds: [valvo.id] }, { materiaId: o, topicoIds: [prenatal.id] }])).toEqual([1, 2, 3]);
    expect(await ids([{ materiaId: m, topicoIds: [] }])).toEqual([]);
    // A questão tirada da matéria também fica fora quando só um tema é escolhido.
    await mt.ajustarQuestao(db, m, "400001", false);
    expect(await ids([{ materiaId: m, topicoIds: [sincope.id] }])).toEqual([]);
  });
  it("busca questões pelo enunciado", async () => {
    const r = await mt.buscarQuestoes(bancoQuestoes(), "Gestante pré-natal");
    expect(r.map((x) => x.ref)).toEqual(["id:3"]);
  });
});

describe("cards da matéria", () => {
  it("vêm pelo tópico do card; dá para tirar e acrescentar por nota", async () => {
    const { db, m, sincope } = await preparar();
    const b = await f.criarBaralho(db, "Cardio");
    await f.criarCards(db, b, { frente: "Síncope vasovagal?", verso: "Reflexa", topicoId: sincope.id, guid: "s1" });
    await f.criarCards(db, b, { frente: "{{c1::FA}} e {{c2::flutter}}", guid: "s2" });
    expect((await mt.cardsDaMateria(db, m)).map((c) => c.guid)).toEqual(["s1"]);
    await mt.ajustarCard(db, m, "s2", true);
    expect((await mt.cardsDaMateria(db, m)).map((c) => c.guid)).toEqual(["s1", "s2", "s2"]);
    await mt.ajustarCard(db, m, "s1", false);
    expect((await mt.cardsRemovidos(db, m)).map((c) => c.guid)).toEqual(["s1"]);
    expect((await mt.buscarCards(db, "flutter")).map((c) => c.guid)).toEqual(["s2"]);
  });
  it("acha o tópico pelo caminho (para cards de erro)", async () => {
    const { db, sincope } = await preparar();
    expect(await mt.topicoPorCaminho(db, "Cardiologia › síncope")).toBe(sincope.id);
    expect(await mt.topicoPorCaminho(db, "Cardiologia")).toBeNull();
  });
});

describe("consultas comuns do semestre", () => {
  it("temasDoSemestre devolve cada matéria com os mesmos temas de listarTopicosDaMateria", async () => {
    const { db, m } = await preparar();
    const [{ semestre_id }] = await db.select<{ semestre_id: number }>("SELECT semestre_id FROM materias WHERE id = ?", [m]);
    const outra = await repo.criarMateria(db, semestre_id, "Sem temas", null);
    const lista = await repo.temasDoSemestre(db, semestre_id);
    expect(lista.map((x) => x.materia.id).sort()).toEqual([m, outra].sort());
    for (const { materia, temas } of lista) expect(temas).toEqual(await repo.listarTopicosDaMateria(db, materia.id));
    expect(await repo.temasDoSemestre(db, null)).toEqual([]);
  });
  it("obterMateria e listarTodasAsMaterias acham a matéria em qualquer semestre", async () => {
    const { db, m } = await preparar();
    const outro = await repo.criarSemestre(db, "2027.1");
    const m2 = await repo.criarMateria(db, outro, "Pediatria", null);
    expect((await repo.obterMateria(db, m))?.id).toBe(m);
    expect((await repo.obterMateria(db, m2))?.nome).toBe("Pediatria");
    expect(await repo.obterMateria(db, 9999)).toBeNull();
    const todas = await repo.listarTodasAsMaterias(db);
    expect(todas.find((x) => x.id === m2)?.semestre).toBe("2027.1");
    expect(todas).toHaveLength(2);
  });
  it("cardsDeHoje conta as notas e os cards para revisar hoje", async () => {
    const { db, m, sincope } = await preparar();
    const b = await f.criarBaralho(db, "Cardio");
    await f.criarCards(db, b, { frente: "Síncope vasovagal?", verso: "Reflexa", topicoId: sincope.id, guid: "s1" });
    expect(await mt.cardsDeHoje(db, [])).toEqual({ total: 0, hoje: 0 });
    expect(await mt.cardsDeHojeDasMaterias(db, [m])).toEqual({ total: 1, hoje: 1 });
  });
});

describe("plano de estudos", () => {
  const temas = [
    { id: 1, nome: "Síncope", especialidade: "Cardiologia" }, { id: 2, nome: "Taquiarritmias", especialidade: "Cardiologia" },
    { id: 3, nome: "Insuficiência Cardíaca", especialidade: "Cardiologia" }, { id: 4, nome: "Pré-natal", especialidade: "Obstetrícia" },
    { id: 5, nome: "Diabetes na Gestação", especialidade: "Obstetrícia" }, { id: 6, nome: "Asma", especialidade: "Pneumologia" },
  ];
  const esp = ["Cardiologia", "Obstetrícia", "Pneumologia"];
  it("limpa numeração e marcadores", () => {
    expect(limparLinha("1.2 – Síncope")).toBe("Síncope");
    expect(limparLinha("• Asma")).toBe("Asma");
    expect(limparLinha("Aula 3: Pré-natal de baixo risco")).toBe("Pré-natal de baixo risco");
  });
  it("títulos viram matérias e as linhas abaixo viram temas", () => {
    const plano = `CLÍNICA CARDIOLÓGICA
1. Abordagem da síncope
2. Taquiarritmias supraventriculares
3. Insuficiência cardíaca descompensada
4. Eletrofisiologia básica
Disciplina: Obstetrícia
- Pré-natal de baixo risco
- Diabetes gestacional na gestação`;
    const [a, b] = extrairPlano(plano, temas, esp);
    expect(a.nome).toBe("CLÍNICA CARDIOLÓGICA");
    expect(a.especialidade).toBe("Cardiologia");
    expect(a.topicos.map((t) => t.id)).toEqual([1, 2, 3]);
    expect(a.semTema).toEqual(["Eletrofisiologia básica"]);
    expect(b).toMatchObject({ nome: "Obstetrícia", especialidade: "Obstetrícia" });
    expect(b.topicos.map((t) => t.id)).toEqual([4, 5]);
  });
  it("sem títulos, agrupa por especialidade", () => {
    const r = extrairPlano("Asma no adulto\nSíncope\npré-natal", temas, esp);
    expect(r.map((s) => s.nome).sort()).toEqual(["Cardiologia", "Obstetrícia", "Pneumologia"]);
  });
});

describe("questões do tema no estudo", () => {
  it("tira e devolve questões de um tema sem afetar outros temas", async () => {
    const { bancoDeTeste } = await import("./banco-teste");
    const mt = await import("../src/db/materias");
    const db = bancoDeTeste();
    const cands = [
      { ref: "q1", caminho: "Cardiologia › Bradiarritmias" },
      { ref: "q1", caminho: "Cardiologia › Síncope" },
      { ref: "q2", caminho: "Cardiologia › Bradiarritmias" },
    ];
    await mt.definirNoEstudo(db, "Cardiologia › Bradiarritmias", ["q1"], false);
    expect(await mt.soAsDoEstudo(db, cands)).toEqual(cands.slice(1));
    await mt.definirNoEstudo(db, "Cardiologia › Bradiarritmias", ["q1"], true);
    expect(await mt.soAsDoEstudo(db, cands)).toEqual(cands);
    // Nome do tema em outra forma Unicode bate do mesmo jeito.
    await mt.definirNoEstudo(db, "Cardiologia › Síncope".normalize("NFD"), ["q1"], false);
    expect((await mt.soAsDoEstudo(db, cands)).map((c) => c.caminho)).not.toContain("Cardiologia › Síncope");
  });
});

describe("escolha de questões por semestre", () => {
  it("cada semestre e o treino guardam a sua escolha", async () => {
    const db = bancoDeTeste();
    const s1 = await repo.criarSemestre(db, "2027.1");
    const s2 = await repo.criarSemestre(db, "2027.2");
    const cands = [{ ref: "q1", caminho: "Cardiologia › Síncope" }, { ref: "q2", caminho: "Cardiologia › Síncope" }];
    await mt.definirNoEstudo(db, "Cardiologia › Síncope", ["q1"], false, s1);
    expect((await mt.soAsDoEstudo(db, cands, s1)).map((c) => c.ref)).toEqual(["q2"]);
    expect(await mt.soAsDoEstudo(db, cands, s2)).toEqual(cands);
    expect(await mt.soAsDoEstudo(db, cands, 0)).toEqual(cands);
    await repo.apagarSemestre(db, s1);
    expect((await mt.foraDoEstudo(db, s1)).size).toBe(0);
  });
});

describe("baralho de cada matéria", () => {
  it("cria um baralho por matéria do semestre, uma vez só, e os cards dele contam para a matéria", async () => {
    const { db, m } = await preparar();
    expect(await mt.garantirBaralhosDasMaterias(db)).toBe(1);
    const b = (await f.listarBaralhos(db)).find((x) => x.nome === "2027.1::Cardiologia")!;
    expect(b).toBeTruthy();
    expect(await mt.garantirBaralhosDasMaterias(db)).toBe(0);
    // Sub-baralho criado pelo usuário: os cards dele também entram na revisão da matéria.
    const sub = await f.criarSubbaralho(db, "2027.1::Cardiologia", "Arritmias");
    await f.criarCards(db, sub, { frente: "FA: anticoagular?", verso: "CHA2DS2-VASc" });
    expect((await mt.cardsDaMateria(db, m)).map((c) => c.frente)).toContain("FA: anticoagular?");
    // Apagado pelo usuário: não volta sozinho.
    await f.apagarRamo(db, "2027.1::Cardiologia");
    expect(await mt.garantirBaralhosDasMaterias(db)).toBe(0);
  });
});

describe("baralhos do semestre", () => {
  it("o modo semestre vê só o ramo do semestre e os baralhos das matérias dele", async () => {
    const { db } = await preparar();
    await mt.garantirBaralhosDasMaterias(db);
    const outro = await f.criarBaralho(db, "Residência::Cardio");
    const ids = await mt.baralhosDoSemestre(db, (await repo.obterSemestreAtual(db))!.id);
    const nomes = (await f.listarBaralhos(db)).filter((b) => ids.includes(b.id)).map((b) => b.nome);
    expect(nomes).toContain("2027.1::Cardiologia");
    expect(ids).not.toContain(outro);
  });
});
