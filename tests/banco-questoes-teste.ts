import BetterSqlite3 from "better-sqlite3";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "../src/db/tipos";

/** Banco de questões de mentira, com o mesmo esquema do questoes.sqlite. */
export function bancoQuestoes(): Db {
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

