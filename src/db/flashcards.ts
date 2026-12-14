import { createEmptyCard, fsrs, Rating, State, type Card as CardFsrs, type Grade } from "ts-fsrs";
import type { Db } from "./tipos";
import { numerosDasLacunas } from "../flashcards/lacuna";
import type { NotaAnki } from "../anki/importar";
import { ajusteDaProva, provaDoCard, retencaoDaIntensidade } from "./provas-cards";
import { obterAjustes, obterSemestreAtual } from "./repo";
import { enunciadoGrifado, limparEnunciado, perguntaNegativa, precisaDasAlternativas } from "../flashcards/grifos";
import type { Comentario } from "./questoes";

export interface Baralho { id: number; nome: string; origem: string; total: number; novos: number; vencidos: number }
export interface Card {
  id: number; baralho_id: number; guid: string; ord: number; tipo: "basico" | "lacuna";
  frente: string; verso: string; topico_id: number | null; origem: string; questao_ref: string | null;
  tags: string; vence_em: string; fsrs: string; suspenso: number;
}
export type Nota = 1 | 2 | 3 | 4;

/** Retenção-alvo e intervalo máximo (em dias) usados no agendamento de um card. */
export interface OpcoesAgenda { retencao: number; intervaloMaximo: number }
export const OPCOES_PADRAO: OpcoesAgenda = { retencao: 0.9, intervaloMaximo: 3650 };

const agendadores = new Map<string, ReturnType<typeof fsrs>>();
/** Agendador FSRS para essas opções (guardado, porque criar um é mais caro que usar). */
function agendadorCom(o: OpcoesAgenda) {
  const chave = `${o.retencao}|${o.intervaloMaximo}`;
  let a = agendadores.get(chave);
  if (!a) { a = fsrs({ enable_fuzz: false, request_retention: o.retencao, maximum_interval: o.intervaloMaximo }); agendadores.set(chave, a); }
  return a;
}

/**
 * Garante o intervalo máximo também no primeiro "Fácil" de um card novo, que a biblioteca não limita.
 * Cards em aprendizado (voltam em minutos) ficam como estão.
 */
function limitar(c: CardFsrs, agora: Date, maximo: number): CardFsrs {
  if (c.state !== State.Review) return c;
  const limite = new Date(agora.getTime() + maximo * 86400000);
  return c.due > limite ? { ...c, due: limite, scheduled_days: maximo } : c;
}

/** Estado salvo (JSON com datas em texto) → card do ts-fsrs. */
function estado(c: Pick<Card, "fsrs">): CardFsrs {
  const e = JSON.parse(c.fsrs) as CardFsrs & { due: string; last_review?: string };
  return { ...e, due: new Date(e.due), last_review: e.last_review ? new Date(e.last_review) : undefined };
}

export function novoGuid(): string {
  const a = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~";
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => a[b % a.length]).join("");
}

// ---------- Baralhos ----------

export async function criarBaralho(db: Db, nome: string, origem: Baralho["origem"] = "usuario"): Promise<number> {
  const limpo = nome.replace(/\s+/g, " ").trim();
  if (!limpo) throw new Error("Informe o nome do baralho.");
  const [existe] = await db.select<{ id: number }>("SELECT id FROM baralhos WHERE nome = ? COLLATE NOCASE", [limpo]);
  if (existe) return existe.id;
  await db.execute("INSERT INTO baralhos (nome, origem) VALUES (?, ?)", [limpo, origem]);
  const [{ id }] = await db.select<{ id: number }>("SELECT id FROM baralhos WHERE nome = ? COLLATE NOCASE", [limpo]);
  return id;
}

export async function listarBaralhos(db: Db, agora = new Date()): Promise<Baralho[]> {
  return db.select<Baralho>(
    `SELECT b.id, b.nome, b.origem,
            COUNT(c.id) AS total,
            COALESCE(SUM(CASE WHEN c.suspenso = 0 AND json_extract(c.fsrs, '$.state') = 0 THEN 1 ELSE 0 END), 0) AS novos,
            COALESCE(SUM(CASE WHEN c.suspenso = 0 AND json_extract(c.fsrs, '$.state') <> 0 AND c.vence_em <= ? THEN 1 ELSE 0 END), 0) AS vencidos
       FROM baralhos b LEFT JOIN cards c ON c.baralho_id = b.id
      GROUP BY b.id ORDER BY b.nome COLLATE NOCASE`,
    [agora.toISOString()],
  );
}

export async function renomearBaralho(db: Db, id: number, nome: string): Promise<void> {
  if (!nome.trim()) throw new Error("Informe o nome do baralho.");
  await db.execute("UPDATE baralhos SET nome = ? WHERE id = ?", [nome.trim(), id]);
}

export async function apagarBaralho(db: Db, id: number): Promise<void> {
  await db.execute("DELETE FROM baralhos WHERE id = ?", [id]);
}

// ---------- Árvore de baralhos ----------
// Como no Anki, "Medicina::Cardiologia" é o sub-baralho Cardiologia dentro de Medicina.

const partes = (nome: string) => nome.split("::").map((p) => p.trim()).filter(Boolean);
const juntar = (ps: string[]) => ps.join("::");

export interface NoBaralho {
  /** Caminho completo, ex.: "Medicina::Cardiologia". */
  caminho: string;
  nome: string;
  /** O baralho deste nó, se ele existe (um pai pode existir só por causa dos filhos). */
  baralho: Baralho | null;
  filhos: NoBaralho[];
  /** Somas do nó com todos os sub-baralhos. */
  total: number; novos: number; vencidos: number;
  ids: number[];
}

export function montarArvoreBaralhos(baralhos: Baralho[]): NoBaralho[] {
  const raiz: NoBaralho = { caminho: "", nome: "", baralho: null, filhos: [], total: 0, novos: 0, vencidos: 0, ids: [] };
  const porCaminho = new Map<string, NoBaralho>();
  for (const b of baralhos) {
    const ps = partes(b.nome);
    let pai = raiz;
    for (let i = 0; i < ps.length; i++) {
      const caminho = juntar(ps.slice(0, i + 1));
      const chave = caminho.toLowerCase();
      let no = porCaminho.get(chave);
      if (!no) {
        no = { caminho, nome: ps[i], baralho: null, filhos: [], total: 0, novos: 0, vencidos: 0, ids: [] };
        porCaminho.set(chave, no);
        pai.filhos.push(no);
      }
      no.total += b.total; no.novos += b.novos; no.vencidos += b.vencidos; no.ids.push(b.id);
      if (i === ps.length - 1) no.baralho = b;
      pai = no;
    }
  }
  const ordenar = (ns: NoBaralho[]) => { ns.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" })); ns.forEach((n) => ordenar(n.filhos)); };
  ordenar(raiz.filhos);
  return raiz.filhos;
}

/** Cria um sub-baralho dentro de outro (pai vazio = na raiz). */
export async function criarSubbaralho(db: Db, pai: string, nome: string): Promise<number> {
  const limpo = nome.replace(/::/g, " ").replace(/\s+/g, " ").trim();
  if (!limpo) throw new Error("Informe o nome do baralho.");
  return criarBaralho(db, pai ? `${pai}::${limpo}` : limpo);
}

/** Baralhos de um ramo: o próprio e todos os sub-baralhos. */
export async function baralhosDoRamo(db: Db, caminho: string): Promise<{ id: number; nome: string }[]> {
  const alvo = juntar(partes(caminho)).toLowerCase();
  return (await db.select<{ id: number; nome: string }>("SELECT id, nome FROM baralhos")).filter((b) => {
    const n = juntar(partes(b.nome)).toLowerCase();
    return n === alvo || n.startsWith(`${alvo}::`);
  });
}

/**
 * Move ou renomeia um ramo inteiro: "Medicina::Cardio" para "Clínica::Cardiologia" leva junto
 * os sub-baralhos. Se o destino já existe, os cards vão para ele (os baralhos se juntam).
 */
export async function moverRamo(db: Db, de: string, para: string): Promise<void> {
  const origem = juntar(partes(de));
  const destino = juntar(partes(para));
  if (!destino) throw new Error("Informe o nome do baralho.");
  if (destino.toLowerCase() === origem.toLowerCase()) return;
  if (destino.toLowerCase().startsWith(`${origem.toLowerCase()}::`)) throw new Error("Um baralho não pode ir para dentro dele mesmo.");
  for (const b of await baralhosDoRamo(db, origem)) {
    const novo = destino + juntar(partes(b.nome)).slice(origem.length);
    const [existe] = await db.select<{ id: number }>("SELECT id FROM baralhos WHERE nome = ? COLLATE NOCASE AND id <> ?", [novo, b.id]);
    if (existe) {
      await db.execute("UPDATE cards SET baralho_id = ? WHERE baralho_id = ?", [existe.id, b.id]);
      await apagarBaralho(db, b.id);
    } else {
      await db.execute("UPDATE baralhos SET nome = ? WHERE id = ?", [novo, b.id]);
    }
  }
}

/** Apaga um ramo inteiro (o baralho, os sub-baralhos e os cards deles). */
export async function apagarRamo(db: Db, caminho: string): Promise<void> {
  for (const b of await baralhosDoRamo(db, caminho)) await apagarBaralho(db, b.id);
}

// ---------- Cards ----------

export interface CardNovo {
  frente: string; verso?: string; topicoId?: number | null; origem?: Card["origem"];
  questaoRef?: string | null; tags?: string; guid?: string;
}

/**
 * Cria a nota: um card no básico; na lacuna, um card para cada cN (c1, c2…).
 * Se a mesma nota (guid) já existir no baralho, não duplica. Devolve os ids criados.
 */
export async function criarCards(db: Db, baralhoId: number, n: CardNovo, agora = new Date()): Promise<number[]> {
  const frente = n.frente.trim();
  if (!frente) throw new Error("A frente do card está vazia.");
  const lacunas = numerosDasLacunas(frente);
  const tipo = lacunas.length ? "lacuna" : "basico";
  if (tipo === "basico" && !(n.verso ?? "").trim()) throw new Error("Escreva o verso, ou use {{c1::…}} para fazer um card de lacuna.");
  const guid = n.guid ?? novoGuid();
  const vazio = createEmptyCard(agora);
  const ids: number[] = [];
  for (const ord of tipo === "lacuna" ? lacunas.map((x) => x - 1) : [0]) {
    const r = await db.execute(
      `INSERT INTO cards (baralho_id, guid, ord, tipo, frente, verso, topico_id, origem, questao_ref, tags, vence_em, fsrs)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (guid, ord) DO NOTHING`,
      [baralhoId, guid, ord, tipo, frente, (n.verso ?? "").trim(), n.topicoId ?? null, n.origem ?? "usuario", n.questaoRef ?? null, n.tags ?? "", vazio.due.toISOString(), JSON.stringify(vazio)],
    );
    if (r.rowsAffected) {
      const [{ id }] = await db.select<{ id: number }>("SELECT id FROM cards WHERE guid = ? AND ord = ?", [guid, ord]);
      ids.push(id);
    }
  }
  return ids;
}

/** Edita a nota inteira (todas as lacunas dela). Lacunas novas viram cards novos; removidas são apagadas. */
export async function editarNota(db: Db, guid: string, frente: string, verso: string): Promise<void> {
  const cards = await db.select<Card>("SELECT * FROM cards WHERE guid = ?", [guid]);
  if (!cards.length) throw new Error("Card não encontrado.");
  const base = cards[0];
  const lacunas = numerosDasLacunas(frente).map((x) => x - 1);
  if (base.tipo === "lacuna" && !lacunas.length) throw new Error("O card de lacuna precisa de pelo menos um {{c1::…}}.");
  await db.execute("UPDATE cards SET frente = ?, verso = ? WHERE guid = ?", [frente.trim(), verso.trim(), guid]);
  if (base.tipo === "lacuna") {
    for (const c of cards) if (!lacunas.includes(c.ord)) await db.execute("DELETE FROM cards WHERE id = ?", [c.id]);
    await criarCards(db, base.baralho_id, { frente, verso, topicoId: base.topico_id, origem: base.origem as Card["origem"], questaoRef: base.questao_ref, tags: base.tags, guid });
  }
}

export async function apagarNota(db: Db, guid: string): Promise<void> {
  await db.execute("DELETE FROM cards WHERE guid = ?", [guid]);
}

export async function listarCards(db: Db, baralhoId: number): Promise<Card[]> {
  return db.select<Card>("SELECT * FROM cards WHERE baralho_id = ? ORDER BY id", [baralhoId]);
}

/**
 * Cards para revisar agora: os vencidos (aprendendo e revisão) primeiro, depois até `novosPorDia`
 * cards novos, menos os novos já vistos hoje. Sem baralho = todos.
 */
export async function filaDeRevisao(db: Db, baralho: number | number[] | null, agora = new Date(), novosPorDia = 20, guids?: string[]): Promise<Card[]> {
  // Só os cards destas notas (revisão de uma matéria).
  if (guids && !guids.length) return [];
  // Um baralho, ou vários (um baralho com os sub-baralhos).
  const ids = baralho === null ? null : Array.isArray(baralho) ? baralho : [baralho];
  if (ids && !ids.length) return [];
  const filtro = (ids ? `AND baralho_id IN (${ids.map(() => "?").join(",")})` : "") + (guids ? ` AND guid IN (${guids.map(() => "?").join(",")})` : "");
  const p: (number | string)[] = [...(ids ?? []), ...(guids ?? [])];
  // Cards em aprendizado (passos de minutos) entram até 20 min antes, como no Anki, para a sessão não parar.
  const adiantado = new Date(agora.getTime() + 20 * 60000);
  const vencidos = await db.select<Card>(
    `SELECT * FROM cards WHERE suspenso = 0 AND json_extract(fsrs, '$.state') <> 0 AND vence_em <= ? ${filtro} ORDER BY vence_em`,
    [agora.toISOString(), ...p],
  );
  const adiantados = await db.select<Card>(
    `SELECT * FROM cards WHERE suspenso = 0 AND json_extract(fsrs, '$.state') IN (1, 3) AND vence_em > ? AND vence_em <= ? ${filtro} ORDER BY vence_em`,
    [agora.toISOString(), adiantado.toISOString(), ...p],
  );
  const inicioDoDia = new Date(agora); inicioDoDia.setHours(0, 0, 0, 0);
  const [{ n: novosHoje }] = await db.select<{ n: number }>(
    `SELECT COUNT(DISTINCT r.card_id) AS n FROM revisoes r JOIN cards c ON c.id = r.card_id
      WHERE r.revisado_em >= ? AND json_extract(r.estado_antes, '$.state') = 0 ${filtro.replace("baralho_id", "c.baralho_id").replace("guid IN", "c.guid IN")}`,
    [inicioDoDia.toISOString(), ...p],
  );
  const novos = await db.select<Card>(
    `SELECT * FROM cards WHERE suspenso = 0 AND json_extract(fsrs, '$.state') = 0 ${filtro} ORDER BY id LIMIT ?`,
    [...p, Math.max(0, novosPorDia - novosHoje)],
  );
  // Ordem: vencidos, novos, e por último os em aprendizado que vencem nos próximos minutos.
  return [...vencidos, ...novos, ...adiantados];
}

/**
 * Retenção-alvo e intervalo máximo deste card agora: a intensidade escolhida em Ajustes e, se o
 * usuário ligou a opção, a prova mais próxima da matéria do card (calendário).
 */
export async function opcoesDoCard(db: Db, card: Pick<Card, "guid">, agora = new Date()): Promise<OpcoesAgenda> {
  const a = await obterAjustes(db);
  const base = retencaoDaIntensidade(a.intensidade);
  if (!a.provasGuiamCards) return { retencao: base, intervaloMaximo: OPCOES_PADRAO.intervaloMaximo };
  const prova = await provaDoCard(db, card.guid, agora);
  const ajuste = prova ? ajusteDaProva(prova.dias, base) : null;
  return { retencao: ajuste?.retencao ?? base, intervaloMaximo: ajuste?.intervaloMaximo ?? OPCOES_PADRAO.intervaloMaximo };
}

/** Quantas vezes o card foi esquecido (respondido "Errei" depois de já ter sido aprendido). */
export function lapsosDoCard(card: Pick<Card, "fsrs">): number {
  try { return (JSON.parse(card.fsrs) as { lapses?: number }).lapses ?? 0; } catch { return 0; }
}
/** A partir desta quantidade de lapsos o app sugere reescrever, dividir ou criar um mnemônico para o card. */
export const LAPSOS_PARA_REESCREVER = 8;

/** Quanto tempo até a próxima revisão em cada resposta, para mostrar nos botões. */
export function previsao(card: Pick<Card, "fsrs">, agora = new Date(), opcoes: OpcoesAgenda = OPCOES_PADRAO): Record<Nota, string> {
  const r = agendadorCom(opcoes).repeat(estado(card), agora);
  const due = (g: Grade) => limitar(r[g].card, agora, opcoes.intervaloMaximo).due;
  const fmt = (d: Date) => {
    const min = Math.round((d.getTime() - agora.getTime()) / 60000);
    if (min < 60) return `${Math.max(1, min)} min`;
    if (min < 60 * 24) return `${Math.round(min / 60)} h`;
    const dias = Math.round(min / 1440);
    if (dias < 31) return `${dias} d`;
    if (dias < 365) return `${Math.round(dias / 30)} m`;
    return `${(dias / 365).toFixed(1).replace(".", ",")} a`;
  };
  return { 1: fmt(due(Rating.Again)), 2: fmt(due(Rating.Hard)), 3: fmt(due(Rating.Good)), 4: fmt(due(Rating.Easy)) };
}

/** Registra a resposta e agenda a próxima revisão. */
export async function responder(db: Db, cardId: number, nota: Nota, agora = new Date()): Promise<Card> {
  const [c] = await db.select<Card>("SELECT * FROM cards WHERE id = ?", [cardId]);
  if (!c) throw new Error("Card não encontrado.");
  const opcoes = await opcoesDoCard(db, c, agora);
  const card = limitar(agendadorCom(opcoes).next(estado(c), agora, nota as Grade).card, agora, opcoes.intervaloMaximo);
  await db.execute("INSERT INTO revisoes (card_id, nota, revisado_em, estado_antes) VALUES (?, ?, ?, ?)", [cardId, nota, agora.toISOString(), c.fsrs]);
  await db.execute("UPDATE cards SET fsrs = ?, vence_em = ? WHERE id = ?", [JSON.stringify(card), card.due.toISOString(), cardId]);
  return { ...c, fsrs: JSON.stringify(card), vence_em: card.due.toISOString() };
}

/** Desfaz a última resposta (volta o estado anterior). */
export async function desfazerUltima(db: Db): Promise<number | null> {
  const [r] = await db.select<{ id: number; card_id: number; estado_antes: string }>("SELECT id, card_id, estado_antes FROM revisoes ORDER BY id DESC LIMIT 1");
  if (!r) return null;
  const e = JSON.parse(r.estado_antes) as { due: string };
  await db.execute("UPDATE cards SET fsrs = ?, vence_em = ? WHERE id = ?", [r.estado_antes, new Date(e.due).toISOString(), r.card_id]);
  await db.execute("DELETE FROM revisoes WHERE id = ?", [r.id]);
  return r.card_id;
}

export async function suspender(db: Db, cardId: number, suspenso: boolean): Promise<void> {
  await db.execute("UPDATE cards SET suspenso = ? WHERE id = ?", [suspenso ? 1 : 0, cardId]);
}

// ---------- Cards de erros nas questões ----------

export interface ErroDeQuestao {
  ref: string; enunciado: string; banca: string | null; ano: number | null;
  alternativas: { letra: string; texto: string }[]; gabarito: string | null; resposta: string | null; caminho: string;
  /** Comentários do banco sobre a questão (o porquê do gabarito). */
  comentarios?: (string | Comentario)[];
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const emHtml = (t: string) => esc(t.trim()).replace(/\n+/g, "<br>");
/** Corta o comentário na frase mais próxima do limite, para o card não virar um texto de apostila. */
function resumoDoComentario(comentarios: (string | Comentario)[] | undefined, limite = 1200): string {
  const texto = (comentarios ?? []).map((c) => (typeof c === "string" ? c : c.texto).trim()).filter(Boolean).join("\n");
  if (texto.length <= limite) return texto;
  const corte = texto.slice(0, limite);
  const fim = Math.max(corte.lastIndexOf(". "), corte.lastIndexOf(".\n"));
  return `${fim > limite * 0.5 ? corte.slice(0, fim + 1) : corte.trimEnd()}…`;
}

const ehCertoErrado = (alternativas: { texto: string }[]) =>
  alternativas.length === 2 && alternativas.every((a) => /^(certo|errado|verdadeiro|falso)\b/i.test(a.texto.trim()));

/** "drenagem cirúrgica imediata." → "Drenagem cirúrgica imediata." (sem ; ou , no fim). */
const respostaLimpa = (t: string) => { const x = t.trim().replace(/[;,]+$/, ""); return x.charAt(0).toUpperCase() + x.slice(1); };

/**
 * Card no padrão Osler a partir de uma questão errada:
 * - frente: o enunciado limpo, com os dados que decidem a questão grifados e a pergunta em negrito.
 *   As alternativas só aparecem quando a pergunta depende delas ("assinale a incorreta", "é correto o que se afirma");
 * - verso: só a resposta certa, seguida do comentário da questão (com a fonte), quando houver.
 * A alternativa que você marcou não entra: o card é para fixar o certo, não o erro.
 */
export function cardDoErro(e: ErroDeQuestao): CardNovo {
  const certa = e.alternativas.find((a) => a.letra === e.gabarito);
  const origem = [e.banca, e.ano].filter(Boolean).join(" ");
  const tema = e.caminho.split(" › ").pop();
  const certoErrado = ehCertoErrado(e.alternativas);
  const comAlternativas = !certoErrado && precisaDasAlternativas(e.enunciado, e.alternativas);
  const partes = [`<b>${esc(tema ?? "")}</b>${origem ? ` <span>(${esc(origem)})</span>` : ""}`, enunciadoGrifado(e.enunciado)];
  if (comAlternativas) partes.push(e.alternativas.map((a) => `${esc(a.letra)}) ${esc(limparEnunciado(a.texto))}`).join("<br>"));
  else if (certoErrado) partes.push("<i>Certo ou errado?</i>");

  const rotulo = comAlternativas && perguntaNegativa(e.enunciado) ? "Resposta (a alternativa que a questão pede)" : "Resposta";
  const resposta = !certa ? `Gabarito: ${esc(e.gabarito ?? "—")}`
    : comAlternativas ? `${esc(certa.letra)}) ${esc(limparEnunciado(certa.texto))}` : esc(respostaLimpa(limparEnunciado(certa.texto)));
  const porque = resumoDoComentario(e.comentarios);
  const fontes = [...new Set((e.comentarios ?? []).flatMap((c) => (typeof c !== "string" && c.fonte ? [c.fonte.titulo] : [])))];
  const verso = [
    `<b>${rotulo}:</b> ${resposta}`,
    porque ? `<b>Comentário:</b> ${emHtml(porque)}${fontes.length ? `<br><span>Fonte: ${esc(fontes.join("; "))}</span>` : ""}` : "",
  ].filter(Boolean).join("<br><br>");
  return { frente: partes.join("<br><br>"), verso, origem: "erro", questaoRef: e.ref };
}

export const NOME_BARALHO_ERROS = "Erros de questões";

/**
 * Baralho onde vão os cards de erro: no modo semestre, o "Erros de questões" de dentro do semestre atual
 * (cada semestre tem o seu); no treino para a residência, o "Erros de questões" geral.
 */
export async function baralhoDosErros(db: Db): Promise<number> {
  const a = await obterAjustes(db);
  const s = a.modo === "semestre" ? await obterSemestreAtual(db) : null;
  return criarBaralho(db, s ? `${s.nome.replace(/::/g, " ")}::${NOME_BARALHO_ERROS}` : NOME_BARALHO_ERROS, "erros");
}

/** O card de erro desta questão que já está nesse baralho (guid), se houver. */
export async function cardDoErroNoBaralho(db: Db, ref: string, baralhoId: number): Promise<string | null> {
  const [ja] = await db.select<{ guid: string }>("SELECT guid FROM cards WHERE questao_ref = ? AND origem = 'erro' AND baralho_id = ?", [ref, baralhoId]);
  return ja?.guid ?? null;
}

/** Cria (uma vez só por baralho) o card do erro no baralho de erros do modo atual. */
export async function criarCardDoErro(db: Db, e: ErroDeQuestao, topicoId: number | null = null, baralhoId?: number): Promise<number | null> {
  const baralho = baralhoId ?? await baralhoDosErros(db);
  if (await cardDoErroNoBaralho(db, e.ref, baralho)) return null;
  const [id] = await criarCards(db, baralho, { ...cardDoErro(e), topicoId });
  return id ?? null;
}

/** Card de erro ainda no formato antigo (lacuna com a resposta, ou "Responda de memória"). */
export const cardDeErroAntigo = (c: Pick<Card, "origem" | "frente">) =>
  c.origem === "erro" && (/<b>Resposta:<\/b> \{\{c1::/.test(c.frente) || c.frente.includes("Responda de memória antes de virar"));

/** Quantos cards de erro (notas) ainda estão no formato antigo. */
export async function contarErrosAntigos(db: Db): Promise<number> {
  const cards = await db.select<Pick<Card, "guid" | "origem" | "frente">>("SELECT guid, origem, frente FROM cards WHERE origem = 'erro'");
  return new Set(cards.filter(cardDeErroAntigo).map((c) => c.guid)).size;
}

/**
 * Refaz os cards de erro antigos no padrão Osler, buscando a questão no banco de novo.
 * A agenda (FSRS) e o histórico do card são mantidos. Cards que você já editou à mão
 * (sem as marcas do formato antigo) ficam como estão.
 */
export async function migrarCardsDeErro(db: Db, buscar: (ref: string) => Promise<Omit<ErroDeQuestao, "resposta" | "caminho"> & { caminho?: string } | null>): Promise<{ atualizados: number; semQuestao: number }> {
  const cards = (await db.select<Card>("SELECT * FROM cards WHERE origem = 'erro' ORDER BY id")).filter(cardDeErroAntigo);
  const porNota = new Map<string, Card[]>();
  for (const c of cards) porNota.set(c.guid, [...(porNota.get(c.guid) ?? []), c]);
  const r = { atualizados: 0, semQuestao: 0 };
  for (const [guid, doGuid] of porNota) {
    const base = doGuid[0];
    const q = base.questao_ref ? await buscar(base.questao_ref) : null;
    if (!q || !q.gabarito) { r.semQuestao++; continue; }
    const temaAntigo = /^<b>([^<]*)<\/b>/.exec(base.frente)?.[1]?.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    const novo = cardDoErro({ ...q, resposta: null, caminho: temaAntigo || q.caminho || "" });
    // Fica o card mais antigo da nota (com a agenda dele); outros cards da mesma nota, se houver, saem.
    await db.execute("DELETE FROM cards WHERE guid = ? AND id <> ?", [guid, base.id]);
    await db.execute("UPDATE cards SET tipo = 'basico', ord = 0, frente = ?, verso = ? WHERE id = ?", [novo.frente, novo.verso ?? "", base.id]);
    r.atualizados++;
  }
  return r;
}

// ---------- Anki ----------


/** Grava as notas lidas de um .apkg. Baralhos com o mesmo nome são reaproveitados; notas repetidas (guid) são puladas. */
export async function importarNotasAnki(db: Db, notas: NotaAnki[], agora = new Date()): Promise<{ notas: number; cards: number; puladas: number; baralhos: string[] }> {
  const r = { notas: 0, cards: 0, puladas: 0, baralhos: [] as string[] };
  const ids = new Map<string, number>();
  for (const n of notas) {
    let b = ids.get(n.baralho);
    if (b === undefined) { b = await criarBaralho(db, n.baralho, "anki"); ids.set(n.baralho, b); r.baralhos.push(n.baralho); }
    const frente = n.frente;
    const verso = n.verso || (n.lacuna ? "" : "—");
    if (n.lacuna && !numerosDasLacunas(frente).length) { r.puladas++; continue; }
    const criados = await criarCards(db, b, { frente, verso, origem: "anki", tags: n.tags, guid: n.guid }, agora);
    if (criados.length) { r.notas++; r.cards += criados.length; } else r.puladas++;
  }
  return r;
}
