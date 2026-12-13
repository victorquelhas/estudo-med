// Classificação das notas do baralho Osler nos temas do banco de questões
// (as mesmas "tags" das questões: especialidade › tema).
//
// O Osler guarda o assunto no caminho do baralho ("Clínica Médica::Cardiologia::Valvopatias::Estenose
// Aórtica"); as tags quase não são usadas. Por ordem de confiança:
//  1. "baralho": uma regra revisada à mão (mapa-baralhos.mjs) ou o nome de uma parte do caminho
//     bate com o nome de um tema (dentro da especialidade do caminho).
//  2. "texto": o texto da nota, mais as partes do caminho, é comparado (TF-IDF, cosseno) com o perfil
//     de cada tema da especialidade. O perfil junta o nome do tema, as etiquetas e os enunciados das
//     questões do tema e as notas Osler já ligadas a ele na etapa 1.
// Notas sem especialidade nem sinal no texto ficam sem tema.
import { AREAS, GENERICOS, REGRAS } from "./mapa-baralhos.mjs";

const PARADAS = new Set(`a o as os um uma uns umas de da do das dos em na no nas nos por para pela pelo pelas pelos com sem
e ou que se ao aos à às é são ser foi como mais menos muito qual quais quando onde mas nao não sim ja já seu sua seus suas
este esta estes estas esse essa esses essas isso isto entre sobre até apos após ate pode podem deve devem tem têm ter há
paciente pacientes anos ano dia dias caso quadro clinico clínico exame exames seguinte alternativa correta incorreta
the of and in to is for cx c1 c2 c3 c4 c5 b i br div span nbsp amp lt gt img src class style cloze parte teoria`.split(/\s+/));

export const normalizar = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Texto limpo de HTML e marcações de lacuna, só com as palavras. */
export function textoDaNota(html) {
  return String(html ?? "")
    .replace(/\{\{c\d+::(.*?)(::[^}]*)?\}\}/gs, " $1 ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&[a-z]+;/g, " ")
    .replace(/\[sound:[^\]]*\]/g, " ");
}

export function palavras(s) {
  return normalizar(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !PARADAS.has(w) && !/^\d+$/.test(w))
    // Plural simples ("hepatites" = "hepatite"), para nomes de temas e textos se encontrarem.
    .map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

const limparParte = (s) => normalizar(s).replace(/&amp;/g, "&").replace(/^[@#\s]+/, "").replace(/\+$/, "").replace(/\s+/g, " ").trim();

/** Caminho do baralho sem a raiz ("薬 Medicina"), normalizado: "clinica medica::cardiologia::valvopatias". */
export function caminhoDoBaralho(baralho) {
  const ps = String(baralho ?? "").split("::").map(limparParte).filter(Boolean);
  return ps.slice(ps.length > 1 ? 1 : 0).join("::");
}

/** Partes das tags e do caminho do baralho: "#Osler::02_Cardio::IAM" → ["osler", "cardio", "iam"]. */
export function segmentos(nota) {
  const brutos = [...String(nota.tags ?? "").split(/\s+/), String(nota.baralho ?? "")]
    .flatMap((t) => t.split("::"))
    .map((s) => normalizar(s).replace(/^[#\d._\s-]+/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return [...new Set(brutos)];
}

/** "Cardiologia - HAS Parte I", "Ginecologia-: Endometriose" → o assunto sem o nome da área na frente. */
function semPrefixoDeArea(parte) {
  const m = parte.match(/^([^-:]{3,40}?)\s*-+\s*:?\s*(.+)$/);
  if (m && AREAS.some(([re]) => re.test(m[1].trim()))) return m[2].trim();
  if (m && /^(medicina preventiva|preventiva|medicia preventiva|infecto|cirurgia|midia)$/.test(m[1].trim())) return m[2].trim();
  return parte;
}

function vetor(ws) {
  const v = new Map();
  for (const w of ws) v.set(w, (v.get(w) ?? 0) + 1);
  return v;
}

/**
 * Prepara o modelo a partir do banco de questões (better-sqlite3).
 * `extras`: textos a mais por tema (id → [texto]), como as notas Osler já ligadas a ele.
 */
export function prepararModelo(banco, { maxQuestoesPorTema = 400, extras = new Map() } = {}) {
  const temas = banco.prepare("SELECT t.id, t.nome, m.nome AS materia FROM topicos t JOIN materias m ON m.id = t.materia_id").all();
  const docs = new Map(temas.map((t) => [t.id, []]));
  // Nome do tema conta muito; etiquetas finas das questões, bastante; enunciados e notas, o resto.
  for (const t of temas) for (let i = 0; i < 8; i++) docs.get(t.id).push(...palavras(t.nome));
  const etiquetas = banco.prepare(`SELECT qt.topico_id AS id, g.nome FROM questao_topicos qt JOIN questao_tags x ON x.questao_id = qt.questao_id
      JOIN tags g ON g.id = x.tag_id WHERE qt.confianca IN ('arquivo','tag','manual','claude')`).all();
  for (const e of etiquetas) docs.get(e.id)?.push(...palavras(e.nome), ...palavras(e.nome));
  const enunciados = banco.prepare(`SELECT qt.topico_id AS id, q.enunciado FROM questao_topicos qt JOIN questoes q ON q.id = qt.questao_id
      WHERE qt.confianca IN ('arquivo','tag','manual','claude') ORDER BY qt.topico_id, q.id`).all();
  const usados = new Map();
  for (const q of enunciados) {
    const n = usados.get(q.id) ?? 0;
    if (n >= maxQuestoesPorTema) continue;
    usados.set(q.id, n + 1);
    docs.get(q.id)?.push(...palavras(q.enunciado));
  }
  for (const [id, textos] of extras) for (const x of textos) docs.get(id)?.push(...palavras(x));
  const df = new Map();
  for (const ws of docs.values()) for (const w of new Set(ws)) df.set(w, (df.get(w) ?? 0) + 1);
  const N = temas.length;
  const idf = (w) => Math.log((N + 1) / ((df.get(w) ?? 0) + 1)) + 1;
  const perfis = temas.map((t) => {
    const tf = vetor(docs.get(t.id));
    const p = new Map();
    let norma = 0;
    for (const [w, n] of tf) { const x = (1 + Math.log(n)) * idf(w); p.set(w, x); norma += x * x; }
    norma = Math.sqrt(norma) || 1;
    for (const [w, x] of p) p.set(w, x / norma);
    return { ...t, perfil: p, chaveNome: normalizar(t.nome).replace(/[^a-z0-9]+/g, " ").trim(), palavrasNome: new Set(palavras(t.nome)) };
  });
  const porNome = new Map(perfis.map((t) => [`${normalizar(t.materia)}|${normalizar(t.nome)}`, t]));
  return { temas: perfis, idf, porNome, porId: new Map(perfis.map((t) => [t.id, t])) };
}

export const temaPorNome = (modelo, materia, nome) => modelo.porNome.get(`${normalizar(materia)}|${normalizar(nome)}`) ?? null;

/**
 * Especialidades do caminho: [principal, ...outras]. Na Pediatria, a Pediatria vem primeiro mesmo
 * com uma especialidade mais funda ("Pediatria::Infectologia"); nos outros, vale a mais funda.
 */
export function especialidadesDoCaminho(caminho) {
  const partes = caminho.split("::").filter(Boolean);
  const achadas = [];
  for (const p of partes) for (const [re, ms] of AREAS) if (re.test(semPrefixoDeArea(p)) || re.test(p)) { achadas.push(ms); break; }
  const pediatrica = partes.some((p) => /pediatr|criancas?\b|congenit|neonat/.test(p));
  if (!achadas.length) return pediatrica ? ["Pediatria"] : [];
  const ordem = [];
  if (pediatrica || achadas[0].includes("Pediatria")) ordem.push("Pediatria");
  for (const ms of [...achadas].reverse()) for (const m of ms) if (!ordem.includes(m)) ordem.push(m);
  return ordem;
}

/** Temas cujo nome bate com uma parte do caminho, procurando da parte mais funda para a mais rasa. */
function temasDoNome(caminho, modelo, materias) {
  const partes = caminho.split("::").filter((p) => p && !GENERICOS.test(p)).reverse();
  for (const [i, p0] of partes.entries()) {
    const p = semPrefixoDeArea(p0).replace(/\(teoria\)|\bpt\.?\s*\d+|\bparte\s+[ivx\d]+/g, " ").trim();
    const ws = new Set(palavras(p));
    if (!ws.size) continue;
    const chave = normalizar(p).replace(/[^a-z0-9]+/g, " ").trim();
    let melhores = [], melhor = 0;
    for (const t of modelo.temas) {
      if (materias.length && !materias.includes(t.materia)) continue;
      if (!t.palavrasNome.size) continue;
      const comuns = [...t.palavrasNome].filter((w) => ws.has(w)).length;
      const a = comuns / t.palavrasNome.size, b = comuns / ws.size;
      const nota = chave === t.chaveNome ? 3 : Math.min(a, b) >= 0.6 ? 1 + Math.min(a, b) : a === 1 && ws.size <= 4 ? 1 : 0;
      if (nota > melhor) { melhor = nota; melhores = [t]; } else if (nota && nota === melhor) melhores.push(t);
    }
    // Na parte mais funda vale qualquer semelhança de nome; nas de cima, só o nome igual
    // ("Valvopatias::Estenose Aórtica" → Valvopatias, mas "Hemorragia Digestiva::Úlcera Péptica" vai pelo texto).
    if (melhores.length && (i === 0 || melhor === 3)) return melhores;
  }
  return [];
}

/** Partes do caminho que descrevem o assunto (sem raiz nem partes genéricas), como texto. */
const textoDoCaminho = (caminho) => caminho.split("::").filter((p) => p && !GENERICOS.test(p)).map(semPrefixoDeArea).join(" ");

/** Etapa 1: só pelo caminho do baralho (regra ou nome do tema). */
export function classificarPeloBaralho(nota, modelo) {
  const caminho = caminhoDoBaralho(nota.baralho);
  for (const [re, materia, tema] of REGRAS) {
    if (!re.test(caminho)) continue;
    if (Array.isArray(tema)) {
      const cs = tema.map((n) => temaPorNome(modelo, materia, n)).filter(Boolean);
      return { topicoId: null, materia, candidatos: cs.length ? cs : null, materias: [materia] };
    }
    if (tema) {
      const t = temaPorNome(modelo, materia, tema);
      if (t) return { topicoId: t.id, materia: t.materia, candidatos: null, materias: [materia] };
    }
    const porNome = temasDoNome(caminho, modelo, [materia]);
    if (porNome.length === 1) return { topicoId: porNome[0].id, materia, candidatos: null, materias: [materia] };
    return { topicoId: null, materia, candidatos: porNome.length ? porNome : null, materias: [materia] };
  }
  const materias = especialidadesDoCaminho(caminho);
  // Na Pediatria, o tema vem primeiro da Pediatria; se não houver, da especialidade mais funda.
  const ordem = materias[0] === "Pediatria" ? [["Pediatria"], materias] : [materias];
  for (const ms of ordem) {
    const porNome = temasDoNome(caminho, modelo, ms);
    if (porNome.length === 1) return { topicoId: porNome[0].id, materia: porNome[0].materia, candidatos: null, materias };
    if (porNome.length > 1) return { topicoId: null, materia: porNome[0].materia, candidatos: porNome, materias };
  }
  return { topicoId: null, materia: materias[0] ?? null, candidatos: null, materias };
}

/** Etapa 2: pelo texto, entre os candidatos da etapa 1 ou os temas das especialidades do caminho. */
export function classificarPeloTexto(nota, modelo, pista, { similaridadeMinima = 0.04 } = {}) {
  const caminho = caminhoDoBaralho(nota.baralho ?? "");
  const dc = textoDoCaminho(caminho);
  const ws = palavras(`${textoDaNota(nota.frente)} ${textoDaNota(nota.verso)} ${dc} ${dc} ${dc}`);
  const tf = vetor(ws);
  const q = new Map();
  let norma = 0;
  for (const [w, n] of tf) { const x = (1 + Math.log(n)) * modelo.idf(w); q.set(w, x); norma += x * x; }
  norma = Math.sqrt(norma) || 1;
  const materias = pista?.materias ?? [];
  const concorrem = (pista?.candidatos ?? modelo.temas.filter((t) => !materias.length || materias.includes(t.materia)))
    .map((t) => modelo.porId.get(t.id) ?? t);
  let p = null, seg = null;
  for (const t of concorrem) {
    let s = 0;
    for (const [w, x] of q) { const y = t.perfil.get(w); if (y) s += (x / norma) * y; }
    // A especialidade principal do caminho tem preferência sobre as outras.
    if (materias.length > 1 && t.materia !== materias[0]) s *= 0.85;
    if (!p || s > p.s) { seg = p; p = { t, s }; } else if (!seg || s > seg.s) seg = { t, s };
  }
  const margem = p ? Number((p.s - (seg?.s ?? 0)).toFixed(4)) : null;
  if (!p || (p.s < similaridadeMinima && !materias.length)) return { topicoId: null, materia: materias[0] ?? null, confianca: "sem_tema", margem };
  return { topicoId: p.t.id, materia: p.t.materia, confianca: "texto", margem };
}

/** Classifica uma nota { frente, verso, tags, baralho } num modelo só (etapas 1 e 2). */
export function classificar(nota, modelo) {
  const b = classificarPeloBaralho(nota, modelo);
  if (b.topicoId) return { topicoId: b.topicoId, materia: b.materia, confianca: "baralho", margem: null };
  return classificarPeloTexto(nota, modelo, b);
}

/**
 * Classifica todas as notas em duas passadas: primeiro as que o caminho resolve; depois o texto,
 * com os perfis dos temas enriquecidos pelas notas da primeira passada.
 */
export function classificarTodas(notas, banco, opcoes = {}) {
  const base = prepararModelo(banco, opcoes);
  const pistas = notas.map((n) => classificarPeloBaralho(n, base));
  const extras = new Map();
  notas.forEach((n, i) => {
    const id = pistas[i].topicoId;
    if (!id) return;
    if (!extras.has(id)) extras.set(id, []);
    extras.get(id).push(`${textoDaNota(n.frente)} ${textoDaNota(n.verso)}`);
  });
  const modelo = prepararModelo(banco, { ...opcoes, extras });
  const resultado = notas.map((n, i) => (pistas[i].topicoId
    ? { topicoId: pistas[i].topicoId, materia: pistas[i].materia, confianca: "baralho", margem: null }
    : classificarPeloTexto(n, modelo, pistas[i])));
  return { resultado, modelo };
}

/** Pontuação do texto contra cada tema dado (para redistribuir questões nos temas novos). */
export function pontuar(texto, modelo, temas) {
  const tf = vetor(palavras(texto));
  const q = new Map();
  let norma = 0;
  for (const [w, n] of tf) { const x = (1 + Math.log(n)) * modelo.idf(w); q.set(w, x); norma += x * x; }
  norma = Math.sqrt(norma) || 1;
  return temas.map((t) => {
    let s = 0;
    for (const [w, x] of q) { const y = t.perfil.get(w); if (y) s += (x / norma) * y; }
    return { t, s };
  }).sort((a, b) => b.s - a.s);
}
