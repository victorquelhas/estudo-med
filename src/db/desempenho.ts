import type { Db } from "./tipos";
import type { Card } from "./flashcards";
import { criarCardDoErro } from "./flashcards";
import { especialidadeNoApp, obterQuestao } from "./questoes";
import { dataLocal, normalizar } from "./repo";
import { topicoPorCaminho, type Cand } from "./materias";

/*
 * Monitor de desempenho. Tudo é calculado do que já está no estudo.db (tentativas e revisões):
 * nada novo é gravado, a não ser os cards de erro que o usuário pede para gerar.
 */

export interface Tentativa { ref: string; acertou: boolean; resposta: string | null; quando: Date; caminhos: string[] }
export interface Revisao { cardId: number; guid: string; nota: number; quando: Date; caminho: string | null }

/** "2026-12-13 04:00:00" (datetime('now') do SQLite, em UTC) ou ISO → Date. */
export const dataDoBanco = (s: string) => new Date(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);
const chave = (caminho: string) => normalizar(caminho.normalize("NFC"));

/** Temas ("Especialidade › Tópico") de cada questão respondida, pelo código ou id:N. */
export async function temasDasRefs(banco: Db, refs: string[]): Promise<Map<string, string[]>> {
  const r = new Map<string, string[]>();
  for (let i = 0; i < refs.length; i += 400) {
    const lote = refs.slice(i, i + 400);
    const ids = lote.filter((x) => x.startsWith("id:")).map((x) => Number(x.slice(3)));
    const codigos = lote.filter((x) => !x.startsWith("id:"));
    const linhas = await banco.select<{ id: number; codigo_ext: string | null; materia: string; topico: string }>(
      `SELECT q.id, q.codigo_ext, m.nome AS materia, t.nome AS topico
         FROM questoes q JOIN questao_topicos qt ON qt.questao_id = q.id JOIN topicos t ON t.id = qt.topico_id JOIN materias m ON m.id = t.materia_id
        WHERE q.id IN (${ids.map(() => "?").join(",") || "NULL"}) OR q.codigo_ext IN (${codigos.map(() => "?").join(",") || "NULL"})`,
      [...ids, ...codigos],
    );
    const pedidas = new Set(lote);
    for (const l of linhas) {
      const caminho = `${especialidadeNoApp(l.materia)} › ${l.topico}`.normalize("NFC");
      for (const ref of [l.codigo_ext, `id:${l.id}`]) {
        if (!ref || !pedidas.has(ref)) continue;
        const lista = r.get(ref) ?? [];
        if (!lista.includes(caminho)) lista.push(caminho);
        r.set(ref, lista);
      }
    }
  }
  return r;
}

/** Caminho "Especialidade › Tópico" de cada tópico do app (para os cards ligados a um tema). */
async function caminhosDosTopicos(db: Db): Promise<Map<number, string>> {
  const linhas = await db.select<{ id: number; nome: string; pai: string | null }>(
    "SELECT t.id, t.nome, p.nome AS pai FROM topicos t LEFT JOIN topicos p ON p.id = t.pai_id");
  return new Map(linhas.filter((l) => l.pai).map((l) => [l.id, `${l.pai} › ${l.nome}`.normalize("NFC")]));
}

/** Lê o histórico: as tentativas (com os temas, se houver banco) e as revisões de cards. */
export async function lerHistorico(db: Db, banco: Db | null): Promise<{ tentativas: Tentativa[]; revisoes: Revisao[] }> {
  const ts = await db.select<{ ref: string; acertou: number; resposta: string | null; quando: string }>(
    "SELECT questao_ref AS ref, acertou, resposta, respondida_em AS quando FROM tentativas ORDER BY id");
  const temas = banco ? await temasDasRefs(banco, [...new Set(ts.map((t) => t.ref))]) : new Map<string, string[]>();
  const topicos = await caminhosDosTopicos(db);
  const rs = await db.select<{ card_id: number; guid: string; nota: number; quando: string; topico_id: number | null }>(
    "SELECT r.card_id, c.guid, r.nota, r.revisado_em AS quando, c.topico_id FROM revisoes r JOIN cards c ON c.id = r.card_id ORDER BY r.id");
  return {
    tentativas: ts.map((t) => ({ ref: t.ref, acertou: !!t.acertou, resposta: t.resposta, quando: dataDoBanco(t.quando), caminhos: temas.get(t.ref) ?? [] })),
    revisoes: rs.map((r) => ({ cardId: r.card_id, guid: r.guid, nota: r.nota, quando: dataDoBanco(r.quando), caminho: r.topico_id ? topicos.get(r.topico_id) ?? null : null })),
  };
}

// ---------- Cálculo ----------

export type Classe = "forte" | "melhorar" | "fraco" | "pouco";

export interface TemaDesempenho {
  caminho: string; especialidade: string; topico: string;
  feitas: number; acertos: number;
  /** Últimos 14 dias e antes disso (para a tendência). */
  recentes: { feitas: number; acertos: number }; anteriores: { feitas: number; acertos: number };
  /** Diferença, em pontos percentuais, entre o acerto recente e o anterior (null sem dados nos dois). */
  tendencia: number | null;
  cards: { revisoes: number; lembrou: number };
  /** Questões cuja última resposta foi errada (para refazer e virar card). */
  erradas: string[];
  /** Taxa usada para classificar (das questões; sem questões suficientes, dos cards). */
  taxa: number | null;
  classe: Classe;
  ultima: Date | null;
}

export interface Contagem { feitas: number; acertos: number }
export interface Dia { dia: string; questoes: number; acertos: number; cards: number }

export interface Relatorio {
  questoes: Contagem;
  cards: { revisoes: number; lembrou: number; distintos: number };
  /** Últimos 7 dias e os 7 antes deles. */
  semana: Contagem; semanaAnterior: Contagem;
  cardsSemana: number;
  /** Dias seguidos com estudo (questão ou card), terminando hoje ou ontem. */
  sequencia: number;
  diasAtivos30: number;
  porDia: Dia[];
  areas: (Contagem & { nome: string })[];
  temas: TemaDesempenho[];
  fortes: TemaDesempenho[]; fracos: TemaDesempenho[]; melhorar: TemaDesempenho[]; pouco: TemaDesempenho[];
}

/** Mínimo de questões num tema para ele ser classificado; sem isso, mínimo de revisões de cards. */
export const MINIMO_QUESTOES = 3;
export const MINIMO_REVISOES = 5;
const taxa = (c: Contagem) => (c.feitas ? c.acertos / c.feitas : 0);
const DIA = 86400000;

/**
 * Classifica um tema: forte (≥ 75%, sem queda forte), fraco (< 50%), a melhorar (o meio,
 * ou forte que caiu 20 pontos ou mais nas últimas duas semanas) e pouco treinado.
 */
export function classificar(t: Pick<TemaDesempenho, "feitas" | "acertos" | "cards" | "tendencia">): { classe: Classe; taxa: number | null } {
  const tx = t.feitas >= MINIMO_QUESTOES ? t.acertos / t.feitas : t.cards.revisoes >= MINIMO_REVISOES ? t.cards.lembrou / t.cards.revisoes : null;
  if (tx === null) return { classe: "pouco", taxa: null };
  if (tx < 0.5) return { classe: "fraco", taxa: tx };
  if (tx >= 0.75 && !(t.tendencia !== null && t.tendencia <= -20)) return { classe: "forte", taxa: tx };
  return { classe: "melhorar", taxa: tx };
}

/** Dias seguidos com estudo até hoje (ou até ontem, se hoje ainda não teve). */
export function diasSeguidos(dias: Set<string>, agora = new Date()): number {
  const d = new Date(agora);
  if (!dias.has(dataLocal(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (dias.has(dataLocal(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/**
 * Monta o relatório. `caminhos` limita aos temas do semestre (null = tudo, o global da residência);
 * `guids` limita os cards (os das matérias do semestre).
 */
export function calcularRelatorio(
  h: { tentativas: Tentativa[]; revisoes: Revisao[] },
  { caminhos = null, guids = null, agora = new Date() }: { caminhos?: string[] | null; guids?: Set<string> | null; agora?: Date } = {},
): Relatorio {
  const escopo = caminhos ? new Map(caminhos.map((c) => [chave(c), c.normalize("NFC")])) : null;
  const tentativas = escopo ? h.tentativas.filter((t) => t.caminhos.some((c) => escopo.has(chave(c)))) : h.tentativas;
  const revisoes = guids ? h.revisoes.filter((r) => guids.has(r.guid)) : h.revisoes;

  const temas = new Map<string, TemaDesempenho>();
  const tema = (caminho: string) => {
    const k = chave(caminho);
    let t = temas.get(k);
    if (!t) {
      const [especialidade, topico = ""] = caminho.split(" › ");
      t = { caminho, especialidade, topico, feitas: 0, acertos: 0, recentes: { feitas: 0, acertos: 0 }, anteriores: { feitas: 0, acertos: 0 }, tendencia: null, cards: { revisoes: 0, lembrou: 0 }, erradas: [], taxa: null, classe: "pouco", ultima: null };
      temas.set(k, t);
    }
    return t;
  };
  // No semestre, todos os temas das matérias aparecem (mesmo sem nada feito, como "pouco treinado").
  if (escopo) for (const c of escopo.values()) if (c.includes(" › ")) tema(c);

  const limiteRecente = agora.getTime() - 14 * DIA;
  const ultimaResposta = new Map<string, Tentativa>();
  const areas = new Map<string, Contagem & { nome: string }>();
  const ativos = new Set<string>();
  const porDia = new Map<string, Dia>();
  const inicio30 = new Date(agora); inicio30.setHours(0, 0, 0, 0); inicio30.setDate(inicio30.getDate() - 29);
  for (let d = new Date(inicio30); d <= agora; d.setDate(d.getDate() + 1)) porDia.set(dataLocal(d), { dia: dataLocal(d), questoes: 0, acertos: 0, cards: 0 });

  const total: Contagem = { feitas: 0, acertos: 0 }, semana: Contagem = { feitas: 0, acertos: 0 }, semanaAnterior: Contagem = { feitas: 0, acertos: 0 };
  for (const t of tentativas) {
    const ok = t.acertou ? 1 : 0;
    total.feitas++; total.acertos += ok;
    const idade = agora.getTime() - t.quando.getTime();
    if (idade < 7 * DIA) { semana.feitas++; semana.acertos += ok; } else if (idade < 14 * DIA) { semanaAnterior.feitas++; semanaAnterior.acertos += ok; }
    const dia = dataLocal(t.quando);
    ativos.add(dia);
    const pd = porDia.get(dia);
    if (pd) { pd.questoes++; pd.acertos += ok; }
    ultimaResposta.set(t.ref, t);
    const doEscopo = escopo ? t.caminhos.filter((c) => escopo.has(chave(c))) : t.caminhos;
    for (const esp of new Set(doEscopo.map((c) => c.split(" › ")[0]))) {
      const a = areas.get(esp) ?? { nome: esp, feitas: 0, acertos: 0 };
      a.feitas++; a.acertos += ok; areas.set(esp, a);
    }
    for (const c of doEscopo) {
      const x = tema(c);
      x.feitas++; x.acertos += ok;
      const parte = t.quando.getTime() >= limiteRecente ? x.recentes : x.anteriores;
      parte.feitas++; parte.acertos += ok;
      if (!x.ultima || t.quando > x.ultima) x.ultima = t.quando;
    }
  }
  for (const t of ultimaResposta.values()) {
    if (t.acertou) continue;
    for (const c of escopo ? t.caminhos.filter((c) => escopo.has(chave(c))) : t.caminhos) tema(c).erradas.push(t.ref);
  }

  let cardsSemana = 0;
  const lembrou = (n: number) => (n > 1 ? 1 : 0);
  for (const r of revisoes) {
    const dia = dataLocal(r.quando);
    ativos.add(dia);
    const pd = porDia.get(dia);
    if (pd) pd.cards++;
    if (agora.getTime() - r.quando.getTime() < 7 * DIA) cardsSemana++;
    if (r.caminho && (!escopo || escopo.has(chave(r.caminho)))) {
      const x = tema(r.caminho);
      x.cards.revisoes++; x.cards.lembrou += lembrou(r.nota);
      if (!x.ultima || r.quando > x.ultima) x.ultima = r.quando;
    }
  }

  const lista = [...temas.values()];
  for (const t of lista) {
    t.tendencia = t.recentes.feitas >= 2 && t.anteriores.feitas >= 2 ? Math.round((taxa(t.recentes) - taxa(t.anteriores)) * 100) : null;
    Object.assign(t, classificar(t));
  }
  const por = (c: Classe) => lista.filter((t) => t.classe === c);
  const volume = (t: TemaDesempenho) => t.feitas + t.cards.revisoes;
  return {
    questoes: total,
    cards: { revisoes: revisoes.length, lembrou: revisoes.reduce((s, r) => s + lembrou(r.nota), 0), distintos: new Set(revisoes.map((r) => r.cardId)).size },
    semana, semanaAnterior, cardsSemana,
    sequencia: diasSeguidos(ativos, agora),
    diasAtivos30: [...porDia.values()].filter((d) => d.questoes || d.cards).length,
    porDia: [...porDia.values()],
    areas: [...areas.values()].sort((a, b) => b.feitas - a.feitas),
    temas: lista,
    fortes: por("forte").sort((a, b) => b.taxa! - a.taxa! || volume(b) - volume(a)),
    fracos: por("fraco").sort((a, b) => a.taxa! - b.taxa! || volume(b) - volume(a)),
    melhorar: por("melhorar").sort((a, b) => a.taxa! - b.taxa! || volume(b) - volume(a)),
    pouco: por("pouco").sort((a, b) => volume(a) - volume(b) || a.caminho.localeCompare(b.caminho, "pt-BR")),
  };
}

// ---------- Série personalizada de questões ----------

/** Peso de um tema na série: quanto pior o acerto, mais questões. Pouco treinado fica no meio. */
export const pesoDoTema = (t: Pick<TemaDesempenho, "taxa">) => (t.taxa === null ? 0.5 : Math.max(0.15, 1 - t.taxa));

function embaralhar<T>(xs: T[], aleatorio: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(aleatorio() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * Escolhe `n` questões dos temas, dividindo pelos pesos (maior resto). Em cada tema vêm primeiro
 * as que o usuário errou da última vez (até 40% da cota do tema), depois as nunca feitas, depois
 * as já acertadas (as mais antigas primeiro). Os temas saem intercalados.
 */
export function montarSerie(
  cands: Cand[], pesos: Map<string, number>, n: number,
  { erradas = new Set<string>(), ultimaVez = new Map<string, Date>(), aleatorio = Math.random }: { erradas?: Set<string>; ultimaVez?: Map<string, Date>; aleatorio?: () => number } = {},
): Cand[] {
  const fila = new Map<string, Cand[]>();
  const cotaErradas = new Map<string, number>();
  const vistas = new Set<string>();
  for (const [caminho] of pesos) {
    const k = chave(caminho);
    const doTema = cands.filter((c) => chave(c.caminho) === k && !vistas.has(c.ref));
    doTema.forEach((c) => vistas.add(c.ref));
    const errs = embaralhar(doTema.filter((c) => erradas.has(c.ref)), aleatorio);
    const novas = embaralhar(doTema.filter((c) => !erradas.has(c.ref) && !ultimaVez.has(c.ref)), aleatorio);
    const velhas = doTema.filter((c) => !erradas.has(c.ref) && ultimaVez.has(c.ref)).sort((a, b) => ultimaVez.get(a.ref)!.getTime() - ultimaVez.get(b.ref)!.getTime());
    fila.set(caminho, [...errs, ...novas, ...velhas]);
    cotaErradas.set(caminho, errs.length);
  }
  // Cotas pelo maior resto; o que um tema não tem passa para os outros.
  const cotas = new Map<string, number>([...pesos.keys()].map((c) => [c, 0]));
  let restante = Math.min(n, [...fila.values()].reduce((s, f) => s + f.length, 0));
  while (restante > 0) {
    const abertos = [...pesos].filter(([c]) => cotas.get(c)! < fila.get(c)!.length);
    const soma = abertos.reduce((s, [, p]) => s + p, 0);
    const partes = abertos.map(([c, p]) => ({ c, ideal: (restante * p) / soma }));
    let dado = 0;
    for (const p of partes) {
      const k = Math.min(Math.floor(p.ideal), fila.get(p.c)!.length - cotas.get(p.c)!);
      cotas.set(p.c, cotas.get(p.c)! + k); dado += k;
    }
    for (const p of partes.sort((a, b) => (b.ideal % 1) - (a.ideal % 1))) {
      if (dado >= restante) break;
      if (cotas.get(p.c)! < fila.get(p.c)!.length) { cotas.set(p.c, cotas.get(p.c)! + 1); dado++; }
    }
    if (!dado) break;
    restante -= dado;
  }
  const escolhidas = new Map<string, Cand[]>();
  for (const [c, f] of fila) {
    const cota = cotas.get(c)!;
    const maxErr = Math.min(cotaErradas.get(c)!, Math.ceil(cota * 0.4));
    const errs = f.slice(0, maxErr);
    const resto = f.slice(cotaErradas.get(c)!);
    const extra = f.slice(maxErr, cotaErradas.get(c)!);
    escolhidas.set(c, [...errs, ...resto, ...extra].slice(0, cota));
  }
  const saida: Cand[] = [];
  for (let i = 0; saida.length < [...cotas.values()].reduce((s, x) => s + x, 0); i++) {
    for (const l of escolhidas.values()) if (l[i]) saida.push(l[i]);
  }
  return saida;
}

// ---------- Flashcards para os pontos fracos ----------

/** Cards ligados aos temas (pelo tópico do card). */
export async function cardsDosTemas(db: Db, caminhos: string[]): Promise<Card[]> {
  const alvo = new Set(caminhos.map(chave));
  const ids = [...(await caminhosDosTopicos(db))].filter(([, c]) => alvo.has(chave(c))).map(([id]) => id);
  if (!ids.length) return [];
  return db.select<Card>(`SELECT * FROM cards WHERE suspenso = 0 AND topico_id IN (${ids.map(() => "?").join(",")}) ORDER BY id`, ids);
}

const lapsos = (c: Card) => { try { return (JSON.parse(c.fsrs) as { lapses?: number }).lapses ?? 0; } catch { return 0; } };

/**
 * Fila de reforço: diferente da revisão normal, entra também card que ainda não venceu.
 * Primeiro os vencidos, depois os que mais foram esquecidos, depois os que vencem antes.
 * Os já vistos na sessão só voltam quando vencem de novo (o "Errei" volta em minutos).
 */
export function filaDeReforco(cards: Card[], { agora = new Date(), vistos = new Set<number>(), limite = 40 }: { agora?: Date; vistos?: Set<number>; limite?: number } = {}): Card[] {
  const adiantado = new Date(agora.getTime() + 20 * 60000).toISOString();
  const ativos = cards.filter((c) => !c.suspenso);
  const vencidos = ativos.filter((c) => c.vence_em <= adiantado && JSON.parse(c.fsrs).state !== 0).sort((a, b) => a.vence_em.localeCompare(b.vence_em));
  const jaNaFila = new Set(vencidos.map((c) => c.id));
  const outros = ativos.filter((c) => !jaNaFila.has(c.id) && !vistos.has(c.id))
    .sort((a, b) => lapsos(b) - lapsos(a) || a.vence_em.localeCompare(b.vence_em));
  return [...vencidos, ...outros.slice(0, Math.max(0, limite - vistos.size))];
}

/**
 * Cria cards (no baralho "Erros de questões") das questões que o usuário errou da última vez
 * nesses temas. Questões que já viraram card são puladas.
 */
export async function gerarCardsDosErros(db: Db, banco: Db, temas: Pick<TemaDesempenho, "caminho" | "erradas">[], resposta: Map<string, string | null>, limite = 60): Promise<{ criados: number; guids: string[] }> {
  let criados = 0;
  const guids: string[] = [];
  const feitas = new Set<string>();
  for (const t of temas) {
    const topicoId = await topicoPorCaminho(db, t.caminho);
    for (const ref of t.erradas) {
      if (criados >= limite || feitas.has(ref)) continue;
      feitas.add(ref);
      const [ja] = await db.select<{ guid: string }>("SELECT guid FROM cards WHERE questao_ref = ? AND origem = 'erro'", [ref]);
      if (ja) { guids.push(ja.guid); continue; }
      const [linha] = await banco.select<{ id: number }>(ref.startsWith("id:") ? "SELECT id FROM questoes WHERE id = ?" : "SELECT id FROM questoes WHERE codigo_ext = ?", [ref.startsWith("id:") ? Number(ref.slice(3)) : ref]);
      const q = linha && (await obterQuestao(banco, linha.id));
      if (!q || !q.gabarito || !q.alternativas.length) continue;
      const id = await criarCardDoErro(db, { ref, enunciado: q.enunciado, banca: q.banca, ano: q.ano, alternativas: q.alternativas, gabarito: q.gabarito, resposta: resposta.get(ref) ?? null, caminho: t.caminho, comentarios: q.comentarios }, topicoId);
      if (id) {
        criados++;
        const [c] = await db.select<{ guid: string }>("SELECT guid FROM cards WHERE id = ?", [id]);
        if (c) guids.push(c.guid);
      }
    }
  }
  return { criados, guids };
}
