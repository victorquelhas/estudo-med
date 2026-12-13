import { createEmptyCard } from "ts-fsrs";
import type { Db } from "./tipos";
import { numerosDasLacunas } from "../flashcards/lacuna";
import { criarBaralho } from "./flashcards";
import { caminhoNoApp, especialidadeNoApp, temaNoApp } from "./questoes";
import { listarMaterias, listarTopicosDaMateria, normalizar } from "./repo";

/**
 * Flashcards Osler pré-feitos. O baralho vem dentro do banco de questões (tabela osler_notas,
 * montada por ferramentas/osler/montar-osler.mjs), já classificado nos temas das questões.
 * Quando o usuário marca "usar flashcards Osler", as notas são copiadas para os cards do app,
 * em baralhos "Osler::Especialidade::Tema", ligadas ao tema (topico_id). Desmarcar só esconde:
 * o progresso fica guardado para quando voltar a marcar.
 */

export const RAIZ_OSLER = "Osler";
/** Marca dos cards que vieram do Osler (na coluna tags). */
export const TAG_OSLER = "estudo-med::osler";

export type EscopoOsler = "treino" | number; // número = id do semestre

const chave = (e: EscopoOsler) => (e === "treino" ? "osler_treino" : `osler_semestre_${e}`);

export async function oslerLigado(db: Db, escopo: EscopoOsler): Promise<boolean> {
  const [c] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = ?", [chave(escopo)]);
  return c?.valor === "1";
}

export async function definirOsler(db: Db, escopo: EscopoOsler, ligado: boolean): Promise<void> {
  await db.execute("INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", [chave(escopo), ligado ? "1" : "0"]);
}

/** Quantas notas Osler o banco de questões traz (0 se o banco ainda não tem o Osler). */
export async function notasOslerNoBanco(banco: Db): Promise<number> {
  try {
    const [r] = await banco.select<{ n: number }>("SELECT COUNT(*) AS n FROM osler_notas");
    return r?.n ?? 0;
  } catch {
    return 0;
  }
}

const ehRamoOsler = (nome: string) => {
  const n = nome.split("::")[0].trim().toLowerCase();
  return n === RAIZ_OSLER.toLowerCase();
};

/** Ids dos baralhos do ramo Osler. */
export async function baralhosOsler(db: Db): Promise<number[]> {
  return (await db.select<{ id: number; nome: string }>("SELECT id, nome FROM baralhos")).filter((b) => ehRamoOsler(b.nome)).map((b) => b.id);
}

/** Temas (ids de tópico do app) das matérias de um semestre. */
export async function temasDoSemestre(db: Db, semestreId: number): Promise<number[]> {
  const ids = new Set<number>();
  for (const m of await listarMaterias(db, semestreId))
    for (const t of await listarTopicosDaMateria(db, m.id)) if (t.caminho.includes(" › ")) ids.add(t.topico_id);
  return [...ids];
}

/**
 * Baralhos Osler que o modo mostra. Treino: todos, se ligado. Semestre: só os que têm cards
 * dos temas das matérias do semestre, se ligado.
 */
export async function baralhosOslerVisiveis(db: Db, escopo: EscopoOsler): Promise<number[]> {
  if (!(await oslerLigado(db, escopo))) return [];
  const todos = await baralhosOsler(db);
  if (escopo === "treino" || !todos.length) return todos;
  const temas = await temasDoSemestre(db, escopo);
  if (!temas.length) return [];
  const linhas = await db.select<{ id: number }>(
    `SELECT DISTINCT baralho_id AS id FROM cards WHERE topico_id IN (${temas.map(() => "?").join(",")}) AND baralho_id IN (${todos.map(() => "?").join(",")})`,
    [...temas, ...todos],
  );
  return linhas.map((l) => l.id);
}

/**
 * Filtro de baralhos de um modo: tira os baralhos Osler que o modo não mostra.
 * `base` é o conjunto do modo sem o Osler (null = todos os baralhos).
 */
export async function aplicarFiltroOsler(db: Db, escopo: EscopoOsler, base: Set<number> | null): Promise<Set<number> | null> {
  const osler = await baralhosOsler(db);
  const visiveis = new Set(await baralhosOslerVisiveis(db, escopo));
  if (base === null) {
    if (osler.every((id) => visiveis.has(id))) return null;
    const todos = await db.select<{ id: number }>("SELECT id FROM baralhos");
    return new Set(todos.map((b) => b.id).filter((id) => !osler.includes(id) || visiveis.has(id)));
  }
  const r = new Set([...base].filter((id) => !osler.includes(id)));
  for (const id of visiveis) r.add(id);
  return r;
}

/** Guids das notas Osler que um modo esconde (para as revisões por matéria e os contadores). */
export async function guidsOslerOcultos(db: Db, escopo: EscopoOsler): Promise<Set<string>> {
  const osler = await baralhosOsler(db);
  if (!osler.length) return new Set();
  const visiveis = new Set(await baralhosOslerVisiveis(db, escopo));
  const ocultos = osler.filter((id) => !visiveis.has(id));
  if (!ocultos.length) return new Set();
  const l = await db.select<{ guid: string }>(`SELECT DISTINCT guid FROM cards WHERE baralho_id IN (${ocultos.map(() => "?").join(",")})`, ocultos);
  return new Set(l.map((x) => x.guid));
}

interface NotaOsler { guid: string; frente: string; verso: string; lacuna: number; tags: string; materia: string | null; topico: string | null }

/** Mapa "especialidade|tema" (sem acento) → id do tópico no app. */
async function topicosDoApp(db: Db): Promise<Map<string, number>> {
  const l = await db.select<{ id: number; nome: string; pai: string }>("SELECT t.id, t.nome, p.nome AS pai FROM topicos t JOIN topicos p ON p.id = t.pai_id WHERE p.pai_id IS NULL");
  return new Map(l.map((x) => [`${normalizar(x.pai)}|${normalizar(x.nome)}`, x.id]));
}

export interface ResultadoOsler {
  notas: number; cards: number; imagens: number;
  /** Notas que ficaram de fora porque as imagens delas ainda não estão no banco. */
  semImagens: number;
}

/**
 * Copia para o app as notas Osler dos temas pedidos (caminhos "Especialidade › Tema" do app;
 * null = o baralho inteiro). Notas já copiadas são puladas, então pode rodar de novo à vontade.
 * `guardarImagem` grava uma imagem na pasta de mídia (no app, a função do Tauri).
 */
export async function copiarOsler(
  db: Db, banco: Db,
  opcoes: { caminhos: string[] | null; guardarImagem?: (nome: string, bytes: Uint8Array) => Promise<unknown>; aoAvancar?: (feitas: number, total: number) => void; agora?: Date },
): Promise<ResultadoOsler> {
  const agora = opcoes.agora ?? new Date();
  const r: ResultadoOsler = { notas: 0, cards: 0, imagens: 0, semImagens: 0 };
  if (!(await notasOslerNoBanco(banco))) return r;
  const todas = await banco.select<NotaOsler>(
    `SELECT o.guid, o.frente, o.verso, o.lacuna, o.tags, COALESCE(m.nome, o.materia) AS materia, t.nome AS topico
       FROM osler_notas o LEFT JOIN topicos t ON t.id = o.topico_id LEFT JOIN materias m ON m.id = t.materia_id`,
  );
  const alvo = opcoes.caminhos && new Set(opcoes.caminhos.map((c) => normalizar(c)));
  const caminhoDe = (n: NotaOsler) => (n.materia && n.topico ? caminhoNoApp(n.materia, n.topico) : null);
  const ja = new Set((await db.select<{ guid: string }>("SELECT DISTINCT guid FROM cards")).map((x) => x.guid));
  // Nota com imagem só entra quando as imagens dela estão no banco (o Osler pode vir sem mídia):
  // um card com "[imagem não encontrada]" atrapalha mais do que ajuda.
  let midias = new Set<string>();
  try { midias = new Set((await banco.select<{ nome: string }>("SELECT nome FROM osler_midia")).map((x) => x.nome)); } catch { /* banco sem a tabela */ }
  const imagensDe = (n: NotaOsler) => [...`${n.frente} ${n.verso}`.matchAll(/<img[^>]*src=["']?([^"'>]+)["']?/gi)].map((m) => m[1]).filter((x) => !/^(https?:|data:)/i.test(x)).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  const completa = (n: NotaOsler) => imagensDe(n).every((x) => midias.has(x));
  const doAlvo = todas.filter((n) => !ja.has(n.guid) && (!alvo || (caminhoDe(n) !== null && alvo.has(normalizar(caminhoDe(n)!)))));
  const notas = doAlvo.filter(completa);
  r.semImagens = doAlvo.length - notas.length;
  if (!notas.length) return r;

  const topicos = await topicosDoApp(db);
  const baralhos = new Map<string, number>();
  const baralhoDe = async (n: NotaOsler) => {
    const esp = n.materia ? especialidadeNoApp(n.materia) : "Outros";
    const nome = [RAIZ_OSLER, esp, n.topico ?? "Outros"].map((p) => p.replace(/::/g, " ")).join("::");
    let id = baralhos.get(nome);
    if (id === undefined) { id = await criarBaralho(db, nome, "anki"); baralhos.set(nome, id); }
    return id;
  };

  const vazio = createEmptyCard(agora);
  const fsrs = JSON.stringify(vazio), vence = vazio.due.toISOString();
  const imagens = new Set<string>();
  const LOTE = 60;
  for (let i = 0; i < notas.length; i += LOTE) {
    const valores: unknown[] = [];
    const linhas: string[] = [];
    for (const n of notas.slice(i, i + LOTE)) {
      const lacunas = n.lacuna ? numerosDasLacunas(n.frente) : [];
      if (n.lacuna && !lacunas.length) continue;
      const verso = n.verso || (n.lacuna ? "" : "—");
      const topicoId = n.materia && n.topico ? topicos.get(`${normalizar(especialidadeNoApp(n.materia))}|${normalizar(temaNoApp(n.topico))}`) ?? null : null;
      const b = await baralhoDe(n);
      const tags = `${TAG_OSLER} ${n.tags}`.trim();
      for (const ord of n.lacuna ? lacunas.map((x) => x - 1) : [0]) {
        linhas.push("(?, ?, ?, ?, ?, ?, ?, 'anki', ?, ?, ?)");
        valores.push(b, n.guid, ord, n.lacuna ? "lacuna" : "basico", n.frente, verso, topicoId, tags, vence, fsrs);
      }
      r.notas++;
      for (const x of imagensDe(n)) imagens.add(x);
    }
    if (linhas.length) {
      const x = await db.execute(
        `INSERT INTO cards (baralho_id, guid, ord, tipo, frente, verso, topico_id, origem, tags, vence_em, fsrs) VALUES ${linhas.join(",")} ON CONFLICT (guid, ord) DO NOTHING`,
        valores,
      );
      r.cards += x.rowsAffected;
    }
    opcoes.aoAvancar?.(Math.min(i + LOTE, notas.length), notas.length);
  }

  if (opcoes.guardarImagem && imagens.size) {
    const nomes = [...imagens];
    for (let i = 0; i < nomes.length; i += 50) {
      const parte = nomes.slice(i, i + 50);
      let linhas: { nome: string; dados: Uint8Array | number[] }[] = [];
      try { linhas = await banco.select(`SELECT nome, dados FROM osler_midia WHERE nome IN (${parte.map(() => "?").join(",")})`, parte); } catch { break; }
      for (const l of linhas) { await opcoes.guardarImagem(l.nome, l.dados instanceof Uint8Array ? l.dados : Uint8Array.from(l.dados)); r.imagens++; }
    }
  }
  return r;
}

/** Caminhos "Especialidade › Tema" das matérias de um semestre (o que o modo semestre copia). */
export async function caminhosDoSemestre(db: Db, semestreId: number): Promise<string[]> {
  const cs = new Set<string>();
  for (const m of await listarMaterias(db, semestreId))
    for (const t of await listarTopicosDaMateria(db, m.id)) { const [e, top] = t.caminho.split(" › "); if (top) cs.add(`${e} › ${top}`); }
  return [...cs];
}
