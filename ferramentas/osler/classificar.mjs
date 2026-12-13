// Classificação das notas do baralho Osler nos temas do banco de questões
// (as mesmas "tags" das questões: especialidade › tema).
//
// Duas etapas, da mais confiável para a menos:
//  1. "tag": as tags e o caminho do baralho da nota (ex.: "Osler::Cardiologia::Valvopatias")
//     batem com o nome de um tema do banco.
//  2. "texto": o texto da nota é comparado (TF-IDF, cosseno) com o perfil de cada tema, montado
//     com as questões já classificadas do banco e com as etiquetas finas delas. Se a especialidade
//     foi achada pelas tags, só os temas dela concorrem.
// Notas com pouca folga ficam sem tema (vão para "Osler › <especialidade> › Outros").

const PARADAS = new Set(`a o as os um uma uns umas de da do das dos em na no nas nos por para pela pelo pelas pelos com sem
e ou que se ao aos à às é são ser foi como mais menos muito qual quais quando onde mas nao não sim ja já seu sua seus suas
este esta estes estas esse essa esses essas isso isto entre sobre até apos após ate pode podem deve devem tem têm ter há
paciente pacientes anos ano dia dias caso quadro clinico clínico exame exames sobre seguinte alternativa correta incorreta
the of and in to is for cx c1 c2 c3 c4 c5 b i br div span nbsp amp lt gt img src class style cloze`.split(/\s+/));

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
  return normalizar(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !PARADAS.has(w) && !/^\d+$/.test(w));
}

// Nomes que os baralhos costumam usar para as especialidades do banco.
const SINONIMOS = {
  Cardiologia: ["cardio", "cardiologia"],
  Cirurgia: ["cirurgia", "cirurgia geral", "cir", "trauma", "cirurgia do trauma", "atls"],
  Dermatologia: ["dermato", "dermatologia"],
  Endocrinologia: ["endocrino", "endocrinologia", "endocrinologia e metabologia"],
  Gastroenterologia: ["gastro", "gastroenterologia"],
  Ginecologia: ["gineco", "ginecologia"],
  Hematologia: ["hemato", "hematologia"],
  Hepatologia: ["hepato", "hepatologia"],
  Infectologia: ["infecto", "infectologia", "dip", "doencas infecciosas"],
  "Medicina Preventiva": ["preventiva", "medicina preventiva", "saude coletiva", "medicina social", "epidemiologia", "sus", "etica", "etica medica", "bioestatistica"],
  Nefrologia: ["nefro", "nefrologia"],
  Neurologia: ["neuro", "neurologia"],
  Obstetricia: ["obstetricia", "obst", "obstetrica"],
  Oftalmologia: ["oftalmo", "oftalmologia"],
  Ortopedia: ["orto", "ortopedia", "ortopedia e traumatologia"],
  Otorrinologia: ["otorrino", "otorrinolaringologia", "otorrinologia", "orl"],
  Pediatria: ["pediatria", "pedia", "ped", "neonatologia", "neonato", "puericultura"],
  Pneumologia: ["pneumo", "pneumologia"],
  Psiquiatria: ["psiquiatria", "psiq", "psiquiatra"],
  Reumatologia: ["reumato", "reumatologia"],
};

/** Partes das tags e do caminho do baralho: "#Osler::02_Cardio::IAM" → ["osler", "cardio", "iam"]. */
export function segmentos(nota) {
  const brutos = [...String(nota.tags ?? "").split(/\s+/), String(nota.baralho ?? "")]
    .flatMap((t) => t.split("::"))
    .map((s) => normalizar(s).replace(/^[#\d._\s-]+/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return [...new Set(brutos)];
}

function vetor(ws) {
  const v = new Map();
  for (const w of ws) v.set(w, (v.get(w) ?? 0) + 1);
  return v;
}

/**
 * Prepara o modelo a partir do banco de questões (better-sqlite3).
 * temas: [{ id, materia, nome, perfil: Map(palavra → peso) }]
 */
export function prepararModelo(banco, { maxQuestoesPorTema = 400 } = {}) {
  const temas = banco.prepare("SELECT t.id, t.nome, m.nome AS materia FROM topicos t JOIN materias m ON m.id = t.materia_id").all();
  const docs = new Map(temas.map((t) => [t.id, []]));
  // Nome do tema e da especialidade contam muito; etiquetas finas das questões, bastante; enunciados, o resto.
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
  // IDF entre os temas.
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
  return { temas: perfis, idf };
}

/** Especialidade (nome da matéria no banco) indicada pelas tags/baralho, se houver. */
export function especialidadeDasTags(segs, modelo) {
  const materias = [...new Set(modelo.temas.map((t) => t.materia))];
  for (const s of segs) {
    for (const m of materias) {
      const nomes = [normalizar(m), ...(SINONIMOS[m] ?? [])];
      if (nomes.some((n) => s === n || s.startsWith(`${n} `) || s.endsWith(` ${n}`))) return m;
    }
  }
  return null;
}

/** Tema cujo nome bate com alguma tag (todas as palavras do nome do tema aparecem na tag, ou o contrário). */
function temaDasTags(segs, modelo, materia) {
  let melhor = null;
  for (const t of modelo.temas) {
    if (materia && t.materia !== materia) continue;
    if (!t.palavrasNome.size) continue;
    for (const s of segs) {
      const ws = new Set(palavras(s));
      if (!ws.size) continue;
      const comuns = [...t.palavrasNome].filter((w) => ws.has(w)).length;
      // Proporção das palavras do tema presentes na tag e da tag presentes no tema.
      const a = comuns / t.palavrasNome.size, b = comuns / ws.size;
      const nota = s === t.chaveNome ? 2 : Math.min(a, b) >= 0.6 ? 1 + Math.min(a, b) / 2 : a === 1 && ws.size <= 6 ? 1 : 0;
      if (nota > 0 && (!melhor || nota > melhor.nota)) melhor = { tema: t, nota };
    }
  }
  return melhor?.tema ?? null;
}

/** Classifica uma nota { frente, verso, tags, baralho }. */
export function classificar(nota, modelo, { folgaMinima = 0.005, similaridadeMinima = 0.05 } = {}) {
  const segs = segmentos(nota);
  const materia = especialidadeDasTags(segs, modelo);
  const pelaTag = temaDasTags(segs, modelo, materia);
  if (pelaTag) return { topicoId: pelaTag.id, materia: pelaTag.materia, confianca: "tag", margem: null };
  const ws = palavras(`${textoDaNota(nota.frente)} ${textoDaNota(nota.verso)} ${segs.join(" ")}`);
  const tf = vetor(ws);
  const q = new Map();
  let norma = 0;
  for (const [w, n] of tf) { const x = (1 + Math.log(n)) * modelo.idf(w); q.set(w, x); norma += x * x; }
  norma = Math.sqrt(norma) || 1;
  const notas = [];
  for (const t of modelo.temas) {
    if (materia && t.materia !== materia) continue;
    let s = 0;
    for (const [w, x] of q) { const y = t.perfil.get(w); if (y) s += (x / norma) * y; }
    notas.push({ t, s });
  }
  notas.sort((a, b) => b.s - a.s);
  const [p, seg] = notas;
  if (!p || p.s < similaridadeMinima || (seg && p.s - seg.s < folgaMinima)) {
    return { topicoId: null, materia: materia ?? (p && p.s >= similaridadeMinima ? p.t.materia : null), confianca: "sem_tema", margem: p ? p.s - (seg?.s ?? 0) : null };
  }
  return { topicoId: p.t.id, materia: p.t.materia, confianca: "texto", margem: Number((p.s - (seg?.s ?? 0)).toFixed(4)) };
}
