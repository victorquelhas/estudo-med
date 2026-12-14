import type { Db } from "./tipos";
import type { Card } from "./flashcards";
import { baralhosDoRamo, criarBaralho, filaDeRevisao } from "./flashcards";
import { listarCandidatas, caminhoNoApp, refDaQuestao } from "./questoes";
import { listarMaterias, listarTopicosDaMateria, normalizar, obterAjustes, obterSemestreAtual } from "./repo";
import type { Candidata } from "../simulado/planejar";
import { guidsOslerOcultos } from "./osler";

export type Cand = Candidata & { ref: string };

/** Temas da matéria como pares especialidade/tópico (nomes do app). */
async function temasDaMateria(db: Db, materiaId: number) {
  return (await listarTopicosDaMateria(db, materiaId))
    .filter((t) => t.caminho.includes(" › "))
    .map((t) => { const [especialidade, topico] = t.caminho.split(" › "); return { especialidade, topico, id: t.topico_id }; });
}

async function ajustes(db: Db, tabela: "materia_questoes" | "materia_cards", coluna: string, materiaId: number) {
  const linhas = await db.select<{ chave: string; incluir: number }>(`SELECT ${coluna} AS chave, incluir FROM ${tabela} WHERE materia_id = ?`, [materiaId]);
  return { fora: new Set(linhas.filter((l) => !l.incluir).map((l) => l.chave)), dentro: new Set(linhas.filter((l) => l.incluir).map((l) => l.chave)) };
}

// ---------- Questões ----------

/** Candidatas pelas referências (código da Estratégia ou id:N). */
export async function candidatasPorRefs(banco: Db, refs: string[]): Promise<Cand[]> {
  if (!refs.length) return [];
  const ids = refs.filter((r) => r.startsWith("id:")).map((r) => Number(r.slice(3)));
  const codigos = refs.filter((r) => !r.startsWith("id:"));
  const linhas = await banco.select<{ id: number; codigo_ext: string | null }>(
    `SELECT id, codigo_ext FROM questoes WHERE id IN (${ids.map(() => "?").join(",") || "NULL"}) OR codigo_ext IN (${codigos.map(() => "?").join(",") || "NULL"})`,
    [...ids, ...codigos],
  );
  const alvo = new Set(linhas.map((l) => l.id));
  return (await listarCandidatas(banco, { discursivas: true })).filter((c) => alvo.has(c.id));
}

/**
 * Questões da matéria = as dos temas, menos as tiradas, mais as acrescentadas.
 * Com `topicoIds`, só os temas escolhidos (e só as acrescentadas que são desses temas).
 */
export async function questoesDaMateria(db: Db, banco: Db, materiaId: number, topicoIds?: number[]): Promise<Cand[]> {
  const doTema = topicoIds && new Set(topicoIds);
  const temas = (await temasDaMateria(db, materiaId)).filter((t) => !doTema || doTema.has(t.id));
  const { fora, dentro } = await ajustes(db, "materia_questoes", "questao_ref", materiaId);
  const pelosTemas = temas.length ? await listarCandidatas(banco, { topicos: temas }) : [];
  const ja = new Set(pelosTemas.map((c) => c.ref));
  const caminhos = new Set(temas.map((t) => normalizar(`${t.especialidade} › ${t.topico}`)));
  const extras = (await candidatasPorRefs(banco, [...dentro].filter((r) => !ja.has(r))))
    .filter((c) => !doTema || caminhos.has(normalizar(c.caminho)));
  return [...pelosTemas, ...extras].filter((c) => !fora.has(c.ref));
}

export async function questoesRemovidas(db: Db, banco: Db, materiaId: number): Promise<Cand[]> {
  const { fora } = await ajustes(db, "materia_questoes", "questao_ref", materiaId);
  return candidatasPorRefs(banco, [...fora]);
}

/** Tira (false) ou acrescenta (true) uma questão na matéria. */
export async function ajustarQuestao(db: Db, materiaId: number, ref: string, incluir: boolean): Promise<void> {
  await db.execute(
    "INSERT INTO materia_questoes (materia_id, questao_ref, incluir) VALUES (?, ?, ?) ON CONFLICT (materia_id, questao_ref) DO UPDATE SET incluir = excluded.incluir",
    [materiaId, ref, incluir ? 1 : 0],
  );
}

/** Devolve a questão ao estado padrão (volta se veio pelo tema; some se tinha sido acrescentada). */
export async function desfazerAjusteQuestao(db: Db, materiaId: number, ref: string): Promise<void> {
  await db.execute("DELETE FROM materia_questoes WHERE materia_id = ? AND questao_ref = ?", [materiaId, ref]);
}

/** Padrão LIKE que ignora acentos: vogais e "c" viram "_" (um caractere qualquer), então "sindrome" acha "síndrome". */
export const semAcento = (p: string) => `%${normalizar(p).replace(/[%_]/g, "").replace(/[aeiouc]/g, "_")}%`;

/** Busca no banco de questões por palavras do enunciado (todas as palavras com 3+ letras, sem ligar para acentos). */
export async function buscarQuestoes(banco: Db, termo: string, limite = 30): Promise<{ id: number; ref: string; banca: string | null; ano: number | null; enunciado: string }[]> {
  const palavras = termo.trim().split(/\s+/).filter((p) => p.length >= 3);
  if (!palavras.length) return [];
  const linhas = await banco.select<{ id: number; codigo_ext: string | null; banca: string | null; ano: number | null; enunciado: string }>(
    `SELECT id, codigo_ext, banca, ano, enunciado FROM questoes WHERE ${palavras.map(() => "enunciado LIKE ?").join(" AND ")} ORDER BY ano DESC LIMIT ?`,
    [...palavras.map(semAcento), limite],
  );
  return linhas.map((l) => ({ id: l.id, ref: refDaQuestao(l), banca: l.banca, ano: l.ano, enunciado: l.enunciado }));
}

// ---------- Cards ----------

/** Cards da matéria = os dos temas da matéria, menos os tirados, mais os acrescentados (por nota). */
export async function cardsDaMateria(db: Db, materiaId: number): Promise<Card[]> {
  const temas = await temasDaMateria(db, materiaId);
  const { fora, dentro } = await ajustes(db, "materia_cards", "card_guid", materiaId);
  const ids = temas.map((t) => t.id);
  // Também os cards do baralho da matéria (e dos sub-baralhos dele).
  const ramo = await baralhosDaMateria(db, materiaId);
  const cards = await db.select<Card>(
    `SELECT * FROM cards WHERE topico_id IN (${ids.map(() => "?").join(",") || "NULL"}) OR guid IN (${[...dentro].map(() => "?").join(",") || "NULL"})
       OR baralho_id IN (${ramo.map(() => "?").join(",") || "NULL"}) ORDER BY id`,
    [...ids, ...dentro, ...ramo],
  );
  // Cards Osler só entram se o semestre da matéria usa os flashcards Osler.
  const [m] = await db.select<{ semestre_id: number }>("SELECT semestre_id FROM materias WHERE id = ?", [materiaId]);
  const ocultos = m ? await guidsOslerOcultos(db, m.semestre_id) : new Set<string>();
  return cards.filter((c) => !fora.has(c.guid) && !ocultos.has(c.guid));
}

export async function cardsRemovidos(db: Db, materiaId: number): Promise<Card[]> {
  const { fora } = await ajustes(db, "materia_cards", "card_guid", materiaId);
  if (!fora.size) return [];
  return db.select<Card>(`SELECT * FROM cards WHERE guid IN (${[...fora].map(() => "?").join(",")}) ORDER BY id`, [...fora]);
}

export async function ajustarCard(db: Db, materiaId: number, guid: string, incluir: boolean): Promise<void> {
  await db.execute(
    "INSERT INTO materia_cards (materia_id, card_guid, incluir) VALUES (?, ?, ?) ON CONFLICT (materia_id, card_guid) DO UPDATE SET incluir = excluded.incluir",
    [materiaId, guid, incluir ? 1 : 0],
  );
}

export async function desfazerAjusteCard(db: Db, materiaId: number, guid: string): Promise<void> {
  await db.execute("DELETE FROM materia_cards WHERE materia_id = ? AND card_guid = ?", [materiaId, guid]);
}

/** Busca cards de todos os baralhos pelo texto. */
export async function buscarCards(db: Db, termo: string, limite = 30): Promise<Card[]> {
  const t = termo.trim();
  if (t.length < 2) return [];
  return db.select<Card>("SELECT * FROM cards WHERE frente LIKE ? OR verso LIKE ? GROUP BY guid ORDER BY id LIMIT ?", [`%${t}%`, `%${t}%`, limite]);
}

// ---------- Contagens por tema (para escolher os temas da matéria) ----------

/** Quantas questões o banco tem em cada tema ("Especialidade › Tópico"). */
export async function questoesPorTema(banco: Db): Promise<Map<string, number>> {
  const linhas = await banco.select<{ materia: string; topico: string; n: number }>(
    "SELECT m.nome AS materia, t.nome AS topico, COUNT(*) AS n FROM questao_topicos qt JOIN topicos t ON t.id = qt.topico_id JOIN materias m ON m.id = t.materia_id GROUP BY t.id",
  );
  return new Map(linhas.map((l) => [caminhoNoApp(l.materia, l.topico).normalize("NFC"), l.n]));
}

/** Quantos cards há em cada tópico (id do tópico no app). */
export async function cardsPorTopico(db: Db): Promise<Map<number, number>> {
  const linhas = await db.select<{ topico_id: number; n: number }>("SELECT topico_id, COUNT(DISTINCT guid) AS n FROM cards WHERE topico_id IS NOT NULL GROUP BY topico_id");
  return new Map(linhas.map((l) => [l.topico_id, l.n]));
}

/** Id do tópico do app a partir do caminho "Especialidade › Tópico" (para ligar cards de erro ao tema). */
export async function topicoPorCaminho(db: Db, caminho: string): Promise<number | null> {
  const [esp, top] = caminho.split(" › ");
  if (!top) return null;
  // Compara sem acento/maiúsculas (os nomes podem vir em formas Unicode diferentes).
  const linhas = await db.select<{ id: number; nome: string; pai: string }>(
    "SELECT t.id, t.nome, p.nome AS pai FROM topicos t JOIN topicos p ON p.id = t.pai_id");
  return linhas.find((l) => normalizar(l.pai) === normalizar(esp) && normalizar(l.nome) === normalizar(top))?.id ?? null;
}

// ---------- Questões do tema que entram no estudo ----------

const chaveTema = (caminho: string, ref: string) => `${caminho.normalize("NFC")}|${ref}`;

/**
 * Questões tiradas do estudo, por tema ("caminho|ref"). O escopo separa as escolhas:
 * 0 é o modo treino, e o id de um semestre é o modo estudo daquele semestre.
 */
export async function foraDoEstudo(db: Db, escopo = 0): Promise<Set<string>> {
  const l = await db.select<{ caminho: string; questao_ref: string }>("SELECT caminho, questao_ref FROM tema_questoes_fora WHERE escopo = ?", [escopo]);
  return new Set(l.map((x) => chaveTema(x.caminho, x.questao_ref)));
}

/** Liga ou desliga questões de um tema no estudo do escopo. */
export async function definirNoEstudo(db: Db, caminho: string, refs: string[], incluir: boolean, escopo = 0): Promise<void> {
  const c = caminho.normalize("NFC");
  for (const ref of refs) {
    if (incluir) await db.execute("DELETE FROM tema_questoes_fora WHERE escopo = ? AND caminho = ? AND questao_ref = ?", [escopo, c, ref]);
    else await db.execute("INSERT INTO tema_questoes_fora (escopo, caminho, questao_ref) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", [escopo, c, ref]);
  }
}

/** Tira das candidatas as que o usuário desligou no tema delas, no escopo dado. */
export async function soAsDoEstudo<T extends { ref: string; caminho: string }>(db: Db, cands: T[], escopo = 0): Promise<T[]> {
  const fora = await foraDoEstudo(db, escopo);
  return fora.size ? cands.filter((c) => !fora.has(chaveTema(c.caminho, c.ref))) : cands;
}

// ---------- Várias matérias (o semestre inteiro) ----------

/** Questões de várias matérias, sem repetir. */
export async function questoesDasMaterias(db: Db, banco: Db, materiaIds: number[]): Promise<Cand[]> {
  return questoesDaEscolha(db, banco, materiaIds.map((materiaId) => ({ materiaId })));
}

/** Uma matéria inteira (sem `topicoIds`) ou só alguns temas dela. */
export type EscolhaMateria = { materiaId: number; topicoIds?: number[] };

/** Questões de matérias inteiras e de temas soltos de várias matérias, sem repetir. */
export async function questoesDaEscolha(db: Db, banco: Db, escolha: EscolhaMateria[]): Promise<Cand[]> {
  const vistas = new Map<string, Cand>();
  for (const e of escolha) {
    if (e.topicoIds && !e.topicoIds.length) continue;
    for (const c of await questoesDaMateria(db, banco, e.materiaId, e.topicoIds)) if (!vistas.has(c.ref)) vistas.set(c.ref, c);
  }
  return [...vistas.values()];
}

/** Cards de várias matérias, sem repetir. */
export async function cardsDasMaterias(db: Db, materiaIds: number[]): Promise<Card[]> {
  const vistos = new Map<number, Card>();
  for (const id of materiaIds) for (const c of await cardsDaMateria(db, id)) vistos.set(c.id, c);
  return [...vistos.values()];
}

/**
 * Quantos cards uma lista de guids tem e quantos estão para revisar hoje (vencidos e novos do dia).
 * É a conta que o Início, a página da matéria e o menu usam.
 */
export async function cardsDeHoje(db: Db, guids: Iterable<string>, agora = new Date()): Promise<{ total: number; hoje: number }> {
  const lista = [...new Set(guids)];
  if (!lista.length) return { total: 0, hoje: 0 };
  const { novosPorDia } = await obterAjustes(db);
  return { total: lista.length, hoje: (await filaDeRevisao(db, null, agora, novosPorDia, lista)).length };
}

/** Cards de hoje de uma ou mais matérias. */
export async function cardsDeHojeDasMaterias(db: Db, materiaIds: number[], agora = new Date()) {
  return cardsDeHoje(db, (await cardsDasMaterias(db, materiaIds)).map((c) => c.guid), agora);
}

// ---------- Baralho de cada matéria ----------

async function mapaBaralhos(db: Db): Promise<Record<string, number>> {
  const [c] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = 'baralhos_materias'");
  return c ? (JSON.parse(c.valor) as Record<string, number>) : {};
}

/** Ids do baralho da matéria e dos sub-baralhos dele (vazio se ainda não houver). */
export async function baralhosDaMateria(db: Db, materiaId: number): Promise<number[]> {
  const id = (await mapaBaralhos(db))[materiaId];
  if (!id) return [];
  const [b] = await db.select<{ nome: string }>("SELECT nome FROM baralhos WHERE id = ?", [id]);
  return b ? (await baralhosDoRamo(db, b.nome)).map((x) => x.id) : [];
}

/**
 * Cria, para cada matéria do semestre atual, um baralho "Semestre::Matéria" (só uma vez: se o
 * usuário renomear, mover ou apagar, o app não recria). Devolve quantos criou.
 */
export async function garantirBaralhosDasMaterias(db: Db): Promise<number> {
  const s = await obterSemestreAtual(db);
  if (!s) return 0;
  const mapa = await mapaBaralhos(db);
  let criados = 0;
  for (const m of await listarMaterias(db, s.id)) {
    if (m.id in mapa) continue;
    mapa[m.id] = await criarBaralho(db, `${s.nome.replace(/::/g, " ")}::${m.nome.replace(/::/g, " ")}`);
    criados++;
  }
  if (criados) await db.execute("INSERT INTO config (chave, valor) VALUES ('baralhos_materias', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", [JSON.stringify(mapa)]);
  return criados;
}

/**
 * Baralhos do semestre: o ramo "Semestre::…" e o baralho (com sub-baralhos) de cada matéria dele,
 * mesmo que o usuário o tenha movido para outro lugar. É o que o modo semestre mostra.
 */
export async function baralhosDoSemestre(db: Db, semestreId: number): Promise<number[]> {
  const [s] = await db.select<{ nome: string }>("SELECT nome FROM semestres WHERE id = ?", [semestreId]);
  if (!s) return [];
  const ids = new Set((await baralhosDoRamo(db, s.nome.replace(/::/g, " "))).map((b) => b.id));
  for (const m of await listarMaterias(db, semestreId)) for (const id of await baralhosDaMateria(db, m.id)) ids.add(id);
  return [...ids];
}
