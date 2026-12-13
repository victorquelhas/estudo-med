import BetterSqlite3 from "better-sqlite3";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as repo from "../src/db/repo";
import * as mt from "../src/db/materias";
import * as fc from "../src/db/flashcards";
import * as osler from "../src/db/osler";
import type { Db } from "../src/db/tipos";
import { bancoDeTeste } from "./banco-teste";
// @ts-expect-error módulo JS da ferramenta, sem tipos
import { caminhoDoBaralho, classificar, especialidadesDoCaminho, prepararModelo, segmentos } from "../ferramentas/osler/classificar.mjs";
// @ts-expect-error módulo JS da ferramenta, sem tipos
import { REGRAS, TEMAS_NOVOS } from "../ferramentas/osler/mapa-baralhos.mjs";

/** Banco de questões com o esquema real e um pedaço do Osler já montado. */
function bancoComOsler() {
  const s = new BetterSqlite3(":memory:");
  s.exec(readFileSync(join(__dirname, "..", "docs", "banco-questoes-schema.sql"), "utf8"));
  s.exec(`
    INSERT INTO materias (id, nome) VALUES (1, 'Cardiologia'), (2, 'Obstetricia'), (3, 'Pneumologia');
    INSERT INTO topicos (id, materia_id, nome) VALUES (1, 1, 'Síncope'), (2, 1, 'Valvopatias'), (3, 2, 'Pré-natal'), (4, 3, 'Asma');
    INSERT INTO questoes (id, enunciado, tipo) VALUES
      (1, 'Paciente com síncope vasovagal após ortostase, tilt test positivo.', 'multipla_escolha'),
      (2, 'Estenose aórtica com sopro sistólico ejetivo e angina, troca valvar.', 'multipla_escolha'),
      (3, 'Gestante no pré-natal, rastreio de sífilis e toxoplasmose no primeiro trimestre.', 'multipla_escolha'),
      (4, 'Crise de asma com sibilância, broncodilatador e corticoide inalatório.', 'multipla_escolha');
    INSERT INTO materias (id, nome) VALUES (4, 'Ginecologia');
    INSERT INTO questao_topicos (questao_id, topico_id) VALUES (1, 1), (2, 2), (3, 3), (4, 4);
    CREATE TABLE osler_notas (guid TEXT PRIMARY KEY, frente TEXT NOT NULL, verso TEXT NOT NULL DEFAULT '', lacuna INTEGER NOT NULL DEFAULT 0,
      tags TEXT NOT NULL DEFAULT '', baralho TEXT NOT NULL DEFAULT '', materia TEXT, topico_id INTEGER, confianca TEXT NOT NULL, margem REAL);
    CREATE TABLE osler_midia (nome TEXT PRIMARY KEY, mime TEXT NOT NULL, dados BLOB NOT NULL);
    INSERT INTO osler_notas VALUES
      ('g1', 'Causa mais comum de síncope?<img src="ecg.png">', 'Vasovagal', 0, '#Osler::Cardio::Sincope', 'Osler::Cardio', 'Cardiologia', 1, 'tag', NULL),
      ('g2', 'Estenose aórtica: tríade {{c1::angina}}, {{c2::síncope}} e dispneia', '', 1, '#Osler::Cardio::Valvopatias', 'Osler::Cardio', 'Cardiologia', 2, 'tag', NULL),
      ('g3', 'Card sem tema', 'Verso', 0, '', 'Osler', 'Cardiologia', NULL, 'sem_tema', NULL);
    INSERT INTO osler_midia VALUES ('ecg.png', 'image/png', X'89504E47');
  `);
  const db: Db = {
    async execute(sql, p = []) { const r = s.prepare(sql).run(...(p as unknown[])); return { rowsAffected: r.changes }; },
    async select<T>(sql: string, p: unknown[] = []) { return s.prepare(sql).all(...p) as T[]; },
  };
  return { s, db };
}

async function preparar() {
  const db = bancoDeTeste();
  await repo.semearTopicosSeVazio(db);
  const sem = await repo.criarSemestre(db, "2027.1");
  const [cardio] = (await repo.listarEspecialidades(db)).filter((e) => e.nome === "Cardiologia");
  const m = await repo.criarMateria(db, sem, "Cardiologia", cardio.id);
  const [sincope] = await repo.buscarTopicos(db, "Síncope");
  await repo.ligarTopico(db, m, sincope.id);
  return { db, sem, m, sincope };
}

describe("flashcards Osler", () => {
  it("no semestre, copia só os temas das matérias, ligados ao tema, com as imagens", async () => {
    const { db, sem, m, sincope } = await preparar();
    const { db: banco } = bancoComOsler();
    expect(await osler.notasOslerNoBanco(banco)).toBe(3);
    const imagens: string[] = [];
    await osler.definirOsler(db, sem, true);
    const r = await osler.copiarOsler(db, banco, { caminhos: await osler.caminhosDoSemestre(db, sem), guardarImagem: async (n) => { imagens.push(n); } });
    expect(r).toEqual({ notas: 1, cards: 1, imagens: 1, semImagens: 0 });
    expect(imagens).toEqual(["ecg.png"]);
    const [card] = await db.select<fc.Card>("SELECT * FROM cards");
    expect(card.topico_id).toBe(sincope.id);
    expect(card.tags).toContain(osler.TAG_OSLER);
    const [b] = await db.select<{ nome: string }>("SELECT nome FROM baralhos WHERE id = ?", [card.baralho_id]);
    expect(b.nome).toBe("Osler::Cardiologia::Síncope");
    // Aparece no semestre e na revisão da matéria.
    expect([...(await osler.aplicarFiltroOsler(db, sem, new Set()))!]).toEqual([card.baralho_id]);
    expect((await mt.cardsDaMateria(db, m)).map((c) => c.guid)).toEqual(["g1"]);
    // Desligar no semestre esconde (sem apagar).
    await osler.definirOsler(db, sem, false);
    expect(await mt.cardsDaMateria(db, m)).toEqual([]);
    expect([...(await osler.aplicarFiltroOsler(db, sem, new Set()))!]).toEqual([]);
    expect(await db.select("SELECT id FROM cards")).toHaveLength(1);
  });

  it("no treino, copia o baralho inteiro uma vez só e respeita a opção", async () => {
    const { db } = await preparar();
    const { db: banco } = bancoComOsler();
    await osler.definirOsler(db, "treino", true);
    const r = await osler.copiarOsler(db, banco, { caminhos: null });
    expect(r).toEqual({ notas: 3, cards: 4, imagens: 0, semImagens: 0 }); // a lacuna vira 2 cards
    expect(await osler.copiarOsler(db, banco, { caminhos: null })).toEqual({ notas: 0, cards: 0, imagens: 0, semImagens: 0 });
    const nomes = (await fc.listarBaralhos(db)).map((b) => b.nome);
    expect(nomes).toEqual(expect.arrayContaining(["Osler::Cardiologia::Síncope", "Osler::Cardiologia::Valvopatias", "Osler::Cardiologia::Outros"]));
    expect(await osler.aplicarFiltroOsler(db, "treino", null)).toBeNull(); // tudo visível
    await osler.definirOsler(db, "treino", false);
    const visiveis = await osler.aplicarFiltroOsler(db, "treino", null);
    const ids = await osler.baralhosOsler(db);
    expect(ids.length).toBe(3);
    expect(ids.some((id) => visiveis!.has(id))).toBe(false);
    // A revisão de "todos" no treino fica sem os cards Osler.
    expect(await fc.filaDeRevisao(db, [...visiveis!])).toEqual([]);
  });

  it("banco sem Osler: nada a copiar", async () => {
    const { db } = await preparar();
    const vazio: Db = { execute: async () => ({ rowsAffected: 0 }), select: async () => { throw new Error("no such table: osler_notas"); } };
    expect(await osler.notasOslerNoBanco(vazio)).toBe(0);
    expect(await osler.copiarOsler(db, vazio, { caminhos: null })).toEqual({ notas: 0, cards: 0, imagens: 0, semImagens: 0 });
  });

  it("nota com imagem que não está no banco espera as imagens", async () => {
    const { db } = await preparar();
    const { s, db: banco } = bancoComOsler();
    s.exec("DELETE FROM osler_midia");
    const r = await osler.copiarOsler(db, banco, { caminhos: null });
    expect(r).toMatchObject({ notas: 2, semImagens: 1 });
    s.exec("INSERT INTO osler_midia VALUES ('ecg.png', 'image/png', X'89504E47')");
    expect(await osler.copiarOsler(db, banco, { caminhos: null })).toMatchObject({ notas: 1, semImagens: 0 });
  });
});

describe("classificação do Osler nos temas das questões", () => {
  const { s } = bancoComOsler();
  const modelo = prepararModelo(s);

  it("lê o caminho do baralho sem a raiz", () => {
    expect(caminhoDoBaralho("薬 Medicina::Clínica Médica::Infectologia+::Úlceras Genitais::Sífilis")).toBe("clinica medica::infectologia::ulceras genitais::sifilis");
    expect(segmentos({ tags: "#Osler::02_Cardiologia::Valvopatias", baralho: "Osler 2026::Cardio" })).toEqual(["osler", "cardiologia", "valvopatias", "osler 2026", "cardio"]);
  });

  it("acha a especialidade no caminho; na Pediatria, ela vem primeiro", () => {
    expect(especialidadesDoCaminho("clinica medica::cardiologia::valvopatias")).toEqual(["Cardiologia"]);
    expect(especialidadesDoCaminho("pediatria::infectologia::doencas exantematicas")).toEqual(["Pediatria", "Infectologia"]);
    expect(especialidadesDoCaminho("ginecologia e obstetricia::obstetricia::pre-natal")).toEqual(["Obstetricia", "Ginecologia"]);
  });

  it("pelo nome do baralho, quando ele é o nome de um tema", () => {
    const c = classificar({ frente: "x", verso: "y", tags: "", baralho: "薬 Medicina::Clínica Médica::Cardiologia::Valvopatias::Estenose Aórtica" }, modelo);
    expect(c).toMatchObject({ topicoId: 2, confianca: "baralho" });
  });

  it("pelo texto, dentro da especialidade do caminho", () => {
    const c = classificar({ frente: "Tratamento da crise de {{c1::asma}}: broncodilatador inalatório", verso: "", tags: "", baralho: "薬 Medicina::Clínica Médica::Pneumologia::Exacerbações" }, modelo);
    expect(c).toMatchObject({ topicoId: 4, materia: "Pneumologia", confianca: "texto" });
  });

  it("pelo texto, sem pista no caminho", () => {
    const c = classificar({ frente: "Exames de rastreio no primeiro trimestre do pré-natal da gestante", verso: "sífilis, toxoplasmose", tags: "", baralho: "薬 Medicina::Multimídia+::Miscelânea" }, modelo);
    expect(c).toMatchObject({ topicoId: 3, confianca: "texto" });
  });

  it("as regras do mapa têm caminho e especialidade (montar-osler.mjs confere os temas no banco real)", () => {
    for (const [re, materia] of REGRAS) { expect(re).toBeInstanceOf(RegExp); expect(typeof materia).toBe("string"); }
    expect(Object.keys(TEMAS_NOVOS)).toEqual(expect.arrayContaining(["Anatomia", "Cirurgia"]));
  });
});

describe("temas novos da semente", () => {
  it("quem já tinha tópicos ganha os temas novos uma vez só", async () => {
    const db = bancoDeTeste();
    await repo.semearTopicosSeVazio(db, [{ especialidade: "Cardiologia", topicos: ["Síncope"] }]);
    await db.execute("UPDATE config SET valor = '1' WHERE chave = 'semente_versao'");
    const seed = [{ especialidade: "Cardiologia", topicos: ["Síncope", "Dislipidemia"] }, { especialidade: "Anatomia", topicos: ["Sistema Nervoso"] }];
    expect(await repo.acrescentarTemasNovos(db, seed)).toBe(3);
    expect(await repo.acrescentarTemasNovos(db, seed)).toBe(0);
    const nomes = (await db.select<{ nome: string }>("SELECT nome FROM topicos ORDER BY nome")).map((x) => x.nome);
    expect(nomes).toEqual(["Anatomia", "Cardiologia", "Dislipidemia", "Sistema Nervoso", "Síncope"]);
  });
});
