import type { Db } from "./tipos";
import { buscarTopicos, normalizar } from "./repo";
import { listarMateriais } from "./biblioteca";
import { especialidadeNoApp, temaNoApp } from "./questoes";
import { textoPuro } from "../flashcards/html";

export interface ResultadoBusca {
  materias: { id: number; nome: string; semestre: string }[];
  temas: { id: number; caminho: string; especialidade: string; topico: string }[];
  questoes: { id: number; trecho: string; banca: string | null; ano: number | null; tema: string | null }[];
  cards: { guid: string; baralhoId: number; baralho: string; frente: string; verso: string }[];
  materiais: { id: number; titulo: string; tipo: string }[];
}

/** Palavras da busca (2+ letras), sem acento e em minúsculas. */
export const palavrasDaBusca = (termo: string) => normalizar(termo).split(/\s+/).filter((w) => w.length >= 2);

/** Trecho do texto em volta da primeira palavra encontrada, sem cortar palavra no meio quando dá. */
export function trechoEmVolta(texto: string, palavras: string[], tamanho = 140): string {
  const limpo = texto.replace(/\s+/g, " ").trim();
  if (limpo.length <= tamanho) return limpo;
  const norm = normalizar(limpo);
  const pos = Math.max(0, ...palavras.map((w) => norm.indexOf(w)).filter((p) => p >= 0).slice(0, 1));
  let ini = Math.max(0, pos - Math.floor(tamanho / 3));
  if (ini > 0) { const esp = limpo.indexOf(" ", ini); if (esp > 0 && esp < pos) ini = esp + 1; }
  const fim = Math.min(limpo.length, ini + tamanho);
  return `${ini > 0 ? "…" : ""}${limpo.slice(ini, fim).trim()}${fim < limpo.length ? "…" : ""}`;
}

// SQLite: LIKE ignora maiúsculas só no ASCII e não ignora acento. Por isso as letras que podem ter
// acento (vogais, e o c antes de a/o/u, que pode ser ç) viram "_" (qualquer caractere):
// "sincope" casa com "síncope". O filtro final, em JS, confere sem acento.
export const likeDe = (w: string) => `%${w.replace(/[%_\\]/g, (c) => `\\${c}`).replace(/c(?=[aou])/g, "_").replace(/[aeiou]/g, "_")}%`;

/** Busca em tudo: matérias, temas, questões do banco, cards e materiais da biblioteca. */
export async function buscarTudo(db: Db, banco: Db | null, termo: string, limite = 6): Promise<ResultadoBusca> {
  const palavras = palavrasDaBusca(termo);
  const vazio: ResultadoBusca = { materias: [], temas: [], questoes: [], cards: [], materiais: [] };
  if (!palavras.length) return vazio;
  const contem = (t: string) => { const n = normalizar(t); return palavras.every((w) => n.includes(w)); };

  const [materias, temas, materiais, cards, questoes] = await Promise.all([
    db.select<{ id: number; nome: string; semestre: string }>(
      "SELECT m.id, m.nome, s.nome AS semestre FROM materias m JOIN semestres s ON s.id = m.semestre_id ORDER BY s.id DESC, m.nome"),
    buscarTopicos(db, "", 100000),
    listarMateriais(db, { termo }),
    (async () => {
      // Pré-filtra no SQL pela palavra mais longa e confere o resto aqui.
      const chave = [...palavras].sort((a, b) => b.length - a.length)[0];
      const linhas = await db.select<{ guid: string; baralho_id: number; baralho: string; frente: string; verso: string }>(
        `SELECT c.guid, c.baralho_id, b.nome AS baralho, c.frente, c.verso FROM cards c JOIN baralhos b ON b.id = c.baralho_id
          WHERE c.ord = (SELECT MIN(ord) FROM cards x WHERE x.guid = c.guid)
            AND (c.frente LIKE ? ESCAPE '\\' OR c.verso LIKE ? ESCAPE '\\')
          LIMIT 400`, [likeDe(chave), likeDe(chave)]);
      return linhas.filter((l) => contem(`${textoPuro(l.frente)} ${textoPuro(l.verso)}`)).slice(0, limite);
    })(),
    banco ? buscarQuestoes(banco, termo, limite) : Promise.resolve([]),
  ]);

  return {
    materias: materias.filter((m) => contem(m.nome)).slice(0, limite),
    temas: temas.filter((t) => contem(t.caminho)).slice(0, limite).map((t) => {
      const [especialidade, ...resto] = t.caminho.split(" › ");
      return { id: t.id, caminho: t.caminho, especialidade, topico: resto.join(" › ") };
    }),
    questoes,
    cards: cards.map((c) => ({ guid: c.guid, baralhoId: c.baralho_id, baralho: c.baralho, frente: trechoEmVolta(textoPuro(c.frente), palavras, 110), verso: trechoEmVolta(textoPuro(c.verso), palavras, 80) })),
    materiais: materiais.slice(0, limite).map((m) => ({ id: m.id, titulo: m.titulo, tipo: m.tipo })),
  };
}

/**
 * Questões do banco cujo enunciado (ou código, banca e ano) tem todas as palavras.
 * Número sozinho (ex.: "2023") também acha pelo ano.
 */
export async function buscarQuestoes(banco: Db, termo: string, limite = 6) {
  const palavras = palavrasDaBusca(termo);
  if (!palavras.length) return [];
  const conds = palavras.map(() => "texto LIKE ? ESCAPE '\\'");
  const params = palavras.map(likeDe);
  // Primeiro só o texto (rápido); o filtro sem acento é feito aqui; depois o tema das que ficaram.
  const linhas = await banco.select<{ id: number; enunciado: string; banca: string | null; ano: number | null }>(
    `SELECT id, enunciado, banca, ano
       FROM (SELECT id, enunciado, banca, ano, enunciado || ' ' || IFNULL(banca,'') || ' ' || IFNULL(ano,'') || ' ' || IFNULL(codigo_ext,'') AS texto FROM questoes)
      WHERE ${conds.join(" AND ")}
      ORDER BY ano DESC, id DESC
      LIMIT 1500`, params);
  const achadas = linhas
    .filter((l) => { const n = normalizar(`${l.enunciado} ${l.banca ?? ""} ${l.ano ?? ""}`); return palavras.every((w) => n.includes(w)); })
    .slice(0, limite);
  const temas = new Map<number, { materia: string; topico: string | null }>();
  for (const l of achadas) {
    const [t] = await banco.select<{ materia: string; topico: string | null }>(
      "SELECT m.nome AS materia, t.nome AS topico FROM questao_topicos qt JOIN topicos t ON t.id = qt.topico_id JOIN materias m ON m.id = t.materia_id WHERE qt.questao_id = ? LIMIT 1", [l.id]);
    if (t) temas.set(l.id, t);
  }
  return achadas
    .map((l) => ({ ...l, materia: temas.get(l.id)?.materia ?? null, topico: temas.get(l.id)?.topico ?? null }))
    .map((l) => ({
      id: l.id, banca: l.banca, ano: l.ano,
      tema: l.materia ? `${especialidadeNoApp(l.materia)}${l.topico ? ` › ${temaNoApp(l.topico)}` : ""}` : null,
      trecho: trechoEmVolta(l.enunciado, palavras),
    }));
}
