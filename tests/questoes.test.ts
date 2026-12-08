import BetterSqlite3 from "better-sqlite3";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Db } from "../src/db/tipos";
import * as q from "../src/db/questoes";
import { bancoDeTeste } from "./banco-teste";

/** Banco de questões de mentira, com o mesmo esquema do questoes.sqlite. */
function bancoQuestoes(): Db {
  const s = new BetterSqlite3(":memory:");
  s.exec(readFileSync(join(__dirname, "..", "docs", "banco-questoes-schema.sql"), "utf8"));
  s.exec(`
    INSERT INTO materias (id, nome) VALUES (1, 'Cardiologia'), (2, 'Obstetricia');
    INSERT INTO topicos (id, materia_id, nome) VALUES (1, 1, 'Síncope'), (2, 1, 'Valvopatias'), (3, 2, 'Pré-natal');
    INSERT INTO questoes (id, codigo_ext, enunciado, tipo, gabarito, banca, ano, area) VALUES
      (1, '400001', 'Paciente com síncope…', 'multipla_escolha', 'B', 'USP RP', 2022, 'Clínica Médica'),
      (2, '400002', 'Estenose aórtica…', 'multipla_escolha', 'A', NULL, NULL, 'Clínica Médica'),
      (3, NULL, 'Gestante no pré-natal…', 'multipla_escolha', 'C', 'UNICAMP', 2021, 'Obstetrícia'),
      (4, '400004', 'Puericultura sem tópico', 'multipla_escolha', 'D', 'UNIFESP', 2020, 'Pediatria'),
      (5, '400005', 'Discursiva', 'discursiva', NULL, 'USP SP', 2019, 'Cirurgia');
    INSERT INTO alternativas VALUES (1,'A','a'),(1,'B','b'),(1,'C','c');
    INSERT INTO questao_topicos (questao_id, topico_id) VALUES (1, 1), (1, 2), (2, 2), (3, 3);
  `);
  return {
    async execute(sql, p = []) { const r = s.prepare(sql).run(...(p as unknown[])); return { rowsAffected: r.changes }; },
    async select<T>(sql: string, p: unknown[] = []) { return s.prepare(sql).all(...p) as T[]; },
  };
}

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
