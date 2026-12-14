import type { Db } from "./tipos";
import type { Candidata } from "../simulado/planejar";
import { normalizar, obterAjustes } from "./repo";
import seedTopicos from "./topicos-seed.json";
import type { QuestaoNova } from "../importar/colar";
import { normalizarBanca } from "../importar/colar";
import { registrarResultadoNaRevisao } from "./revisao-questoes";

/** Nomes do banco que mudaram na árvore do app. */
const NOME_NO_APP: Record<string, string> = { Obstetricia: "Obstetrícia", Otorrinologia: "Otorrinolaringologia" };
export const especialidadeNoApp = (nome: string) => NOME_NO_APP[nome] ?? nome;

/** Temas cujo nome no banco está truncado e foi corrigido na árvore do app (banco → app). */
const TEMA_NO_APP: Record<string, string> = { "Derma. infecciosas": "Dermatoses infecciosas", "Leishmaniose teg": "Leishmaniose tegumentar" };
const TEMA_NO_BANCO: Record<string, string> = Object.fromEntries(Object.entries(TEMA_NO_APP).map(([b, a]) => [a, b]));
export const temaNoApp = (nome: string) => TEMA_NO_APP[nome] ?? nome;
export const temaNoBanco = (nome: string) => TEMA_NO_BANCO[nome] ?? nome;
/** "Especialidade › Tema" como o app escreve, a partir dos nomes do banco. */
export const caminhoNoApp = (materia: string, topico: string) => `${especialidadeNoApp(materia)} › ${temaNoApp(topico)}`;

/** Grandes áreas do banco que correspondem a uma só especialidade (para questões sem tópico). */
const AREA_PARA_ESPECIALIDADE: Record<string, string> = {
  Cirurgia: "Cirurgia", Ginecologia: "Ginecologia", Obstetrícia: "Obstetrícia", Pediatria: "Pediatria", "Medicina Preventiva": "Medicina Preventiva",
};

const ESPECIALIDADES_APP = new Set((seedTopicos as { especialidade: string }[]).map((e) => especialidadeNoApp(e.especialidade)));

export interface Questao {
  id: number;
  ref: string;                         // código da Estratégia ou 'id:N'
  enunciado: string;
  tipo: "multipla_escolha" | "certo_errado" | "discursiva";
  gabarito: string | null;
  banca: string | null;
  ano: number | null;
  area: string | null;
  tem_imagem: number;
  alternativas: { letra: string; texto: string }[];
  topicos: string[];                   // "Cardiologia › Síncope"
  /** Sem banca oficial: banca e ano deduzidos pelo banco (tabela questao_banca_inferida), mostrados como "provável". */
  bancaProvavel?: { banca: string; ano: number } | null;
  /** O tema veio do classificador automático (mostrado como "tema sugerido"). */
  temaSugerido?: boolean;
  /** estrategia, usuario, claude (inédita gerada por IA) ou web. */
  origem?: string;
  /** Gabarito desatualizado ou discutível frente às fontes atuais (tabela questao_avisos do banco). */
  aviso?: AvisoGabarito | null;
  /** Comentários/explicações guardados no banco (as inéditas sempre trazem um). */
  comentarios?: Comentario[];
}

/** Questão inédita gerada por IA: mostra o selo "Inédita (IA)" e não entra nas estatísticas por banca. */
export const ehInedita = (q: { origem?: string | null }) => q.origem === ORIGEM_IA;

const temInferida = new WeakMap<Db, Promise<boolean>>();
/** O banco tem a tabela de bancas prováveis (questao_banca_inferida)? */
function bancoTemInferida(banco: Db): Promise<boolean> {
  let p = temInferida.get(banco);
  if (!p) {
    p = banco.select<{ n: number }>("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'questao_banca_inferida'").then((r) => r[0]?.n > 0).catch(() => false);
    temInferida.set(banco, p);
  }
  return p;
}

export interface Filtro {
  /** Especialidades (nome no app). Vazio = todas. */
  especialidades?: string[];
  /** Tópicos: pares especialidade/tópico (nomes do app); tópico "" = a especialidade inteira. Vazio = sem filtro. */
  topicos?: { especialidade: string; topico: string }[];
  /** Incluir discursivas. Padrão: não. */
  discursivas?: boolean;
  /** Questões inéditas geradas por IA (origem 'claude'): fora (padrão) ou só elas. */
  ineditas?: "fora" | "so";
}

/** Origem das questões inéditas geradas por IA no banco. */
export const ORIGEM_IA = "claude";

export const refDaQuestao = (q: { id: number; codigo_ext: string | null }) => q.codigo_ext ?? `id:${q.id}`;

/**
 * Lista as questões candidatas (só metadados) que passam no filtro.
 * Cada questão aparece uma vez; a especialidade é a do primeiro tópico (ou da grande área).
 */
export async function listarCandidatas(banco: Db, filtro: Filtro = {}): Promise<(Candidata & { ref: string })[]> {
  const linhas = await banco.select<{ id: number; codigo_ext: string | null; banca: string | null; ano: number | null; area: string | null; materia: string | null; topico: string | null; tipo: string; origem: string | null }>(
    `SELECT q.id, q.codigo_ext, q.banca, q.ano, q.area, q.tipo, q.origem, m.nome AS materia, t.nome AS topico
       FROM questoes q
       LEFT JOIN questao_topicos qt ON qt.questao_id = q.id
       LEFT JOIN topicos t ON t.id = qt.topico_id
       LEFT JOIN materias m ON m.id = t.materia_id
      ORDER BY q.id`,
  );
  const esp = filtro.especialidades?.length ? new Set(filtro.especialidades) : null;
  const tops = filtro.topicos?.length ? new Set(filtro.topicos.filter((t) => t.topico).map((t) => `${t.especialidade}|${normalizar(t.topico)}`)) : null;
  const topicoApp = (t: string | null) => (t ? temaNoApp(t) : t);
  const inteiras = new Set((filtro.topicos ?? []).filter((t) => !t.topico).map((t) => t.especialidade));
  const porId = new Map<number, Candidata & { ref: string; passa: boolean }>();
  for (const l of linhas) {
    if (!filtro.discursivas && l.tipo === "discursiva") continue;
    if ((l.origem === ORIGEM_IA) !== (filtro.ineditas === "so")) continue;
    const e = l.materia ? especialidadeNoApp(l.materia)
      : (l.area && (AREA_PARA_ESPECIALIDADE[l.area] ?? (ESPECIALIDADES_APP.has(l.area) ? l.area : ""))) || "";
    const porTema = !filtro.topicos?.length || inteiras.has(e) || (!!l.topico && !!tops?.has(`${e}|${normalizar(topicoApp(l.topico)!)}`));
    const passa = (!esp || esp.has(e)) && porTema;
    const atual = porId.get(l.id);
    if (atual) { if (passa && !atual.passa) Object.assign(atual, { especialidade: e, caminho: `${e} › ${topicoApp(l.topico)}`, passa }); continue; }
    porId.set(l.id, {
      id: l.id, ref: refDaQuestao(l), banca: l.banca ?? "", ano: l.ano, especialidade: e, area: l.area,
      caminho: l.topico ? `${e} › ${topicoApp(l.topico)}` : e, passa,
    });
  }
  return [...porId.values()].filter((c) => c.passa).map(({ passa: _, ...c }) => c);
}

// ---------- Avisos de gabarito e questões ocultas ----------

export type TipoAviso = "gabarito_desatualizado" | "gabarito_discutivel";
export interface AvisoGabarito { tipo: TipoAviso; motivo: string; fonte: string | null }
export const NOME_DO_AVISO: Record<TipoAviso, string> = { gabarito_desatualizado: "Gabarito desatualizado", gabarito_discutivel: "Gabarito discutível" };

/** Aviso da questão, se houver. Bancos antigos não têm a tabela: sem aviso. */
export async function avisoDaQuestao(banco: Db, id: number): Promise<AvisoGabarito | null> {
  const [a] = await banco.select<AvisoGabarito>("SELECT tipo, motivo, fonte FROM questao_avisos WHERE questao_id = ?", [id]).catch(() => []);
  return a ?? null;
}

/** Refs das questões com aviso, por tipo. */
export async function refsComAviso(banco: Db): Promise<Map<string, TipoAviso>> {
  const linhas = await banco.select<{ id: number; codigo_ext: string | null; tipo: TipoAviso }>(
    "SELECT q.id, q.codigo_ext, a.tipo FROM questao_avisos a JOIN questoes q ON q.id = a.questao_id").catch(() => []);
  return new Map(linhas.map((l) => [refDaQuestao(l), l.tipo]));
}

/** Questões que o usuário ocultou uma a uma (no estudo.db, pela ref, para sobreviver às atualizações do banco). */
export async function questoesOcultadas(db: Db): Promise<string[]> {
  const [c] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = 'questoes_ocultas'");
  return c ? (JSON.parse(c.valor) as string[]) : [];
}

export async function ocultarQuestao(db: Db, ref: string, ocultar = true): Promise<void> {
  const atuais = new Set(await questoesOcultadas(db));
  if (ocultar) atuais.add(ref); else atuais.delete(ref);
  await db.execute("INSERT INTO config (chave, valor) VALUES ('questoes_ocultas', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", [JSON.stringify([...atuais])]);
}

export async function reexibirTodas(db: Db): Promise<void> {
  await db.execute("DELETE FROM config WHERE chave = 'questoes_ocultas'");
}

/** Tudo o que fica fora das listas e simulados: as ocultadas à mão e, conforme os Ajustes, as com aviso de gabarito. */
export async function refsOcultas(db: Db, banco: Db, op: { ocultarDesatualizadas: boolean; ocultarDiscutiveis: boolean }): Promise<Set<string>> {
  const fora = new Set(await questoesOcultadas(db));
  if (op.ocultarDesatualizadas || op.ocultarDiscutiveis) {
    for (const [ref, tipo] of await refsComAviso(banco)) {
      if ((tipo === "gabarito_desatualizado" && op.ocultarDesatualizadas) || (tipo === "gabarito_discutivel" && op.ocultarDiscutiveis)) fora.add(ref);
    }
  }
  return fora;
}

/** Tira das candidatas as questões ocultas (ver refsOcultas), conforme os Ajustes. */
export async function semOcultas<T extends { ref: string }>(db: Db, banco: Db, cands: T[]): Promise<T[]> {
  const fora = await refsOcultas(db, banco, await obterAjustes(db));
  return fora.size ? cands.filter((c) => !fora.has(c.ref)) : cands;
}

/** Comentário de uma questão. Os escritos por IA trazem a fonte em que se basearam. */
export interface Comentario {
  texto: string;
  fonte?: { titulo: string; url: string | null; consultada: boolean } | null;
}

/** Lê os comentários; bancos antigos não têm as colunas de fonte, então cai para só o texto. */
export async function lerComentarios(banco: Db, id: number): Promise<Comentario[]> {
  type Linha = { texto: string; fonte_titulo?: string | null; fonte_url?: string | null; fonte_consultada?: number | null };
  const linhas = await banco.select<Linha>("SELECT texto, fonte_titulo, fonte_url, fonte_consultada FROM comentarios WHERE questao_id = ? ORDER BY rowid", [id])
    .catch(() => banco.select<Linha>("SELECT texto FROM comentarios WHERE questao_id = ? ORDER BY rowid", [id]))
    .catch(() => [] as Linha[]);
  return linhas.map((l) => ({
    texto: l.texto,
    fonte: l.fonte_titulo || l.fonte_url ? { titulo: l.fonte_titulo || l.fonte_url!, url: l.fonte_url ?? null, consultada: l.fonte_consultada !== 0 } : null,
  }));
}

export async function obterQuestao(banco: Db, id: number): Promise<Questao | null> {
  const [q] = await banco.select<Omit<Questao, "ref" | "alternativas" | "topicos"> & { codigo_ext: string | null }>(
    "SELECT id, codigo_ext, enunciado, tipo, gabarito, banca, ano, area, tem_imagem, origem FROM questoes WHERE id = ?", [id],
  );
  if (!q) return null;
  const alternativas = await banco.select<{ letra: string; texto: string }>("SELECT letra, texto FROM alternativas WHERE questao_id = ? ORDER BY letra", [id]);
  const tops = await banco.select<{ materia: string; topico: string; confianca: string }>(
    "SELECT m.nome AS materia, t.nome AS topico, qt.confianca FROM questao_topicos qt JOIN topicos t ON t.id = qt.topico_id JOIN materias m ON m.id = t.materia_id WHERE qt.questao_id = ?", [id],
  );
  const { codigo_ext, ...resto } = q;
  const comentarios = await lerComentarios(banco, id);
  const aviso = await avisoDaQuestao(banco, id);
  const [prov] = !q.banca && q.origem !== ORIGEM_IA && (await bancoTemInferida(banco))
    ? await banco.select<{ banca: string; ano: number }>("SELECT banca, ano FROM questao_banca_inferida WHERE questao_id = ?", [id]) : [];
  return { ...resto, comentarios, aviso, temaSugerido: tops.length > 0 && tops.every((t) => t.confianca === "automatica"), bancaProvavel: prov ?? null, ref: refDaQuestao({ id, codigo_ext }), alternativas, topicos: tops.map((t) => caminhoNoApp(t.materia, t.topico)) };
}

/** Quantas questões o banco tem por especialidade (para os filtros). */
export async function contarPorEspecialidade(banco: Db): Promise<Record<string, number>> {
  const cs = await listarCandidatas(banco);
  const r: Record<string, number> = {};
  for (const c of cs) if (c.especialidade) r[c.especialidade] = (r[c.especialidade] ?? 0) + 1;
  return r;
}

// ---------- Tentativas (no estudo.db) ----------

export async function registrarTentativa(db: Db, t: { ref: string; banca: string | null; especialidade: string; resposta: string | null; acertou: boolean; modo: string; comGabarito?: boolean }): Promise<void> {
  await db.execute(
    "INSERT INTO tentativas (questao_ref, banca, especialidade, resposta, acertou, modo) VALUES (?, ?, ?, ?, ?, ?)",
    [t.ref, t.banca, t.especialidade, t.resposta, t.acertou ? 1 : 0, t.modo],
  );
  // Questão com resposta marcada entra na revisão espaçada se errou; sem resposta (discursiva, "ver gabarito") não conta.
  if (t.resposta !== null && t.comGabarito !== false) await registrarResultadoNaRevisao(db, t.ref, t.acertou);
}

/** Referências das questões já respondidas. */
export async function questoesFeitas(db: Db): Promise<Set<string>> {
  const r = await db.select<{ questao_ref: string }>("SELECT DISTINCT questao_ref FROM tentativas");
  return new Set(r.map((x) => x.questao_ref));
}

export async function desempenho(db: Db): Promise<{ especialidade: string; feitas: number; acertos: number }[]> {
  return db.select(
    "SELECT especialidade, COUNT(*) AS feitas, SUM(acertou) AS acertos FROM tentativas GROUP BY especialidade ORDER BY feitas DESC",
  );
}

// ---------- Importar questões novas ----------


const NOME_NO_BANCO: Record<string, string> = Object.fromEntries(Object.entries(NOME_NO_APP).map(([b, a]) => [a, b]));

async function sha256(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Chave para achar a mesma questão escrita com espaços ou acentos diferentes. */
export const chaveDoEnunciado = (e: string) => normalizar(e).replace(/[^a-z0-9]/g, "");

/** Procura no banco uma questão com o mesmo código ou o mesmo enunciado. */
export async function acharDuplicada(banco: Db, q: Pick<QuestaoNova, "enunciado" | "codigoExt">): Promise<number | null> {
  if (q.codigoExt) {
    const [r] = await banco.select<{ id: number }>("SELECT id FROM questoes WHERE codigo_ext = ?", [q.codigoExt]);
    if (r) return r.id;
  }
  const chave = chaveDoEnunciado(q.enunciado);
  // Filtra por uma palavra longa do começo do texto e confere a chave completa (ignora espaços e pontuação).
  const palavra = q.enunciado.split(/[^\p{L}\p{N}]+/u).slice(0, 12).sort((a, b) => b.length - a.length)[0] ?? "";
  const cands = await banco.select<{ id: number; enunciado: string }>("SELECT id, enunciado FROM questoes WHERE enunciado LIKE ?", [`%${palavra.replace(/[%_]/g, "")}%`]);
  return cands.find((c) => chaveDoEnunciado(c.enunciado) === chave)?.id ?? null;
}

export async function idDoTopicoNoBanco(banco: Db, especialidade: string, topico: string): Promise<number> {
  const materia = NOME_NO_BANCO[especialidade] ?? especialidade;
  await banco.execute("INSERT INTO materias (nome) VALUES (?) ON CONFLICT (nome) DO NOTHING", [materia]);
  const [m] = await banco.select<{ id: number }>("SELECT id FROM materias WHERE nome = ?", [materia]);
  const nome = temaNoBanco(topico);
  await banco.execute("INSERT INTO topicos (materia_id, nome) VALUES (?, ?) ON CONFLICT (materia_id, nome) DO NOTHING", [m.id, nome]);
  const [t] = await banco.select<{ id: number }>("SELECT id FROM topicos WHERE materia_id = ? AND nome = ?", [m.id, nome]);
  return t.id;
}

export interface ResultadoImportacao { novas: number; duplicadas: number; ids: number[] }

/**
 * Grava questões novas no banco com origem = 'usuario'. Pula as que já existem (mesmo código
 * da Estratégia ou mesmo enunciado). `fonte` identifica o lote (nome do PDF, "colado", "formulário").
 */
export async function importarQuestoes(
  banco: Db,
  questoes: QuestaoNova[],
  opcoes: { fonte: string; topicos?: { especialidade: string; topico: string }[]; area?: string | null },
): Promise<ResultadoImportacao> {
  const r: ResultadoImportacao = { novas: 0, duplicadas: 0, ids: [] };
  if (!questoes.length) return r;
  const assinatura = await sha256(questoes.map((q) => chaveDoEnunciado(q.enunciado)).join("|"));
  const [jaVeio] = await banco.select<{ id: number }>("SELECT id FROM fontes WHERE sha256 = ?", [assinatura]);
  let fonteId = jaVeio?.id;
  if (!fonteId) {
    await banco.execute("INSERT INTO fontes (tipo, arquivo, sha256) VALUES ('usuario', ?, ?)", [opcoes.fonte, assinatura]);
    [{ id: fonteId }] = await banco.select<{ id: number }>("SELECT id FROM fontes WHERE sha256 = ?", [assinatura]);
  }
  const topicoIds = [];
  for (const t of opcoes.topicos ?? []) if (t.topico) topicoIds.push(await idDoTopicoNoBanco(banco, t.especialidade, t.topico));
  // Especialidade inteira (sem tópico): fica registrada como a área da questão.
  const areaDaEspecialidade = (opcoes.topicos ?? []).find((t) => !t.topico)?.especialidade ?? null;

  for (const [n, q] of questoes.entries()) {
    if (await acharDuplicada(banco, q)) { r.duplicadas++; continue; }
    const tipo = q.alternativas.length === 0 ? "discursiva" : q.alternativas.length === 2 && /^certo|^errado/i.test(q.alternativas[0].texto) ? "certo_errado" : "multipla_escolha";
    await banco.execute(
      "INSERT INTO questoes (codigo_ext, enunciado, tipo, gabarito, banca, ano, area, tem_imagem, origem) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'usuario')",
      [q.codigoExt ?? null, q.enunciado.trim(), tipo, q.gabarito, q.banca ? normalizarBanca(q.banca) : null, q.ano, opcoes.area ?? areaDaEspecialidade, q.temImagem ? 1 : 0],
    );
    const [{ id }] = await banco.select<{ id: number }>("SELECT MAX(id) AS id FROM questoes");
    for (const a of q.alternativas) await banco.execute("INSERT INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)", [id, a.letra, a.texto.trim()]);
    for (const t of topicoIds) await banco.execute("INSERT OR IGNORE INTO questao_topicos (questao_id, topico_id, confianca) VALUES (?, ?, 'manual')", [id, t]);
    await banco.execute("INSERT OR IGNORE INTO questao_fontes (questao_id, fonte_id, numero) VALUES (?, ?, ?)", [id, fonteId, n + 1]);
    await banco.execute("INSERT INTO questoes_fts (rowid, enunciado, alternativas, tags) VALUES (?, ?, ?, ?)",
      [id, q.enunciado, q.alternativas.map((a) => a.texto).join(" "), (q.tags ?? []).join(" ")]);
    r.novas++; r.ids.push(id);
  }
  return r;
}


// ---------- Ver e corrigir as questões de um tema ----------

export interface ResumoQuestao { id: number; ref: string; banca: string | null; ano: number | null; enunciado: string; gabarito: string | null; origem: string; revisada: number; tags: string[]; bancaProvavel?: string | null; anoProvavel?: number | null; sugerido?: boolean }

/** Questões de um tema ("Especialidade", "Tópico"), mais recentes primeiro. */
export async function questoesDoTema(banco: Db, especialidade: string, topico: string): Promise<ResumoQuestao[]> {
  const materia = NOME_NO_BANCO[especialidade] ?? especialidade;
  const inf = await bancoTemInferida(banco);
  const linhas = await banco.select<Omit<ResumoQuestao, "tags"> & { codigo_ext: string | null; topico: string; tags: string | null }>(
    `SELECT q.id, q.codigo_ext, q.banca, q.ano, q.enunciado, q.gabarito, q.origem, q.revisada, t.nome AS topico, qt.confianca = 'automatica' AS sugerido,
            ${inf ? "(SELECT i.banca FROM questao_banca_inferida i WHERE i.questao_id = q.id AND q.banca IS NULL) AS bancaProvavel, (SELECT i.ano FROM questao_banca_inferida i WHERE i.questao_id = q.id AND q.banca IS NULL) AS anoProvavel," : ""}
            (SELECT group_concat(tg.nome, '|') FROM questao_tags x JOIN tags tg ON tg.id = x.tag_id WHERE x.questao_id = q.id) AS tags
       FROM questao_topicos qt JOIN topicos t ON t.id = qt.topico_id JOIN materias m ON m.id = t.materia_id JOIN questoes q ON q.id = qt.questao_id
      WHERE m.nome = ? ORDER BY q.ano DESC, q.id`, [materia]);
  const alvo = normalizar(topico);
  return linhas.filter((l) => normalizar(temaNoApp(l.topico)) === alvo).map(({ codigo_ext, topico: _t, tags, ...r }) => ({ ...r, tags: tags ? tags.split("|") : [], ref: refDaQuestao({ id: r.id, codigo_ext }) }));
}

/** Corrige uma questão (enunciado, alternativas, gabarito, banca, ano). Fica marcada como revisada. */
export async function editarQuestao(banco: Db, id: number, q: { enunciado: string; alternativas: { letra: string; texto: string }[]; gabarito: string | null; banca: string | null; ano: number | null }): Promise<void> {
  if (!q.enunciado.trim()) throw new Error("O enunciado não pode ficar vazio.");
  if (q.gabarito && !q.alternativas.some((a) => a.letra === q.gabarito)) throw new Error("O gabarito precisa ser uma das alternativas.");
  await banco.execute(
    "UPDATE questoes SET enunciado = ?, gabarito = ?, banca = ?, ano = ?, revisada = 1, atualizado_em = datetime('now') WHERE id = ?",
    [q.enunciado.trim(), q.gabarito, q.banca ? normalizarBanca(q.banca) : null, q.ano, id],
  );
  await banco.execute("DELETE FROM alternativas WHERE questao_id = ?", [id]);
  for (const a of q.alternativas.filter((x) => x.texto.trim())) await banco.execute("INSERT INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)", [id, a.letra, a.texto.trim()]);
}

/** Tira a questão de um tema (ela continua no banco, nos outros temas). */
export async function tirarDoTema(banco: Db, questaoId: number, especialidade: string, topico: string): Promise<void> {
  const t = await idDoTopicoNoBanco(banco, especialidade, topico);
  await banco.execute("DELETE FROM questao_topicos WHERE questao_id = ? AND topico_id = ?", [questaoId, t]);
}

/** Põe a questão em (mais) um tema. */
export async function colocarNoTema(banco: Db, questaoId: number, especialidade: string, topico: string): Promise<void> {
  const t = await idDoTopicoNoBanco(banco, especialidade, topico);
  await banco.execute("INSERT OR IGNORE INTO questao_topicos (questao_id, topico_id, confianca) VALUES (?, ?, 'manual')", [questaoId, t]);
}

/** Todos os temas do banco, como "Especialidade › Tópico" (para os marcadores de frequência). */
export async function temasDoBanco(banco: Db): Promise<{ especialidade: string; caminho: string }[]> {
  const linhas = await banco.select<{ materia: string; topico: string }>("SELECT m.nome AS materia, t.nome AS topico FROM topicos t JOIN materias m ON m.id = t.materia_id");
  return linhas.map((l) => ({ especialidade: especialidadeNoApp(l.materia), caminho: caminhoNoApp(l.materia, l.topico) }));
}

// ---------- Inéditas (IA) ----------

/** Questões reais em que uma inédita se baseou (tabela questao_sementes; banco antigo: nenhuma). */
export async function sementesDaQuestao(banco: Db, id: number): Promise<{ id: number; banca: string | null; ano: number | null; inicio: string }[]> {
  return banco.select<{ id: number; banca: string | null; ano: number | null; inicio: string }>(
    `SELECT q.id, q.banca, q.ano, substr(q.enunciado, 1, 140) AS inicio FROM questao_sementes s JOIN questoes q ON q.id = s.semente_id
      WHERE s.questao_id = ? ORDER BY q.ano DESC, q.id`, [id],
  ).catch(() => []);
}

/** Quantas inéditas o banco tem e de quantos temas. */
export async function resumoIneditas(banco: Db): Promise<{ total: number; temas: number }> {
  const [r] = await banco.select<{ total: number; temas: number }>(
    `SELECT count(DISTINCT q.id) AS total, count(DISTINCT qt.topico_id) AS temas FROM questoes q LEFT JOIN questao_topicos qt ON qt.questao_id = q.id WHERE q.origem = ?`, [ORIGEM_IA],
  );
  return r ?? { total: 0, temas: 0 };
}

// ---------- Erros reportados (no estudo.db) ----------

export async function reportarErro(db: Db, ref: string, motivo: string, texto: string): Promise<void> {
  await db.execute("INSERT INTO reportes (questao_ref, motivo, texto) VALUES (?, ?, ?)", [ref, motivo, texto.trim() || null]);
}

/** Questões com erro reportado: saem dos próximos simulados. */
export async function questoesReportadas(db: Db): Promise<Set<string>> {
  return new Set((await db.select<{ questao_ref: string }>("SELECT DISTINCT questao_ref FROM reportes")).map((r) => r.questao_ref));
}
