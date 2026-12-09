import type { Db } from "./tipos";
import { normalizar } from "./repo";

export type TipoMaterial = "arquivo" | "resumo" | "link";
export interface Material {
  id: number;
  titulo: string;
  tipo: TipoMaterial;
  arquivo: string | null;
  nome_original: string | null;
  tamanho: number | null;
  url: string | null;
  conteudo: string | null;
  criado_em: string;
  atualizado_em: string;
  /** Caminhos "Especialidade › Tópico" dos temas ligados. */
  temas: { id: number; caminho: string }[];
  materias: { id: number; nome: string }[];
}

async function idInserido(db: Db, r: { lastInsertId?: number }): Promise<number> {
  if (r.lastInsertId) return r.lastInsertId;
  const [{ id }] = await db.select<{ id: number }>("SELECT last_insert_rowid() AS id");
  return id;
}

export async function criarMaterial(db: Db, m: { titulo: string; tipo: TipoMaterial; arquivo?: string | null; nome_original?: string | null; tamanho?: number | null; url?: string | null; conteudo?: string | null; texto?: string | null }): Promise<number> {
  const titulo = m.titulo.trim();
  if (!titulo) throw new Error("Dê um título ao material.");
  if (m.tipo === "link" && !/^https?:\/\//i.test(m.url ?? "")) throw new Error("O link precisa começar com http:// ou https://.");
  const r = await db.execute(
    "INSERT INTO materiais (titulo, tipo, arquivo, nome_original, tamanho, url, conteudo, texto) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [titulo, m.tipo, m.arquivo ?? null, m.nome_original ?? null, m.tamanho ?? null, m.url ?? null, m.conteudo ?? null, m.texto ?? null],
  );
  return idInserido(db, r);
}

export async function editarMaterial(db: Db, id: number, m: { titulo?: string; conteudo?: string; url?: string; texto?: string }): Promise<void> {
  const [atual] = await db.select<{ titulo: string; conteudo: string | null; url: string | null; texto: string | null }>("SELECT titulo, conteudo, url, texto FROM materiais WHERE id = ?", [id]);
  if (!atual) throw new Error("Material não encontrado.");
  const titulo = (m.titulo ?? atual.titulo).trim();
  if (!titulo) throw new Error("Dê um título ao material.");
  await db.execute("UPDATE materiais SET titulo = ?, conteudo = ?, url = ?, texto = ?, atualizado_em = datetime('now') WHERE id = ?",
    [titulo, m.conteudo ?? atual.conteudo, m.url ?? atual.url, m.texto ?? atual.texto, id]);
}

/** Apaga o registro; devolve o nome do arquivo para o app apagar da pasta (ou null). */
export async function apagarMaterial(db: Db, id: number): Promise<string | null> {
  const [m] = await db.select<{ arquivo: string | null }>("SELECT arquivo FROM materiais WHERE id = ?", [id]);
  await db.execute("DELETE FROM materiais WHERE id = ?", [id]);
  return m?.arquivo ?? null;
}

export async function ligarTema(db: Db, materialId: number, topicoId: number, ligar = true): Promise<void> {
  if (ligar) await db.execute("INSERT INTO material_topicos (material_id, topico_id) VALUES (?, ?) ON CONFLICT DO NOTHING", [materialId, topicoId]);
  else await db.execute("DELETE FROM material_topicos WHERE material_id = ? AND topico_id = ?", [materialId, topicoId]);
}

export async function ligarMateria(db: Db, materialId: number, materiaId: number, ligar = true): Promise<void> {
  if (ligar) await db.execute("INSERT INTO material_materias (material_id, materia_id) VALUES (?, ?) ON CONFLICT DO NOTHING", [materialId, materiaId]);
  else await db.execute("DELETE FROM material_materias WHERE material_id = ? AND materia_id = ?", [materialId, materiaId]);
}

export interface FiltroMateriais { termo?: string; tipo?: TipoMaterial | null; topicoIds?: number[]; materiaId?: number | null; semMateria?: boolean }

/**
 * Lista materiais, mais recentes primeiro. A busca olha título, resumo e texto dos PDFs, sem ligar
 * para acento. Com matéria: os ligados à matéria e os ligados a algum tema dela.
 */
export async function listarMateriais(db: Db, f: FiltroMateriais = {}): Promise<Material[]> {
  const onde: string[] = [];
  const p: unknown[] = [];
  if (f.tipo) { onde.push("m.tipo = ?"); p.push(f.tipo); }
  if (f.topicoIds?.length) { onde.push(`m.id IN (SELECT material_id FROM material_topicos WHERE topico_id IN (${f.topicoIds.map(() => "?").join(",")}))`); p.push(...f.topicoIds); }
  if (f.materiaId) {
    onde.push(`(m.id IN (SELECT material_id FROM material_materias WHERE materia_id = ?)
      OR m.id IN (SELECT mt.material_id FROM material_topicos mt JOIN materia_topicos x ON x.topico_id = mt.topico_id WHERE x.materia_id = ?))`);
    p.push(f.materiaId, f.materiaId);
  }
  if (f.semMateria) onde.push("m.id NOT IN (SELECT material_id FROM material_materias)");
  const linhas = await db.select<Omit<Material, "temas" | "materias"> & { texto: string | null }>(
    `SELECT m.* FROM materiais m ${onde.length ? `WHERE ${onde.join(" AND ")}` : ""} ORDER BY m.atualizado_em DESC, m.id DESC`, p);
  const palavras = normalizar(f.termo ?? "").split(/\s+/).filter((w) => w.length >= 2);
  const filtradas = palavras.length
    ? linhas.filter((l) => { const t = normalizar(`${l.titulo} ${l.nome_original ?? ""} ${l.conteudo ?? ""} ${l.texto ?? ""} ${l.url ?? ""}`); return palavras.every((w) => t.includes(w)); })
    : linhas;
  if (!filtradas.length) return [];
  const ids = filtradas.map((l) => l.id);
  const qs = ids.map(() => "?").join(",");
  const temas = await db.select<{ material_id: number; id: number; nome: string; pai: string | null }>(
    `SELECT mt.material_id, t.id, t.nome, p.nome AS pai FROM material_topicos mt JOIN topicos t ON t.id = mt.topico_id LEFT JOIN topicos p ON p.id = t.pai_id WHERE mt.material_id IN (${qs})`, ids);
  const mats = await db.select<{ material_id: number; id: number; nome: string }>(
    `SELECT mm.material_id, m.id, m.nome FROM material_materias mm JOIN materias m ON m.id = mm.materia_id WHERE mm.material_id IN (${qs})`, ids);
  return filtradas.map(({ texto: _t, ...l }) => ({
    ...l,
    temas: temas.filter((t) => t.material_id === l.id).map((t) => ({ id: t.id, caminho: t.pai ? `${t.pai} › ${t.nome}` : t.nome })),
    materias: mats.filter((m) => m.material_id === l.id).map((m) => ({ id: m.id, nome: m.nome })),
  }));
}

export async function obterMaterial(db: Db, id: number): Promise<Material | null> {
  const todos = await listarMateriais(db);
  return todos.find((m) => m.id === id) ?? null;
}

/** Título a partir do nome do arquivo ("Aula 3 - IC.pdf" → "Aula 3 - IC"). */
export const tituloDoArquivo = (nome: string) => nome.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_]+/g, " ").trim() || nome;
