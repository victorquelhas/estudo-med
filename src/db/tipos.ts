/** Interface mínima de banco: a mesma no app (plugin SQL do Tauri) e nos testes (better-sqlite3). */
export interface Db {
  execute(sql: string, params?: unknown[]): Promise<{ rowsAffected: number; lastInsertId?: number }>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Topico {
  id: number;
  nome: string;
  pai_id: number | null;
  origem: "semente" | "usuario";
}

export interface Semestre {
  id: number;
  nome: string;
  inicio: string | null;
  fim: string | null;
}

export interface Materia {
  id: number;
  semestre_id: number;
  nome: string;
  especialidade_id: number | null;
  especialidade_nome: string | null;
  total_topicos: number;
}

export interface TopicoDaMateria {
  topico_id: number;
  nome: string;
  caminho: string;
  data_aula: string | null;
}

export interface NoTopico extends Topico {
  filhos: NoTopico[];
}
