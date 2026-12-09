// Confere o apêndice real contra uma cópia de um banco antigo (só roda onde os arquivos existem).
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import BetterSqlite3 from "better-sqlite3";
import initSqlJs from "sql.js";
import { aplicarApendice, lerApendice } from "../src/questoes/apendice";
import * as bq from "../src/db/questoes";
import type { Db } from "../src/db/tipos";

const BANCO = process.env.BANCO_ANTIGO ?? "/tmp/banco-antigo.sqlite";
const APENDICE = process.env.APENDICE ?? "/mnt/project-files/banco-questoes/apendices/ineditas-ia-2026-12-09-v2.sqlite";

describe.skipIf(!existsSync(BANCO) || !existsSync(APENDICE))("apêndice real num banco antigo", () => {
  it("soma as 100 inéditas", async () => {
    const s = new BetterSqlite3(BANCO);
    const banco: Db = {
      async execute(sql, p = []) { const r = s.prepare(sql).run(...(p as unknown[])); return { rowsAffected: r.changes, lastInsertId: Number(r.lastInsertRowid) }; },
      async select<T>(sql: string, p: unknown[] = []) { return s.prepare(sql).all(...p) as T[]; },
    } as Db;
    const antes = (await bq.listarCandidatas(banco)).length;
    const SQL = await initSqlJs();
    const r = await aplicarApendice(banco, lerApendice(new SQL.Database(readFileSync(APENDICE))));
    expect(r.novas + r.jaExistiam).toBe(100);
    const ineditas = await bq.listarCandidatas(banco, { ineditas: "so" });
    console.log(r, "inéditas no pool:", ineditas.length, "temas:", new Set(ineditas.map((c) => c.caminho)).size);
    expect((await bq.listarCandidatas(banco)).length).toBe(antes);
    expect((await bq.sementesDaQuestao(banco, ineditas[0].id)).length).toBeGreaterThan(0);
  }, 120000);
});
