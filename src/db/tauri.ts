import Database from "@tauri-apps/plugin-sql";
import type { Db } from "./tipos";

let conexao: Promise<Db> | null = null;

/** Abre (uma vez) o banco local. As migrações rodam no lado Rust, ao carregar. */
export function abrirBanco(): Promise<Db> {
  conexao ??= Database.load("sqlite:estudo.db").then((d) => ({
    execute: (sql, params) => d.execute(sql, params as unknown[]),
    select: (sql, params) => d.select(sql, params as unknown[]),
  }));
  return conexao;
}
