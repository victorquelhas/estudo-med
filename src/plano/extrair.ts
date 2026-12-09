import { normalizar } from "../db/repo";

export interface TopicoConhecido { id: number; nome: string; especialidade: string }
export interface SugestaoMateria {
  nome: string;
  especialidade: string | null;
  topicos: { id: number; nome: string; especialidade: string; linha: string }[];
  /** Linhas do plano que não bateram com nenhum tema do banco (podem virar tópicos novos). */
  semTema: string[];
}

const PARADAS = new Set(["de", "da", "do", "das", "dos", "e", "em", "a", "o", "as", "os", "na", "no", "nas", "nos", "ao", "aos", "com", "por", "para", "parte", "pt", "i", "ii", "iii", "iv", "um", "uma", "the", "introducao", "aula", "aulas", "tema", "temas", "modulo", "unidade", "semana"]);
const tokens = (s: string) => normalizar(s).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((t) => t.length >= 3 && !PARADAS.has(t));
/** Radical simples (tira plural e terminações comuns) para "arritmias" bater com "arritmia". */
const radical = (t: string) => t.replace(/(oes|aes|ais|eis|is|es|s)$/, "").slice(0, 7);

/** Tira numeração e marcadores do começo da linha ("1.2 –", "•", "a)", "Aula 3:"). */
export function limparLinha(l: string): string {
  return l.replace(/^\s*(?:[-–•*·▪◦]+|\(?[a-z]\)|\d+(?:\.\d+)*[.)]?|(?:aula|semana|m[oó]dulo|unidade)\s*\d+\s*[:.\-–]?)\s*[-–:]?\s*/i, "").trim();
}

/** É um título de matéria? Linha curta em maiúsculas, ou que começa com Disciplina/Módulo/Matéria, ou numeração de 1º nível. */
function ehTitulo(bruta: string, limpa: string, especialidades: string[]): boolean {
  if (!limpa || limpa.length > 70) return false;
  if (/^\s*(disciplina|m[oó]dulo|mat[eé]ria|unidade curricular|eixo)\b/i.test(bruta)) return true;
  const letras = limpa.replace(/[^A-Za-zÀ-ú]/g, "");
  // Em maiúsculas e não uma sigla solta ("DPOC", "IAM" são temas, não matérias).
  if (letras.length >= 6 && letras === letras.toUpperCase()) return true;
  return especialidades.some((e) => normalizar(e) === normalizar(limpa));
}

/** Duas palavras batem: mesmo radical, ou uma contém o radical da outra ("arritmias" ↔ "bradiarritmias"). */
const bate = (a: string, b: string) => {
  const ra = radical(a), rb = radical(b);
  return ra === rb || (ra.length >= 5 && b.includes(ra)) || (rb.length >= 5 && a.includes(rb));
};

/** Sigla formada pelas iniciais ("hipertensão arterial sistêmica" → "has"). */
const sigla = (s: string) => normalizar(s).replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length > 2).map((w) => w[0]).join("");

/**
 * Pontua o quanto a linha fala do tema (0 a 1): o nome do tema inteiro na linha, ou a fração
 * das palavras do tema que estão na linha, ou das palavras da linha que estão no tema
 * (os nomes do banco são longos: "Insuficiência Cardíaca Parte 1 Classificação…"), ou a sigla.
 */
function pontuar(linha: string, t: TopicoConhecido, tkLinha: string[]): number {
  const nome = normalizar(t.nome);
  if (nome.length >= 4 && normalizar(linha).includes(nome)) return 1;
  const tt = tokens(t.nome);
  if (!tt.length || !tkLinha.length) return 0;
  const doTema = tt.filter((x) => tkLinha.some((y) => bate(x, y))).length / tt.length;
  const daLinha = tkLinha.filter((y) => tt.some((x) => bate(x, y))).length / tkLinha.length;
  const sg = sigla(linha);
  const porSigla = sg.length >= 3 && normalizar(t.nome).split(/[^a-z]+/).includes(sg) ? 1 : 0;
  return Math.max(doTema, daLinha, porSigla);
}

/**
 * Lê um plano de estudos (texto) e sugere matérias com os temas do banco que aparecem nelas.
 * Títulos viram matérias; as linhas abaixo de cada título são comparadas com os temas.
 * Sem títulos reconhecíveis, agrupa os temas encontrados por especialidade.
 */
export function extrairPlano(texto: string, temas: TopicoConhecido[], especialidades: string[]): SugestaoMateria[] {
  const linhas = texto.replace(/\r/g, "").split("\n").map((b) => ({ bruta: b, limpa: limparLinha(b) })).filter((l) => l.limpa.length >= 3);
  const grupos: { nome: string | null; linhas: string[] }[] = [];
  for (const l of linhas) {
    if (ehTitulo(l.bruta, l.limpa, especialidades)) grupos.push({ nome: l.limpa.replace(/^(disciplina|m[oó]dulo|mat[eé]ria)\s*[:\-–]?\s*/i, ""), linhas: [] });
    else (grupos[grupos.length - 1] ?? grupos[grupos.push({ nome: null, linhas: [] }) - 1]).linhas.push(l.limpa);
  }

  // Temas da especialidade da matéria vêm na frente (Asma em Pneumologia antes de Asma em Pediatria).
  const casar = (linha: string, esp: string | null) => {
    const tk = tokens(linha);
    const achados = temas.map((t) => ({ t, p: pontuar(linha, t, tk) })).filter((x) => x.p >= 0.7);
    const daEsp = esp ? achados.filter((x) => x.t.especialidade === esp) : [];
    return (daEsp.length ? daEsp : achados).sort((a, b) => b.p - a.p || a.t.nome.length - b.t.nome.length).slice(0, 3);
  };

  const sugerir = (nome: string | null, ls: string[]): SugestaoMateria => {
    const topicos: SugestaoMateria["topicos"] = [];
    const semTema: string[] = [];
    const espDoNome = nome ? especialidades.find((e) => normalizar(nome).includes(normalizar(e))) ?? null : null;
    for (const l of ls) {
      const achados = casar(l, espDoNome);
      if (!achados.length) { semTema.push(l); continue; }
      for (const { t } of achados) if (!topicos.some((x) => x.id === t.id)) topicos.push({ id: t.id, nome: t.nome, especialidade: t.especialidade, linha: l });
    }
    // Especialidade: a do título, se for uma; senão a mais comum entre os temas achados.
    const doTitulo = nome ? especialidades.find((e) => normalizar(nome).includes(normalizar(e))) : undefined;
    const contagem = new Map<string, number>();
    for (const t of topicos) contagem.set(t.especialidade, (contagem.get(t.especialidade) ?? 0) + 1);
    const maisComum = [...contagem].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return { nome: nome ?? maisComum ?? "Matéria do plano", especialidade: doTitulo ?? maisComum, topicos, semTema };
  };

  const comTitulo = grupos.filter((g) => g.nome);
  if (comTitulo.length) {
    const solto = grupos.find((g) => !g.nome);
    const r = comTitulo.map((g) => sugerir(g.nome, g.linhas));
    if (solto?.linhas.length) {
      const s = sugerir(null, solto.linhas);
      if (s.topicos.length) r.unshift(s);
    }
    return r.filter((s) => s.topicos.length || s.semTema.length);
  }
  // Sem títulos: uma matéria por especialidade dos temas encontrados.
  const tudo = sugerir(null, grupos.flatMap((g) => g.linhas));
  const porEsp = new Map<string, SugestaoMateria>();
  for (const t of tudo.topicos) {
    const s = porEsp.get(t.especialidade) ?? { nome: t.especialidade, especialidade: t.especialidade, topicos: [], semTema: [] };
    s.topicos.push(t); porEsp.set(t.especialidade, s);
  }
  const r = [...porEsp.values()];
  if (r.length && tudo.semTema.length) r[r.length - 1].semTema = tudo.semTema;
  return r;
}
