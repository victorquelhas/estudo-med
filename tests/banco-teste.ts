import BetterSqlite3 from "better-sqlite3";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "../src/db/tipos";

/** Banco em memória com as mesmas migrações do app. */
export function bancoDeTeste(): Db {
  const sqlite = new BetterSqlite3(":memory:");
  sqlite.pragma("foreign_keys = ON");
  for (const m of ["0001_semestre_topicos.sql", "0002_provas_alvo.sql", "0003_tentativas.sql", "0004_flashcards.sql", "0005_materia_ajustes.sql", "0006_tema_questoes.sql", "0007_biblioteca.sql", "0008_escopo_estudo.sql", "0009_horarios.sql", "0010_reportes.sql", "0011_revisao_questoes.sql", "0012_curriculo.sql", "0013_videoaulas.sql"]) {
    sqlite.exec(readFileSync(join(__dirname, "..", "src-tauri", "migrations", m), "utf8"));
  }
  return {
    async execute(sql, params = []) {
      const r = sqlite.prepare(sql).run(...(params as unknown[]));
      return { rowsAffected: r.changes, lastInsertId: Number(r.lastInsertRowid) };
    },
    async select<T>(sql: string, params: unknown[] = []) {
      return sqlite.prepare(sql).all(...params) as T[];
    },
  };
}
