import { beforeEach, describe, expect, it } from "vitest";
import * as repo from "../src/db/repo";
import type { Db } from "../src/db/tipos";
import { bancoDeTeste } from "./banco-teste";
import seed from "../src/db/topicos-seed.json";

let db: Db;
beforeEach(() => {
  db = bancoDeTeste();
});

const SEED_PEQUENO = [
  { especialidade: "Cardiologia", topicos: ["Síncope", "Valvopatias"] },
  { especialidade: "Pediatria", topicos: ["Asma"] },
];

describe("tópicos", () => {
  it("semeia só quando o banco está vazio", async () => {
    expect(await repo.semearTopicosSeVazio(db, SEED_PEQUENO)).toBe(true);
    expect(await repo.semearTopicosSeVazio(db, SEED_PEQUENO)).toBe(false);
    expect(await repo.listarTopicos(db)).toHaveLength(5);
    expect((await repo.listarEspecialidades(db)).map((t) => t.nome)).toEqual(["Cardiologia", "Pediatria"]);
  });

  it("a semente real tem as especialidades e não repete tópicos", async () => {
    await repo.semearTopicosSeVazio(db);
    const raizes = await repo.listarEspecialidades(db);
    expect(raizes.length).toBe(seed.length);
    expect(raizes.map((r) => r.nome)).toContain("Cardiologia");
  });

  it("monta a árvore em ordem alfabética", async () => {
    await repo.semearTopicosSeVazio(db, SEED_PEQUENO);
    const arvore = repo.montarArvore(await repo.listarTopicos(db));
    expect(arvore.map((n) => n.nome)).toEqual(["Cardiologia", "Pediatria"]);
    expect(arvore[0].filhos.map((n) => n.nome)).toEqual(["Síncope", "Valvopatias"]);
  });

  it("recusa nome vazio e nome repetido entre irmãos, mas aceita o mesmo nome em outro ramo", async () => {
    const cardio = await repo.criarTopico(db, "Cardiologia", null);
    const cirurgia = await repo.criarTopico(db, "Cirurgia", null);
    await expect(repo.criarTopico(db, "   ", cardio)).rejects.toThrow("Informe o nome");
    await repo.criarTopico(db, "Choque", cardio);
    await expect(repo.criarTopico(db, "choque", cardio)).rejects.toThrow("Já existe");
    await expect(repo.criarTopico(db, "Choque", cirurgia)).resolves.toBeGreaterThan(0);
    await expect(repo.criarTopico(db, "cardiologia", null)).rejects.toThrow("Já existe");
  });

  it("renomeia e apaga em cascata, contando o uso antes", async () => {
    const cardio = await repo.criarTopico(db, "Cardiologia", null);
    const ic = await repo.criarTopico(db, "IC", cardio);
    const sem = await repo.criarSemestre(db, "2026.2");
    const mat = await repo.criarMateria(db, sem, "Clínica", cardio);
    await repo.ligarTopico(db, mat, ic);
    await repo.renomearTopico(db, ic, "Insuficiência cardíaca");
    expect(await repo.usoDoTopico(db, cardio)).toBe(1);
    await repo.apagarTopico(db, cardio);
    expect(await repo.listarTopicos(db)).toHaveLength(0);
    expect(await repo.listarTopicosDaMateria(db, mat)).toHaveLength(0);
    const [m] = await repo.listarMaterias(db, sem);
    expect(m.especialidade_id).toBeNull();
  });

  it("busca sem acento e mostra o caminho", async () => {
    await repo.semearTopicosSeVazio(db, SEED_PEQUENO);
    const r = await repo.buscarTopicos(db, "sincope");
    expect(r.map((t) => t.caminho)).toEqual(["Cardiologia › Síncope"]);
  });
});

describe("semestres e matérias", () => {
  it("cria, lista do mais recente e valida datas", async () => {
    await repo.criarSemestre(db, "2026.1", "2026-02-01", "2026-06-30");
    await repo.criarSemestre(db, "2026.2", "2026-08-01", "2026-12-15");
    expect((await repo.listarSemestres(db)).map((s) => s.nome)).toEqual(["2026.2", "2026.1"]);
    await expect(repo.criarSemestre(db, "X", "2026-08-01", "2026-07-01")).rejects.toThrow("anterior");
  });

  it("liga tópicos com data da aula, sem duplicar, e conta por matéria", async () => {
    await repo.semearTopicosSeVazio(db, SEED_PEQUENO);
    const [cardio] = await repo.listarEspecialidades(db);
    const sem = await repo.criarSemestre(db, "2026.2");
    const mat = await repo.criarMateria(db, sem, "Cardiologia clínica", cardio.id);
    const [sincope] = await repo.buscarTopicos(db, "síncope");
    await repo.ligarTopico(db, mat, sincope.id, "2026-09-10");
    await repo.ligarTopico(db, mat, sincope.id); // de novo, sem data: mantém a data
    const lista = await repo.listarTopicosDaMateria(db, mat);
    expect(lista).toEqual([{ topico_id: sincope.id, nome: "Síncope", caminho: "Cardiologia › Síncope", data_aula: "2026-09-10" }]);
    expect((await repo.listarMaterias(db, sem))[0]).toMatchObject({ total_topicos: 1, especialidade_nome: "Cardiologia" });
    await repo.definirDataAula(db, mat, sincope.id, null);
    expect((await repo.listarTopicosDaMateria(db, mat))[0].data_aula).toBeNull();
    await repo.desligarTopico(db, mat, sincope.id);
    expect(await repo.listarTopicosDaMateria(db, mat)).toHaveLength(0);
  });

  it("cria tópico novo dentro da especialidade da matéria, ou reaproveita o existente", async () => {
    await repo.semearTopicosSeVazio(db, SEED_PEQUENO);
    const [cardio] = await repo.listarEspecialidades(db);
    const sem = await repo.criarSemestre(db, "2026.2");
    const mat = await repo.criarMateria(db, sem, "Cardio", cardio.id);
    const novo = await repo.criarTopicoNaMateria(db, mat, "Endocardite");
    const mesmo = await repo.criarTopicoNaMateria(db, mat, "síncope");
    const [sincope] = await repo.buscarTopicos(db, "Síncope");
    expect(mesmo).toBe(sincope.id);
    const t = (await repo.listarTopicos(db)).find((x) => x.id === novo)!;
    expect(t.pai_id).toBe(cardio.id);
    expect(await repo.listarTopicosDaMateria(db, mat)).toHaveLength(2);
  });

  it("apagar o semestre apaga matérias e ligações, mas não os tópicos", async () => {
    await repo.semearTopicosSeVazio(db, SEED_PEQUENO);
    const sem = await repo.criarSemestre(db, "2026.2");
    const mat = await repo.criarMateria(db, sem, "Pediatria", null);
    const [asma] = await repo.buscarTopicos(db, "asma");
    await repo.ligarTopico(db, mat, asma.id);
    await repo.apagarSemestre(db, sem);
    expect(await repo.listarSemestres(db)).toHaveLength(0);
    expect(await repo.listarTopicos(db)).toHaveLength(5);
  });
});

describe("semestre atual", () => {
  it("usa o mais recente até você escolher outro, inclusive um passado", async () => {
    expect(await repo.obterSemestreAtual(db)).toBeNull();
    const antigo = await repo.criarSemestre(db, "2026.1", "2026-02-01", "2026-06-30");
    const novo = await repo.criarSemestre(db, "2026.2", "2026-08-01", "2026-12-15");
    expect((await repo.obterSemestreAtual(db))!.id).toBe(novo);
    await repo.definirSemestreAtual(db, antigo);
    expect((await repo.obterSemestreAtual(db))!.id).toBe(antigo);
    await repo.criarSemestre(db, "2027.1", "2027-02-01");
    expect((await repo.obterSemestreAtual(db))!.id).toBe(antigo);
  });

  it("volta para o mais recente se o semestre atual for apagado", async () => {
    const a = await repo.criarSemestre(db, "2026.1", "2026-02-01");
    const b = await repo.criarSemestre(db, "2026.2", "2026-08-01");
    await repo.definirSemestreAtual(db, a);
    await repo.apagarSemestre(db, a);
    expect((await repo.obterSemestreAtual(db))!.id).toBe(b);
    await expect(repo.definirSemestreAtual(db, 999)).rejects.toThrow("não encontrado");
  });
});

describe("provas-alvo", () => {
  it("grava os cinco presets uma vez só, com as fontes", async () => {
    const db = bancoDeTeste();
    expect(await repo.semearProvas(db)).toBe(5);
    expect(await repo.semearProvas(db)).toBe(0);
    const provas = await repo.listarProvas(db);
    expect(provas.map((p) => p.nome)).toEqual(["ENAMED", "USP-SP", "USP-RP", "UNICAMP", "UNIFESP"]);
    expect(provas[2].perfil.bancasIrmas[0].sigla).toBe("UNESP");
    const [{ n }] = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM analises_incidencia");
    expect(n).toBe(6);
  });
  it("escolhe várias provas-alvo e volta ao sem preferência", async () => {
    const db = bancoDeTeste();
    await repo.semearProvas(db);
    expect(await repo.obterProvasAlvo(db)).toEqual([]);
    const [, uspsp, usprp] = await repo.listarProvas(db);
    await repo.alternarProvaAlvo(db, uspsp.id);
    await repo.alternarProvaAlvo(db, usprp.id);
    expect((await repo.obterProvasAlvo(db)).map((p) => p.chave)).toEqual(["usp-sp", "usp-rp"]);
    await repo.alternarProvaAlvo(db, uspsp.id);
    expect((await repo.obterProvasAlvo(db)).map((p) => p.chave)).toEqual(["usp-rp"]);
    await repo.definirProvasAlvo(db, []);
    expect(await repo.obterProvasAlvo(db)).toEqual([]);
    await expect(repo.definirProvasAlvo(db, [999])).rejects.toThrow("Prova não encontrada.");
  });
  it("sincroniza as provas-alvo entre os modos por padrão e separa quando desmarcado", async () => {
    const db = bancoDeTeste();
    await repo.semearProvas(db);
    const [enamed, uspsp, usprp] = await repo.listarProvas(db);
    const nomes = async (m?: repo.Modo) => (await repo.obterProvasAlvo(db, m)).map((p) => p.chave);
    // Sincronizadas (padrão): o que se escolhe num modo vale no outro.
    expect((await repo.obterAjustes(db)).provasAlvoSincronizadas).toBe(true);
    await repo.alternarProvaAlvo(db, uspsp.id, "semestre");
    expect(await nomes("treino")).toEqual(["usp-sp"]);
    // Ao separar, cada modo começa com a lista comum e muda sozinho.
    await repo.definirProvasSincronizadas(db, false, "semestre");
    expect(await nomes("semestre")).toEqual(["usp-sp"]);
    expect(await nomes("treino")).toEqual(["usp-sp"]);
    await repo.alternarProvaAlvo(db, enamed.id, "semestre");
    await repo.alternarProvaAlvo(db, usprp.id, "treino");
    expect(await nomes("semestre")).toEqual(["enamed", "usp-sp"]);
    expect(await nomes("treino")).toEqual(["usp-sp", "usp-rp"]);
    await repo.definirProvasAlvo(db, [], "treino");
    expect(await nomes("treino")).toEqual([]);
    expect(await nomes("semestre")).toEqual(["enamed", "usp-sp"]);
    // Ao sincronizar de novo, vale a lista do modo atual.
    await repo.definirProvasSincronizadas(db, true, "semestre");
    expect(await nomes("treino")).toEqual(["enamed", "usp-sp"]);
    expect(await nomes()).toEqual(["enamed", "usp-sp"]);
  });
  it("apagar um preset do usuário tira ele das provas-alvo de todos os modos", async () => {
    const db = bancoDeTeste();
    await repo.semearProvas(db);
    const [enamed] = await repo.listarProvas(db);
    const { id } = await repo.salvarProvaUsuario(db, { ...enamed.perfil, id: "minha", nome: "Minha" });
    await repo.definirProvasSincronizadas(db, false, "treino");
    await repo.definirProvasAlvo(db, [id, enamed.id], "semestre");
    await repo.definirProvasAlvo(db, [id], "treino");
    await repo.apagarProva(db, id);
    expect((await repo.obterProvasAlvo(db, "semestre")).map((p) => p.id)).toEqual([enamed.id]);
    expect(await repo.obterProvasAlvo(db, "treino")).toEqual([]);
  });
});

describe("ajustes", () => {
  it("por padrão prioriza as bancas-alvo no tema; dá para desligar", async () => {
    const db = bancoDeTeste();
    expect((await repo.obterAjustes(db)).usoBancasAlvo).toBe("priorizar");
    await repo.salvarAjustes(db, { usoBancasAlvo: "ignorar" });
    expect((await repo.obterAjustes(db)).usoBancasAlvo).toBe("ignorar");
  });

  it("converte as duas opções antigas de bancas-alvo na opção única", async () => {
    const casos: [Record<string, boolean>, string][] = [
      [{ priorizarBancasNoTema: false, soBancasAlvoNosTopicos: true }, "ignorar"],
      [{ priorizarBancasNoTema: true, soBancasAlvoNosTopicos: true }, "so"],
      [{ priorizarBancasNoTema: true, soBancasAlvoNosTopicos: false }, "priorizar"],
    ];
    for (const [antigo, esperado] of casos) {
      const db = bancoDeTeste();
      await db.execute("INSERT INTO config (chave, valor) VALUES ('ajustes', ?)", [JSON.stringify({ ...antigo, nome: "Ana" })]);
      const a = await repo.obterAjustes(db);
      expect(a.usoBancasAlvo).toBe(esperado);
      expect(a.nome).toBe("Ana");
      expect("priorizarBancasNoTema" in a).toBe(false);
    }
  });
});

describe("dias seguidos de uso", () => {
  it("conta os dias seguidos até hoje e zera quando pula um dia", async () => {
    const db = bancoDeTeste();
    expect(await repo.registrarUso(db, new Date(2026, 11, 5, 9))).toBe(1);
    expect(await repo.registrarUso(db, new Date(2026, 11, 6, 22))).toBe(2);
    expect(await repo.registrarUso(db, new Date(2026, 11, 6, 23))).toBe(2);   // mesmo dia
    expect(await repo.registrarUso(db, new Date(2026, 11, 7, 0, 30))).toBe(3);
    expect(await repo.registrarUso(db, new Date(2026, 11, 9, 8))).toBe(1);   // pulou o dia 8
  });
  it("saudação pela hora", () => {
    expect(repo.saudacao(new Date(2026, 0, 1, 8))).toBe("Bom dia");
    expect(repo.saudacao(new Date(2026, 0, 1, 14))).toBe("Boa tarde");
    expect(repo.saudacao(new Date(2026, 0, 1, 21))).toBe("Boa noite");
  });
});

describe("nomes em NFC", () => {
  it("converte nomes decompostos da semente antiga", async () => {
    const { bancoDeTeste } = await import("./banco-teste");
    const repo = await import("../src/db/repo");
    const db = bancoDeTeste();
    await db.execute("INSERT INTO topicos (nome, pai_id, origem) VALUES (?, NULL, 'semente')", ["Obstetrícia".normalize("NFD")]);
    expect(await repo.nomesEmNfc(db)).toBe(1);
    const [t] = await repo.listarTopicos(db);
    expect(t.nome).toBe("Obstetrícia".normalize("NFC"));
  });
});

describe("ajustes: tutoriais e links padrão do banco", () => {
  it("marca tutorial visto sem apagar os outros e usa os links do Drive quando em branco", async () => {
    const db = await bancoDeTeste();
    let a = await repo.obterAjustes(db);
    expect(a.tutoriais).toEqual({});
    expect(a.atualizarAppSozinho).toBe(true);
    expect((await repo.salvarAjustes(db, { atualizarAppSozinho: false })).atualizarAppSozinho).toBe(false);
    expect(a.bancoLinkArquivo).toBe(repo.LINK_BANCO_PADRAO);
    expect(a.bancoLinkVersao).toBe(repo.LINK_VERSAO_PADRAO);
    await repo.marcarTutorialVisto(db, "geral");
    a = await repo.marcarTutorialVisto(db, "treino");
    expect(a.tutoriais).toEqual({ geral: true, treino: true });
    await repo.salvarAjustes(db, { bancoLinkArquivo: "https://exemplo.com/b.sqlite", bancoLinkVersao: "" });
    a = await repo.obterAjustes(db);
    expect(a.bancoLinkArquivo).toBe("https://exemplo.com/b.sqlite");
    expect(a.bancoLinkVersao).toBe(repo.LINK_VERSAO_PADRAO);
  });
});
