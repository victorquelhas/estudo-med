import type { Db, Materia, NoTopico, Semestre, Topico, TopicoDaMateria } from "./tipos";
import seedPadrao from "./topicos-seed.json";
import presetsPadrao from "./presets-provas.json";
import type { PerfilProva } from "../simulado/perfil";

export type Seed = { especialidade: string; topicos: string[] }[];

function exigirNome(nome: string, oQue: string): string {
  const limpo = nome.replace(/\s+/g, " ").trim();
  if (!limpo) throw new Error(`Informe o nome ${oQue}.`);
  return limpo;
}

function ehDuplicado(e: unknown): boolean {
  return /UNIQUE constraint failed/i.test(String(e instanceof Error ? e.message : e));
}

export async function idInserido(db: Db, r: { lastInsertId?: number }): Promise<number> {
  if (r.lastInsertId) return r.lastInsertId;
  const [{ id }] = await db.select<{ id: number }>("SELECT last_insert_rowid() AS id");
  return id;
}

// ---------- Tópicos ----------

/** Cria as especialidades e tópicos da lista da Estratégia na primeira abertura. Não faz nada se já houver tópicos. */
export async function semearTopicosSeVazio(db: Db, seed: Seed = seedPadrao as Seed): Promise<boolean> {
  const [{ n }] = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM topicos");
  if (n > 0) { await nomesEmNfc(db); await acrescentarTemasNovos(db, seed); return false; }
  for (const { especialidade: e, topicos: ts } of seed) {
    const especialidade = e.normalize("NFC"), topicos = ts.map((t) => t.normalize("NFC"));
    const raiz = await idInserido(
      db,
      await db.execute("INSERT INTO topicos (nome, pai_id, origem) VALUES (?, NULL, 'semente')", [especialidade]),
    );
    for (const nome of topicos) {
      await db.execute("INSERT INTO topicos (nome, pai_id, origem) VALUES (?, ?, 'semente')", [nome, raiz]);
    }
  }
  await db.execute("INSERT INTO config (chave, valor) VALUES ('semente_versao', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", [String(VERSAO_SEMENTE)]);
  return true;
}

/**
 * Versão da lista de temas. A 2 trouxe os temas que o Osler cobre e o banco não tinha (Anatomia, Trauma, Urologia…).
 * A 3 trouxe o ciclo básico (Bioquímica, Fisiologia, Farmacologia…) e os temas que o currículo da UFMG pede.
 */
export const VERSAO_SEMENTE = 3;

/**
 * Quem já tinha os tópicos ganha, uma vez por versão da lista, as especialidades e os temas novos
 * da semente (sem mexer no que já existe nem recriar o que o usuário apagou depois).
 */
export async function acrescentarTemasNovos(db: Db, seed: Seed = seedPadrao as Seed): Promise<number> {
  const [c] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = 'semente_versao'");
  if (Number(c?.valor ?? 1) >= VERSAO_SEMENTE) return 0;
  const existentes = await db.select<{ id: number; nome: string; pai_id: number | null }>("SELECT id, nome, pai_id FROM topicos");
  const raizes = new Map(existentes.filter((t) => t.pai_id === null).map((t) => [normalizar(t.nome), t.id]));
  const filhos = new Set(existentes.filter((t) => t.pai_id !== null).map((t) => `${t.pai_id}|${normalizar(t.nome)}`));
  let n = 0;
  for (const { especialidade: e, topicos: ts } of seed) {
    let raiz = raizes.get(normalizar(e));
    if (raiz === undefined) {
      raiz = await idInserido(db, await db.execute("INSERT INTO topicos (nome, pai_id, origem) VALUES (?, NULL, 'semente')", [e.normalize("NFC")]));
      raizes.set(normalizar(e), raiz); n++;
    }
    for (const t of ts) {
      if (filhos.has(`${raiz}|${normalizar(t)}`)) continue;
      await db.execute("INSERT INTO topicos (nome, pai_id, origem) VALUES (?, ?, 'semente')", [t.normalize("NFC"), raiz]);
      filhos.add(`${raiz}|${normalizar(t)}`); n++;
    }
  }
  await db.execute("INSERT INTO config (chave, valor) VALUES ('semente_versao', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", [String(VERSAO_SEMENTE)]);
  return n;
}

/** Nomes de tópicos na forma Unicode composta (NFC), a mesma do banco de questões. A semente antiga vinha decomposta. */
export async function nomesEmNfc(db: Db): Promise<number> {
  const linhas = await db.select<{ id: number; nome: string }>("SELECT id, nome FROM topicos");
  let n = 0;
  for (const l of linhas) if (l.nome !== l.nome.normalize("NFC")) { await db.execute("UPDATE topicos SET nome = ? WHERE id = ?", [l.nome.normalize("NFC"), l.id]); n++; }
  return n;
}

export async function listarTopicos(db: Db): Promise<Topico[]> {
  return db.select<Topico>("SELECT id, nome, pai_id, origem FROM topicos ORDER BY nome COLLATE NOCASE");
}

export function montarArvore(topicos: Topico[]): NoTopico[] {
  const nos = new Map<number, NoTopico>(topicos.map((t) => [t.id, { ...t, filhos: [] }]));
  const raizes: NoTopico[] = [];
  for (const no of nos.values()) {
    const pai = no.pai_id == null ? undefined : nos.get(no.pai_id);
    (pai ? pai.filhos : raizes).push(no);
  }
  const ordenar = (lista: NoTopico[]) => {
    lista.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    lista.forEach((n) => ordenar(n.filhos));
  };
  ordenar(raizes);
  return raizes;
}

export async function listarEspecialidades(db: Db): Promise<Topico[]> {
  return db.select<Topico>("SELECT id, nome, pai_id, origem FROM topicos WHERE pai_id IS NULL ORDER BY nome COLLATE NOCASE");
}

export async function criarTopico(db: Db, nome: string, paiId: number | null): Promise<number> {
  const limpo = exigirNome(nome, "do tópico");
  try {
    return await idInserido(db, await db.execute("INSERT INTO topicos (nome, pai_id) VALUES (?, ?)", [limpo, paiId]));
  } catch (e) {
    if (ehDuplicado(e)) throw new Error(`Já existe um tópico "${limpo}" neste nível.`);
    throw e;
  }
}

export async function renomearTopico(db: Db, id: number, nome: string): Promise<void> {
  const limpo = exigirNome(nome, "do tópico");
  try {
    await db.execute("UPDATE topicos SET nome = ? WHERE id = ?", [limpo, id]);
  } catch (e) {
    if (ehDuplicado(e)) throw new Error(`Já existe um tópico "${limpo}" neste nível.`);
    throw e;
  }
}

/** Apaga o tópico, os subtópicos e as ligações com matérias. */
export async function apagarTopico(db: Db, id: number): Promise<void> {
  await db.execute("DELETE FROM topicos WHERE id = ?", [id]);
}

/** Quantas matérias usam o tópico ou algum subtópico dele. */
export async function usoDoTopico(db: Db, id: number): Promise<number> {
  const [{ n }] = await db.select<{ n: number }>(
    `WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT t.id FROM topicos t JOIN sub ON t.pai_id = sub.id)
     SELECT COUNT(DISTINCT materia_id) AS n FROM materia_topicos WHERE topico_id IN (SELECT id FROM sub)`,
    [id],
  );
  return n;
}

/** Busca tópicos pelo nome, sem diferenciar acentos nem maiúsculas, com o caminho completo ("Cardiologia › Síncope"). */
export async function buscarTopicos(db: Db, termo: string, limite = 30): Promise<(Topico & { caminho: string })[]> {
  const todos = await listarTopicos(db);
  const porId = new Map(todos.map((t) => [t.id, t]));
  const caminho = (t: Topico): string => {
    const partes = [t.nome];
    let pai = t.pai_id == null ? undefined : porId.get(t.pai_id);
    while (pai) {
      partes.unshift(pai.nome);
      pai = pai.pai_id == null ? undefined : porId.get(pai.pai_id);
    }
    return partes.join(" › ");
  };
  const alvo = normalizar(termo);
  return todos
    .map((t) => ({ ...t, caminho: caminho(t) }))
    .filter((t) => !alvo || normalizar(t.caminho).includes(alvo))
    .sort((a, b) => a.caminho.localeCompare(b.caminho, "pt-BR"))
    .slice(0, limite);
}

export function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

// ---------- Semestres ----------

export async function listarSemestres(db: Db): Promise<Semestre[]> {
  return db.select<Semestre>("SELECT id, nome, inicio, fim FROM semestres ORDER BY COALESCE(inicio, criado_em) DESC, id DESC");
}

export async function criarSemestre(db: Db, nome: string, inicio?: string | null, fim?: string | null): Promise<number> {
  const limpo = exigirNome(nome, "do semestre");
  if (inicio && fim && fim < inicio) throw new Error("A data de fim é anterior à de início.");
  return idInserido(
    db,
    await db.execute("INSERT INTO semestres (nome, inicio, fim) VALUES (?, ?, ?)", [limpo, inicio || null, fim || null]),
  );
}

export async function editarSemestre(db: Db, id: number, nome: string, inicio?: string | null, fim?: string | null): Promise<void> {
  const limpo = exigirNome(nome, "do semestre");
  if (inicio && fim && fim < inicio) throw new Error("A data de fim é anterior à de início.");
  await db.execute("UPDATE semestres SET nome = ?, inicio = ?, fim = ? WHERE id = ?", [limpo, inicio || null, fim || null, id]);
}

export async function apagarSemestre(db: Db, id: number): Promise<void> {
  await db.execute("DELETE FROM semestres WHERE id = ?", [id]);
}

// ---------- Matérias ----------

export async function listarMaterias(db: Db, semestreId: number): Promise<Materia[]> {
  return db.select<Materia>(
    `SELECT m.id, m.semestre_id, m.nome, m.especialidade_id, m.codigo, m.curriculo, m.grupo, e.nome AS especialidade_nome,
            (SELECT COUNT(*) FROM materia_topicos mt WHERE mt.materia_id = m.id) AS total_topicos
       FROM materias m LEFT JOIN topicos e ON e.id = m.especialidade_id
      WHERE m.semestre_id = ? ORDER BY m.nome COLLATE NOCASE`,
    [semestreId],
  );
}

/** Todas as matérias de todos os semestres, com o nome do semestre (mais recentes primeiro). */
export async function listarTodasAsMaterias(db: Db): Promise<(Materia & { semestre: string })[]> {
  return db.select<Materia & { semestre: string }>(
    `SELECT m.id, m.semestre_id, m.nome, m.especialidade_id, m.codigo, m.curriculo, m.grupo, e.nome AS especialidade_nome, s.nome AS semestre,
            (SELECT COUNT(*) FROM materia_topicos mt WHERE mt.materia_id = m.id) AS total_topicos
       FROM materias m JOIN semestres s ON s.id = m.semestre_id LEFT JOIN topicos e ON e.id = m.especialidade_id
      ORDER BY COALESCE(s.inicio, s.criado_em) DESC, s.id DESC, m.nome COLLATE NOCASE`,
  );
}

/** Uma matéria pelo id, de qualquer semestre. */
export async function obterMateria(db: Db, id: number): Promise<Materia | null> {
  const [m] = await db.select<Materia>(
    `SELECT m.id, m.semestre_id, m.nome, m.especialidade_id, m.codigo, m.curriculo, m.grupo, e.nome AS especialidade_nome,
            (SELECT COUNT(*) FROM materia_topicos mt WHERE mt.materia_id = m.id) AS total_topicos
       FROM materias m LEFT JOIN topicos e ON e.id = m.especialidade_id
      WHERE m.id = ?`,
    [id],
  );
  return m ?? null;
}

/** Matéria do semestre com os temas dela, numa consulta só. */
export interface MateriaComTemas { materia: Materia; temas: TopicoDaMateria[] }

/**
 * As matérias de um semestre e os temas de cada uma (na mesma ordem de listarMaterias
 * e listarTopicosDaMateria). Substitui o laço "uma consulta por matéria".
 */
export async function temasDoSemestre(db: Db, semestreId: number | null): Promise<MateriaComTemas[]> {
  if (!semestreId) return [];
  const materias = await listarMaterias(db, semestreId);
  if (!materias.length) return [];
  const linhas = await db.select<{ materia_id: number; topico_id: number; nome: string; data_aula: string | null; pai_nome: string | null }>(
    `SELECT mt.materia_id, mt.topico_id, t.nome, mt.data_aula, p.nome AS pai_nome
       FROM materia_topicos mt JOIN materias m ON m.id = mt.materia_id
       JOIN topicos t ON t.id = mt.topico_id LEFT JOIN topicos p ON p.id = t.pai_id
      WHERE m.semestre_id = ?
      ORDER BY mt.data_aula IS NULL, mt.data_aula, t.nome COLLATE NOCASE`,
    [semestreId],
  );
  const porMateria = new Map<number, TopicoDaMateria[]>(materias.map((m) => [m.id, []]));
  for (const l of linhas) porMateria.get(l.materia_id)?.push({ topico_id: l.topico_id, nome: l.nome, data_aula: l.data_aula, caminho: l.pai_nome ? `${l.pai_nome} › ${l.nome}` : l.nome });
  return materias.map((materia) => ({ materia, temas: porMateria.get(materia.id)! }));
}

/** Caminhos "Especialidade › Tema" dos temas de uma lista (só os temas do banco, não as especialidades). */
export const caminhosDeTemas = (temas: TopicoDaMateria[]) => temas.map((t) => t.caminho).filter((c) => c.includes(" › "));

export async function criarMateria(db: Db, semestreId: number, nome: string, especialidadeId: number | null): Promise<number> {
  const limpo = exigirNome(nome, "da matéria");
  return idInserido(
    db,
    await db.execute("INSERT INTO materias (semestre_id, nome, especialidade_id) VALUES (?, ?, ?)", [semestreId, limpo, especialidadeId]),
  );
}

export async function editarMateria(db: Db, id: number, nome: string, especialidadeId: number | null): Promise<void> {
  const limpo = exigirNome(nome, "da matéria");
  await db.execute("UPDATE materias SET nome = ?, especialidade_id = ? WHERE id = ?", [limpo, especialidadeId, id]);
}

export async function apagarMateria(db: Db, id: number): Promise<void> {
  await db.execute("DELETE FROM materias WHERE id = ?", [id]);
}

// ---------- Tópicos de cada matéria ----------

export async function listarTopicosDaMateria(db: Db, materiaId: number): Promise<TopicoDaMateria[]> {
  const linhas = await db.select<{ topico_id: number; nome: string; data_aula: string | null; pai_nome: string | null }>(
    `SELECT mt.topico_id, t.nome, mt.data_aula, p.nome AS pai_nome
       FROM materia_topicos mt JOIN topicos t ON t.id = mt.topico_id LEFT JOIN topicos p ON p.id = t.pai_id
      WHERE mt.materia_id = ?
      ORDER BY mt.data_aula IS NULL, mt.data_aula, t.nome COLLATE NOCASE`,
    [materiaId],
  );
  return linhas.map((l) => ({
    topico_id: l.topico_id,
    nome: l.nome,
    data_aula: l.data_aula,
    caminho: l.pai_nome ? `${l.pai_nome} › ${l.nome}` : l.nome,
  }));
}

/** Liga um tópico à matéria. Ligar de novo só atualiza a data da aula. */
export async function ligarTopico(db: Db, materiaId: number, topicoId: number, dataAula?: string | null): Promise<void> {
  await db.execute(
    `INSERT INTO materia_topicos (materia_id, topico_id, data_aula) VALUES (?, ?, ?)
     ON CONFLICT (materia_id, topico_id) DO UPDATE SET data_aula = COALESCE(excluded.data_aula, data_aula)`,
    [materiaId, topicoId, dataAula || null],
  );
}

export async function definirDataAula(db: Db, materiaId: number, topicoId: number, dataAula: string | null): Promise<void> {
  await db.execute("UPDATE materia_topicos SET data_aula = ? WHERE materia_id = ? AND topico_id = ?", [dataAula || null, materiaId, topicoId]);
}

export async function desligarTopico(db: Db, materiaId: number, topicoId: number): Promise<void> {
  await db.execute("DELETE FROM materia_topicos WHERE materia_id = ? AND topico_id = ?", [materiaId, topicoId]);
}

/** Cria um tópico novo (dentro da especialidade da matéria, se houver) e já liga à matéria. */
export async function criarTopicoNaMateria(db: Db, materiaId: number, nome: string, dataAula?: string | null): Promise<number> {
  const [m] = await db.select<{ especialidade_id: number | null }>("SELECT especialidade_id FROM materias WHERE id = ?", [materiaId]);
  if (!m) throw new Error("Matéria não encontrada.");
  const limpo = exigirNome(nome, "do tópico");
  const existente = await db.select<{ id: number }>(
    "SELECT id FROM topicos WHERE COALESCE(pai_id, 0) = COALESCE(?, 0) AND nome = ? COLLATE NOCASE",
    [m.especialidade_id, limpo],
  );
  const id = existente[0]?.id ?? (await criarTopico(db, limpo, m.especialidade_id));
  await ligarTopico(db, materiaId, id, dataAula);
  return id;
}

// ---------- Semestre atual ----------

/** O semestre marcado como atual; sem marcação (ou se ele foi apagado), o mais recente. */
export async function obterSemestreAtual(db: Db): Promise<Semestre | null> {
  const [marcado] = await db.select<Semestre>(
    "SELECT s.id, s.nome, s.inicio, s.fim FROM config c JOIN semestres s ON s.id = CAST(c.valor AS INTEGER) WHERE c.chave = 'semestre_atual'",
  );
  if (marcado) return marcado;
  const [maisRecente] = await listarSemestres(db);
  return maisRecente ?? null;
}

export async function definirSemestreAtual(db: Db, id: number): Promise<void> {
  const [existe] = await db.select<{ id: number }>("SELECT id FROM semestres WHERE id = ?", [id]);
  if (!existe) throw new Error("Semestre não encontrado.");
  await db.execute(
    "INSERT INTO config (chave, valor) VALUES ('semestre_atual', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor",
    [String(id)],
  );
}

// ---------- Provas-alvo ----------


export interface ProvaAlvo { id: number; chave: string; nome: string; instituicao: string | null; origem: "preset" | "usuario"; perfil: PerfilProva }

/** Grava os presets que ainda não existem no banco (os novos de cada versão do app entram sozinhos). */
export async function semearProvas(db: Db, presets: PerfilProva[] = presetsPadrao.presets as unknown as PerfilProva[]): Promise<number> {
  let novos = 0;
  for (const p of presets) {
    const r = await db.execute(
      "INSERT INTO provas_alvo (chave, nome, instituicao, origem, perfil) VALUES (?, ?, ?, 'preset', ?) ON CONFLICT (chave) DO NOTHING",
      [p.id, p.nome, p.instituicao, JSON.stringify(p)],
    );
    if (r.rowsAffected > 0) {
      novos++;
      const [{ id }] = await db.select<{ id: number }>("SELECT id FROM provas_alvo WHERE chave = ?", [p.id]);
      for (const f of p.fontes) {
        await db.execute("INSERT INTO analises_incidencia (prova_id, titulo, periodo, arquivo) VALUES (?, ?, ?, ?)", [id, f.titulo, f.periodo, f.arquivo]);
      }
    }
  }
  return novos;
}

export async function listarProvas(db: Db): Promise<ProvaAlvo[]> {
  const linhas = await db.select<Omit<ProvaAlvo, "perfil"> & { perfil: string }>(
    "SELECT id, chave, nome, instituicao, origem, perfil FROM provas_alvo ORDER BY origem, id",
  );
  return linhas.map((l) => ({ ...l, perfil: JSON.parse(l.perfil) as PerfilProva }));
}

/** Grava um preset do usuário (novo ou importado). Mesmo id = atualiza o que já existe. */
export async function salvarProvaUsuario(db: Db, perfil: PerfilProva): Promise<{ id: number; novo: boolean }> {
  const chave = `usuario-${perfil.id}`;
  const [ja] = await db.select<{ id: number }>("SELECT id FROM provas_alvo WHERE chave = ?", [chave]);
  if (ja) {
    await db.execute("UPDATE provas_alvo SET nome = ?, instituicao = ?, perfil = ? WHERE id = ?", [perfil.nome, perfil.instituicao, JSON.stringify(perfil), ja.id]);
    return { id: ja.id, novo: false };
  }
  const r = await db.execute("INSERT INTO provas_alvo (chave, nome, instituicao, origem, perfil) VALUES (?, ?, ?, 'usuario', ?)", [chave, perfil.nome, perfil.instituicao, JSON.stringify(perfil)]);
  const id = await idInserido(db, r);
  for (const f of perfil.fontes) await db.execute("INSERT INTO analises_incidencia (prova_id, titulo, periodo, arquivo) VALUES (?, ?, ?, ?)", [id, f.titulo, f.periodo, f.arquivo]);
  return { id, novo: true };
}

/** Id livre para um preset novo do usuário ("minha-prova", "minha-prova-2"…). */
export async function idLivreDePreset(db: Db, base: string): Promise<string> {
  const usados = new Set((await db.select<{ chave: string }>("SELECT chave FROM provas_alvo")).map((l) => l.chave.replace(/^usuario-/, "")));
  let id = base, n = 2;
  while (usados.has(id)) id = `${base}-${n++}`;
  return id;
}

/** Apaga um preset criado pelo usuário (os do app não podem ser apagados). */
export async function apagarProva(db: Db, id: number): Promise<void> {
  const [p] = await db.select<{ origem: string }>("SELECT origem FROM provas_alvo WHERE id = ?", [id]);
  if (!p) return;
  if (p.origem !== "usuario") throw new Error("Os presets do app não podem ser apagados.");
  await db.execute("DELETE FROM provas_alvo WHERE id = ?", [id]);
  // Sai da lista comum e das listas de cada modo.
  for (const chave of CHAVES_PROVAS) {
    const ids = await lerIdsProvas(db, chave);
    if (ids?.includes(id)) await gravarIdsProvas(db, chave, ids.filter((x) => x !== id));
  }
}

/**
 * As provas-alvo ficam numa lista comum aos dois modos ('provas_alvo') ou, com a sincronização
 * desligada nos ajustes, numa lista para cada modo ('provas_alvo_semestre' e 'provas_alvo_treino').
 */
const CHAVES_PROVAS = ["provas_alvo", "provas_alvo_semestre", "provas_alvo_treino"] as const;

async function lerIdsProvas(db: Db, chave: string): Promise<number[] | null> {
  const [c] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = ?", [chave]);
  return c ? (JSON.parse(c.valor) as number[]) : null;
}

async function gravarIdsProvas(db: Db, chave: string, ids: number[]): Promise<void> {
  await db.execute(
    "INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor",
    [chave, JSON.stringify([...new Set(ids)])],
  );
}

/** A chave da lista que vale para o modo (sem modo, ou sincronizadas: a lista comum). */
async function chaveProvas(db: Db, modo?: Modo): Promise<string> {
  if (!modo) return "provas_alvo";
  return (await obterAjustes(db)).provasAlvoSincronizadas ? "provas_alvo" : `provas_alvo_${modo}`;
}

/** Ids das provas-alvo do modo. Um modo que ainda não tem lista própria começa com a lista comum. */
async function idsProvasAlvo(db: Db, modo?: Modo): Promise<number[]> {
  const chave = await chaveProvas(db, modo);
  return (await lerIdsProvas(db, chave)) ?? (chave === "provas_alvo" ? [] : (await lerIdsProvas(db, "provas_alvo")) ?? []);
}

/** As provas-alvo escolhidas (do modo, se as listas não estão sincronizadas). Lista vazia = "não tenho preferência". */
export async function obterProvasAlvo(db: Db, modo?: Modo): Promise<ProvaAlvo[]> {
  const ids = await idsProvasAlvo(db, modo);
  return (await listarProvas(db)).filter((p) => ids.includes(p.id));
}

/** Grava as provas-alvo escolhidas (do modo, se não sincronizadas); lista vazia volta ao modo sem preferência. */
export async function definirProvasAlvo(db: Db, ids: number[], modo?: Modo): Promise<void> {
  const existentes = new Set((await listarProvas(db)).map((p) => p.id));
  if (ids.some((id) => !existentes.has(id))) throw new Error("Prova não encontrada.");
  await gravarIdsProvas(db, await chaveProvas(db, modo), ids);
}

/** Liga ou desliga uma prova na seleção (do modo, se não sincronizadas). */
export async function alternarProvaAlvo(db: Db, id: number, modo?: Modo): Promise<void> {
  const atuais = await idsProvasAlvo(db, modo);
  await definirProvasAlvo(db, atuais.includes(id) ? atuais.filter((x) => x !== id) : [...atuais, id], modo);
}

/**
 * Liga ou desliga a sincronização das provas-alvo entre Semestre e Treino.
 * Ao desligar, cada modo começa com a lista que valia para os dois. Ao ligar, a lista do modo em
 * que o usuário está passa a valer para os dois.
 */
export async function definirProvasSincronizadas(db: Db, sincronizar: boolean, modoAtual: Modo): Promise<void> {
  const a = await obterAjustes(db);
  if (a.provasAlvoSincronizadas === sincronizar) return;
  if (sincronizar) {
    const ids = await idsProvasAlvo(db, modoAtual);
    await gravarIdsProvas(db, "provas_alvo", ids);
  } else {
    const comum = (await lerIdsProvas(db, "provas_alvo")) ?? [];
    await gravarIdsProvas(db, "provas_alvo_semestre", comum);
    await gravarIdsProvas(db, "provas_alvo_treino", comum);
  }
  await salvarAjustes(db, { provasAlvoSincronizadas: sincronizar });
}

// ---------- Ajustes ----------

export interface Ajustes {
  /**
   * Como as bancas-alvo entram nas questões fora do simulado: puxar primeiro as provas-alvo e as
   * bancas irmãs (padrão), mostrar só elas, ou ignorar (todas valem o mesmo). Os simulados sempre
   * seguem as provas-alvo.
   */
  usoBancasAlvo: UsoBancasAlvo;
  /** Criar flashcard sozinho a cada questão errada (fora de simulado). Padrão: não. */
  cardsDosErros: boolean;
  /** Cards novos por dia. */
  novosPorDia: number;
  /** Intensidade da revisão dos flashcards: leve (retenção-alvo de 85%), padrão (90%) ou intensiva (94%). */
  intensidade: Intensidade;
  /** Usar as datas das provas do calendário para guiar o agendamento dos cards das matérias (padrão: não). */
  provasGuiamCards: boolean;
  /** Como o app chama o usuário na tela de entrada. */
  nome: string;
  /** Quantas questões por dia contam como meta cumprida no Início. */
  metaQuestoes: number;
  /** Último modo escolhido na entrada: estudo do semestre ou treino de flashcards e questões. */
  modo: Modo | null;
  /** Link do banco de questões na internet (Drive, GitHub ou link direto) e do arquivo com a versão. */
  bancoLinkArquivo: string;
  bancoLinkVersao: string;
  /** Versão do banco instalada pelo app (null: instalada à mão, versão desconhecida). */
  bancoVersao: string | null;
  /** Endereço secreto da Google Agenda no formato iCal (.ics), para mostrar as aulas no Início. */
  calendarioIcs: string;
  /** Tutoriais de primeiro uso já vistos (cada um aparece sozinho uma vez só). */
  tutoriais: Partial<Record<Tutorial, boolean>>;
  /** As mesmas provas-alvo no Semestre e no Treino (padrão). Desligado, cada modo tem as suas. */
  provasAlvoSincronizadas: boolean;
  /** Procurar versão nova do app ao abrir e oferecer instalar. Desligado, só pelo botão em Ajustes. */
  atualizarAppSozinho: boolean;
  /** Tirar das listas e simulados as questões com gabarito desatualizado (padrão: não; elas aparecem com um aviso). */
  ocultarDesatualizadas: boolean;
  /** Idem para as de gabarito discutível. */
  ocultarDiscutiveis: boolean;
  /**
   * Pasta onde o app grava sozinho o arquivo de opiniões sobre as videoaulas a cada opinião dada
   * (ex.: uma pasta do Google Drive), para a curadoria mensal ler. Vazio: só pelo botão em Ajustes.
   */
  videoaulasPasta: string;
}
export type Intensidade = "leve" | "padrao" | "intensiva";
export type Tutorial = "geral" | "semestre" | "treino";
export type Modo = "semestre" | "treino";
export type UsoBancasAlvo = "priorizar" | "so" | "ignorar";
/** Links padrão do banco de questões no Google Drive (atualização pela internet). */
export const LINK_BANCO_PADRAO = "https://drive.google.com/file/d/1KkSdbbCHXXlbGyiy8LS7GX3En5tVoB-p/view?usp=drive_link";
export const LINK_VERSAO_PADRAO = "https://drive.google.com/file/d/1TOBr40PWI8FC-SF289dy6bchGaMo5Ft2/view?usp=drive_link";
const AJUSTES_PADRAO: Ajustes = { usoBancasAlvo: "priorizar", cardsDosErros: false, novosPorDia: 20, intensidade: "padrao", provasGuiamCards: false, nome: "", metaQuestoes: 20, modo: null, bancoLinkArquivo: LINK_BANCO_PADRAO, bancoLinkVersao: LINK_VERSAO_PADRAO, bancoVersao: null, calendarioIcs: "", tutoriais: {}, provasAlvoSincronizadas: true, atualizarAppSozinho: true, ocultarDesatualizadas: false, ocultarDiscutiveis: false, videoaulasPasta: "" };

export async function obterAjustes(db: Db): Promise<Ajustes> {
  const [c] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = 'ajustes'");
  const salvo = (c ? JSON.parse(c.valor) : {}) as Partial<Ajustes> & { priorizarBancasNoTema?: boolean; soBancasAlvoNosTopicos?: boolean };
  // Versões antigas guardavam duas opções separadas: viram a opção única.
  if (!salvo.usoBancasAlvo && (salvo.priorizarBancasNoTema !== undefined || salvo.soBancasAlvoNosTopicos !== undefined)) {
    salvo.usoBancasAlvo = salvo.priorizarBancasNoTema === false ? "ignorar" : salvo.soBancasAlvoNosTopicos ? "so" : "priorizar";
  }
  delete salvo.priorizarBancasNoTema; delete salvo.soBancasAlvoNosTopicos;
  // Link em branco volta ao padrão (os links do Drive do banco oficial).
  if (!salvo.bancoLinkArquivo?.trim()) delete salvo.bancoLinkArquivo;
  if (!salvo.bancoLinkVersao?.trim()) delete salvo.bancoLinkVersao;
  return { ...AJUSTES_PADRAO, ...salvo };
}

/** Marca um tutorial como visto (não aparece mais sozinho). */
export async function marcarTutorialVisto(db: Db, t: Tutorial): Promise<Ajustes> {
  const a = await obterAjustes(db);
  return salvarAjustes(db, { tutoriais: { ...a.tutoriais, [t]: true } });
}

export async function salvarAjustes(db: Db, mudancas: Partial<Ajustes>): Promise<Ajustes> {
  const novos = { ...(await obterAjustes(db)), ...mudancas };
  await db.execute(
    "INSERT INTO config (chave, valor) VALUES ('ajustes', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor",
    [JSON.stringify(novos)],
  );
  return novos;
}

// ---------- Dias de uso ----------

/** Data local no formato AAAA-MM-DD. */
export const dataLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Marca o dia de hoje como dia de uso e devolve quantos dias seguidos (terminando hoje) o app foi usado. */
export async function registrarUso(db: Db, agora = new Date()): Promise<number> {
  const [c] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = 'dias_de_uso'");
  const dias = new Set<string>(c ? (JSON.parse(c.valor) as string[]) : []);
  dias.add(dataLocal(agora));
  // Guarda só os últimos 400 dias.
  const lista = [...dias].sort().slice(-400);
  await db.execute(
    "INSERT INTO config (chave, valor) VALUES ('dias_de_uso', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor",
    [JSON.stringify(lista)],
  );
  let seguidos = 0;
  const d = new Date(agora);
  while (dias.has(dataLocal(d))) { seguidos++; d.setDate(d.getDate() - 1); }
  return seguidos;
}

/** Saudação pela hora local. */
export const saudacao = (agora = new Date()) => (agora.getHours() < 5 ? "Boa noite" : agora.getHours() < 12 ? "Bom dia" : agora.getHours() < 18 ? "Boa tarde" : "Boa noite");
