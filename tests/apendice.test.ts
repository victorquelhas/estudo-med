import { describe, expect, it } from "vitest";
import initSqlJs from "sql.js";
import { aplicarApendice, apendicesDoBanco, apendicesGuardados, apendicesInstalados, desinstalarApendice, guardarApendice, lerApendice, reaplicarApendices, removerApendice } from "../src/questoes/apendice";
import * as bq from "../src/db/questoes";
import { bancoQuestoes } from "./banco-questoes-teste";
import { bancoDeTeste } from "./banco-teste";

const SQL = await initSqlJs();

function arquivo() {
  const d = new SQL.Database();
  d.exec(`
    CREATE TABLE apendice_info (chave TEXT PRIMARY KEY, valor TEXT);
    INSERT INTO apendice_info VALUES ('nome', 'Inéditas (IA)'), ('versao', '2026-12-09'), ('descricao', 'teste');
    CREATE TABLE questoes (id INTEGER PRIMARY KEY, codigo_ext TEXT NOT NULL, enunciado TEXT, tipo TEXT, gabarito TEXT, banca TEXT, ano INTEGER, area TEXT, tem_imagem INTEGER, origem TEXT, revisada INTEGER);
    INSERT INTO questoes VALUES (46505, 'ia:46505', 'Estudo transversal sobre burnout em residentes…', 'multipla_escolha', 'C', NULL, NULL, 'Medicina Preventiva', 0, 'claude', 0);
    INSERT INTO questoes VALUES (46506, 'ia:46506', 'Paciente com síncope…', 'multipla_escolha', 'B', NULL, NULL, 'Clínica Médica', 0, 'claude', 0);
    CREATE TABLE alternativas (questao_id INTEGER, letra TEXT, texto TEXT);
    INSERT INTO alternativas VALUES (46505, 'A', 'coorte'), (46505, 'B', 'caso-controle'), (46505, 'C', 'transversal');
    CREATE TABLE questao_topicos (questao_id INTEGER, materia TEXT, topico TEXT, confianca TEXT);
    INSERT INTO questao_topicos VALUES (46505, 'Preventiva', 'Epidemiologia', 'claude');
    CREATE TABLE comentarios (questao_id INTEGER, autor TEXT, texto TEXT);
    INSERT INTO comentarios VALUES (46505, 'claude', 'Exposição e desfecho medidos ao mesmo tempo: transversal.');
    CREATE TABLE questao_sementes (questao_id INTEGER, semente_codigo TEXT, semente_id INTEGER);
    INSERT INTO questao_sementes VALUES (46505, '400001', 1);
  `);
  return d;
}

describe("comentários com fonte", () => {
  it("lê a fonte do comentário escrito por IA e cai para só o texto num banco antigo", async () => {
    const banco = bancoQuestoes();
    await banco.execute("INSERT INTO comentarios (questao_id, autor, texto, tipo, fonte_titulo, fonte_url, fonte_consultada) VALUES (1, 'claude', ?, 'ia_com_fonte', 'Nota Técnica 41/2024', 'https://exemplo.gov.br/nt.pdf', 0)",
      ["Dose única. Explicação escrita por Claude (IA)"]);
    const q = (await bq.obterQuestao(banco, 1))!;
    expect(q.comentarios).toEqual([{ texto: "Dose única. Explicação escrita por Claude (IA)", fonte: { titulo: "Nota Técnica 41/2024", url: "https://exemplo.gov.br/nt.pdf", consultada: false } }]);
    // Banco antigo, sem as colunas de fonte: a primeira consulta falha e ele lê só o texto.
    const antigo = { select: async (sql: string) => { if (sql.includes("fonte_url")) throw new Error("no such column: fonte_titulo"); return [{ texto: "Só o texto" }]; } };
    expect(await bq.lerComentarios(antigo as never, 1)).toEqual([{ texto: "Só o texto", fonte: null }]);
  });

  it("o apêndice leva a fonte junto", async () => {
    const d = arquivo();
    d.exec(`ALTER TABLE comentarios ADD COLUMN tipo TEXT; ALTER TABLE comentarios ADD COLUMN fonte_titulo TEXT; ALTER TABLE comentarios ADD COLUMN fonte_url TEXT; ALTER TABLE comentarios ADD COLUMN fonte_consultada INTEGER;
      UPDATE comentarios SET tipo = 'ia_com_fonte', fonte_titulo = 'Diretriz X', fonte_url = 'https://exemplo.org/x', fonte_consultada = 1;`);
    const banco = bancoQuestoes();
    await aplicarApendice(banco, lerApendice(d));
    const [c] = await bq.listarCandidatas(banco, { ineditas: "so" });
    expect((await bq.obterQuestao(banco, c.id))!.comentarios?.[0].fonte).toEqual({ titulo: "Diretriz X", url: "https://exemplo.org/x", consultada: true });
  });
});

describe("apêndice do banco de questões", () => {
  it("soma as questões ao banco sem duplicar, com tema, comentário e semente", async () => {
    const banco = bancoQuestoes();
    const a = lerApendice(arquivo());
    expect(a.questoes).toHaveLength(2);
    expect(await aplicarApendice(banco, a)).toEqual({ novas: 1, jaExistiam: 1 });
    // A segunda questão tem o mesmo enunciado da questão 1 do banco de teste: não duplica. Rodar de novo não muda nada.
    expect(await aplicarApendice(banco, a)).toEqual({ novas: 0, jaExistiam: 2 });
    const ineditas = await bq.listarCandidatas(banco, { ineditas: "so" });
    expect(ineditas.map((c) => c.ref)).toEqual(["ia:46505"]);
    expect(ineditas[0].caminho).toBe("Preventiva › Epidemiologia");
    // Fora do pool normal.
    expect((await bq.listarCandidatas(banco)).some((c) => c.ref.startsWith("ia:"))).toBe(false);
    const q = (await bq.obterQuestao(banco, ineditas[0].id))!;
    expect(bq.ehInedita(q)).toBe(true);
    expect(q.comentarios).toEqual([{ texto: "Exposição e desfecho medidos ao mesmo tempo: transversal.", fonte: null }]);
    expect((await bq.sementesDaQuestao(banco, q.id)).map((s) => s.id)).toEqual([1]);
    expect((await apendicesDoBanco(banco)).map((x) => x.nome)).toEqual(["Inéditas (IA)"]);
  });

  it("volta sozinho depois de o banco ser trocado por uma versão nova", async () => {
    const db = bancoDeTeste();
    const a = lerApendice(arquivo());
    await guardarApendice(db, a);
    const bancoNovo = bancoQuestoes();
    expect(await reaplicarApendices(db, bancoNovo)).toBe(1);
    expect(await reaplicarApendices(db, bancoNovo)).toBe(0);
  });

  it("remove só as questões que o apêndice trouxe, e ele não volta", async () => {
    const db = bancoDeTeste();
    const banco = bancoQuestoes();
    const antes = (await bq.listarCandidatas(banco)).length;
    const a = lerApendice(arquivo());
    await aplicarApendice(banco, a);
    await guardarApendice(db, a);
    expect(await removerApendice(db, banco, a.nome)).toBe(1);
    expect(await bq.listarCandidatas(banco, { ineditas: "so" })).toEqual([]);
    expect((await bq.listarCandidatas(banco)).length).toBe(antes);   // a questão 1, que já existia, fica
    expect(await apendicesDoBanco(banco)).toEqual([]);
    expect(await apendicesGuardados(db)).toEqual([]);
    expect(await reaplicarApendices(db, banco)).toBe(0);
  });
});

describe("apêndices instalados (lista dos Ajustes)", () => {
  it("lista os do banco e os guardados que o banco ainda não tem, e remove", async () => {
    const db = bancoDeTeste();
    const banco = bancoQuestoes();
    expect(await apendicesInstalados(db, banco)).toEqual([]);
    const a = lerApendice(arquivo());
    await aplicarApendice(banco, a);
    await guardarApendice(db, a);
    const lista = await apendicesInstalados(db, banco);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ nome: "Inéditas (IA)", versao: "2026-12-09", questoes: 2, noBanco: true });
    expect(lista[0].aplicadoEm).toBeTruthy();
    // Banco trocado (sem o apêndice ainda): continua na lista, marcado como fora do banco.
    expect(await apendicesInstalados(db, bancoQuestoes())).toMatchObject([{ nome: "Inéditas (IA)", noBanco: false, aplicadoEm: null }]);
    // Sem banco instalado: também aparece, e dá para remover.
    expect(await apendicesInstalados(db, null)).toHaveLength(1);
    expect(await desinstalarApendice(db, banco, a.nome)).toBe(1);
    expect(await apendicesInstalados(db, banco)).toEqual([]);
  });

  it("remove um apêndice guardado mesmo sem banco instalado", async () => {
    const db = bancoDeTeste();
    await guardarApendice(db, lerApendice(arquivo()));
    expect(await desinstalarApendice(db, null, "Inéditas (IA)")).toBe(0);
    expect(await apendicesInstalados(db, null)).toEqual([]);
  });
});
