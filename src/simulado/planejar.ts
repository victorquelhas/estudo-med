import type { PerfilProva } from "./perfil";
import mapaTemas from "./mapa-temas.json";

/** Questão candidata a entrar no simulado (vem do banco de questões, etapa 2). */
export interface Candidata {
  id: number;
  banca: string;          // sigla como está no banco, ex. "USP RP"
  especialidade: string;  // especialidade-raiz
  caminho: string;        // "Pediatria › Imunizações"
  ano?: number | null;
  jaFeita?: boolean;
  /** Grande área como vem no banco ("Clínica Médica", "Psiquiatria/Otorrino/Ortopedia/Oftalmo"…). */
  area?: string | null;
}

export interface OpcoesSimulado {
  total: number;
  /** Incluir bancas sem relação com a prova quando faltar questão. Padrão: sim. */
  completarComOutras?: boolean;
  /** Gerador aleatório (0..1); permite testes determinísticos. */
  aleatorio?: () => number;
  /** Ajustar a divisão por especialidade às provas reais da banca no banco (padrão: sim). */
  calibrar?: boolean | { anos?: number; ateAno?: number; forcaDoGuia?: number };
}

export interface ResultadoSimulado {
  questoes: Candidata[];
  cotas: Record<string, number>;       // especialidade -> questões planejadas
  porOrigem: { propria: number; irmas: number; outras: number };
  faltaram: number;
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const siglaNorm = (s: string) => norm(s).replace(/[^a-z0-9]/g, "");

/** Peso de cada especialidade-raiz na prova, somando 1. */
export function pesosPorEspecialidade(perfil: PerfilProva): Record<string, number> {
  const pesos: Record<string, number> = {};
  const somaAreas = perfil.areas.reduce((s, a) => s + a.peso, 0) || 1;
  for (const a of perfil.areas) {
    const pa = a.peso / somaAreas;
    if (a.especialidades.length === 1) {
      pesos[a.especialidades[0]] = (pesos[a.especialidades[0]] ?? 0) + pa;
      continue;
    }
    // Temas que apontam para uma especialidade levam a sua fatia; o resto segue o peso nacional (ou partes iguais).
    const daArea: Record<string, number> = {};
    let usado = 0;
    for (const t of a.temas) {
      if (t.especialidade) {
        daArea[t.especialidade] = (daArea[t.especialidade] ?? 0) + t.percentual;
        usado += t.percentual;
      }
    }
    const resto = Math.max(0, 100 - usado);
    // O que os temas não cobrem (outras subáreas) é dividido entre todas as especialidades da área.
    const alvo = a.especialidades;
    const base = (e: string) => perfil.pesoBase?.[e] ?? 1;
    const somaBase = alvo.reduce((s, e) => s + base(e), 0) || 1;
    for (const e of alvo) daArea[e] = (daArea[e] ?? 0) + (resto * base(e)) / somaBase;
    const soma = Object.values(daArea).reduce((s, v) => s + v, 0) || 1;
    for (const [e, v] of Object.entries(daArea)) pesos[e] = (pesos[e] ?? 0) + (pa * v) / soma;
  }
  // Destaques de especialidade inteira (palavra "") com incidência alta dão um empurrão.
  for (const d of perfil.destaques) {
    if (d.palavras.length === 1 && d.palavras[0] === "" && pesos[d.especialidade] !== undefined) {
      if (d.tipo === "incidencia") pesos[d.especialidade] = Math.max(pesos[d.especialidade], d.valor / 100);
      if (d.tipo === "acimaMedia") pesos[d.especialidade] *= 1 + d.valor / 200;
      if (d.tipo === "menosIncidente") pesos[d.especialidade] *= 0.5;
    }
  }
  const total = Object.values(pesos).reduce((s, v) => s + v, 0) || 1;
  for (const e of Object.keys(pesos)) pesos[e] /= total;
  return pesos;
}

/** Grande área (como o banco agrupa as provas) de cada especialidade. */
export function grandeArea(especialidade: string): string {
  if (["Cirurgia", "Pediatria", "Ginecologia", "Obstetrícia", "Medicina Preventiva"].includes(especialidade)) return especialidade;
  if (["Psiquiatria", "Otorrinolaringologia", "Ortopedia", "Oftalmologia"].includes(especialidade)) return "Psiquiatria/Otorrino/Ortopedia/Oftalmo";
  return "Clínica Médica";
}
/** Grande área da questão: a que o banco dá ou, sem ela, a da especialidade do tema. */
export const areaDaQuestao = (q: Pick<Candidata, "area" | "especialidade">) =>
  q.area ? (norm(q.area) === "obstetricia" ? "Obstetrícia" : q.area) : q.especialidade ? grandeArea(q.especialidade) : null;

/**
 * Provas completas da banca no banco: anos com 80 a 250 questões (até duas aplicações) 5 ou mais grandes áreas com 5% ou mais e nenhuma com mais de 40%.
 * (Anos com poucas questões estão incompletos; com muitas, misturam outras provas da instituição.)
 */
export function provasCompletas(perfil: PerfilProva, banco: Candidata[], op: { anos?: number; ateAno?: number } = {}): Candidata[] {
  const siglas = new Set(perfil.siglasNoBanco.map(siglaNorm));
  const proprias = banco.filter((q) => siglas.has(siglaNorm(q.banca)) && q.ano && (!op.ateAno || q.ano <= op.ateAno));
  const porAno = new Map<number, Candidata[]>();
  for (const q of proprias) porAno.set(q.ano!, [...(porAno.get(q.ano!) ?? []), q]);
  const anos = [...porAno.entries()]
    .filter(([, qs]) => {
      if (qs.length < 80 || qs.length > 250) return false;
      // Prova geral: pelo menos 5 grandes áreas com 5% ou mais (exclui provas de uma área só, como R+ de GO).
      const conta = new Map<string, number>();
      for (const q of qs) { const a = areaDaQuestao(q); if (a) conta.set(a, (conta.get(a) ?? 0) + 1); }
      const n = [...conta.values()].reduce((a, b) => a + b, 0);
      // e nenhuma área com mais de 40% (prova de uma área só misturada no mesmo ano).
      return [...conta.values()].filter((x) => x >= n * 0.05).length >= 5 && Math.max(...conta.values()) <= n * 0.4;
    })
    .map(([a]) => a).sort((a, b) => b - a).slice(0, op.anos ?? 3);
  return proprias.filter((q) => anos.includes(q.ano!));
}

/**
 * Pesos por especialidade ajustados às provas reais da própria banca que estão no banco
 * (últimas 3 provas completas). Mistura com o guia como se o guia valesse `forcaDoGuia` questões:
 * com poucas provas no banco, o guia pesa mais. Primeiro acerta o tamanho de cada grande área
 * (pela área que o banco dá a todas as questões); depois divide a área entre as especialidades.
 */
export function pesosCalibrados(perfil: PerfilProva, banco: Candidata[], op: { anos?: number; ateAno?: number; forcaDoGuia?: number } = {}): Record<string, number> {
  if (perfil.componentes?.length) {
    const m: Record<string, number> = {};
    for (const c of perfil.componentes) for (const [e, w] of Object.entries(pesosCalibrados(c, banco, op))) m[e] = (m[e] ?? 0) + w / perfil.componentes.length;
    return m;
  }
  const guia = pesosPorEspecialidade(perfil);
  const reais = provasCompletas(perfil, banco, op);
  if (!reais.length) return guia;
  const k = op.forcaDoGuia ?? 100;
  // Especialidades: só as questões já classificadas em tema.
  const classif = reais.filter((q) => q.especialidade);
  const conta: Record<string, number> = {};
  for (const q of classif) conta[q.especialidade] = (conta[q.especialidade] ?? 0) + 1;
  const res: Record<string, number> = {};
  for (const e of new Set([...Object.keys(guia), ...Object.keys(conta)])) res[e] = ((conta[e] ?? 0) + k * (guia[e] ?? 0)) / (classif.length + k);
  // Grandes áreas: todas as questões das provas.
  const areaReal: Record<string, number> = {};
  for (const q of reais) { const a = areaDaQuestao(q); if (a) areaReal[a] = (areaReal[a] ?? 0) + 1; }
  const nArea = Object.values(areaReal).reduce((s, v) => s + v, 0);
  const areaGuia: Record<string, number> = {}, areaAtual: Record<string, number> = {};
  for (const [e, w] of Object.entries(guia)) areaGuia[grandeArea(e)] = (areaGuia[grandeArea(e)] ?? 0) + w;
  for (const [e, w] of Object.entries(res)) areaAtual[grandeArea(e)] = (areaAtual[grandeArea(e)] ?? 0) + w;
  for (const e of Object.keys(res)) {
    const a = grandeArea(e);
    const alvo = ((areaReal[a] ?? 0) + k * (areaGuia[a] ?? 0)) / (nArea + k);
    if (areaAtual[a] > 0) res[e] *= alvo / areaAtual[a];
  }
  const soma = Object.values(res).reduce((s, v) => s + v, 0) || 1;
  for (const e of Object.keys(res)) res[e] /= soma;
  return res;
}

/** Divide `total` questões pelas especialidades (maiores restos). */
export function cotas(pesos: Record<string, number>, total: number): Record<string, number> {
  const linhas = Object.entries(pesos).map(([e, p]) => ({ e, exato: p * total }));
  const res: Record<string, number> = {};
  let dado = 0;
  for (const l of linhas) { res[l.e] = Math.floor(l.exato); dado += res[l.e]; }
  linhas.sort((a, b) => (b.exato % 1) - (a.exato % 1) || b.exato - a.exato);
  for (let i = 0; dado < total && i < linhas.length; i++, dado++) res[linhas[i].e]++;
  return res;
}

/** Sinal de incidência que o perfil da prova dá para o tema de uma questão. */
export interface SinalTema {
  tipo: "tema" | "top" | "incidencia" | "acimaMedia" | "menosIncidente";
  nome: string;        // nome no guia
  valor: number;       // tema: % da área; incidencia/menosIncidente: % da prova; acimaMedia: % acima da média; top: 0
  prova: string;       // nome da prova
}

// Nomes do guia que não batem sozinhos com os temas do banco (revisado à mão).
const MAPA = Object.fromEntries(Object.entries(mapaTemas as Record<string, string[] | string>)
  .filter(([k]) => !k.startsWith("_"))
  .map(([k, v]) => [norm(k), (v as string[]).map(norm)]));

/** O nome do guia corresponde ao tema da questão? Primeiro pelo mapa revisado; senão, pelo nome. */
function nomeBate(nome: string, q: Pick<Candidata, "especialidade" | "caminho">): boolean | null {
  const c = norm(q.caminho);
  const mapa = MAPA[norm(nome)];
  if (mapa) return mapa.some((m) => m === c || m === norm(q.especialidade));
  const n = norm(nome);
  return n.length > 2 && (c.includes(n) || c.split(" › ").some((p) => p.length > 3 && n.includes(p)));
}

/** Tudo o que o guia de incidência da prova diz sobre o tema desta questão. */
export function sinaisDoTema(perfil: PerfilProva, q: Pick<Candidata, "especialidade" | "caminho">): SinalTema[] {
  if (perfil.componentes?.length) return perfil.componentes.flatMap((p) => sinaisDoTema(p, q));
  const c = norm(q.caminho);
  const sinais: SinalTema[] = [];
  const prova = perfil.nome;
  for (const a of perfil.areas) {
    const daArea = a.especialidades.includes(q.especialidade);
    for (const t of a.temas) {
      const m = MAPA[norm(t.nome)];
      if ((m || daArea) && nomeBate(t.nome, q)) sinais.push({ tipo: "tema", nome: t.nome, valor: t.percentual, prova });
    }
    for (const t of a.assuntosTop) {
      const m = MAPA[norm(t)];
      if ((m || daArea) && nomeBate(t, q)) sinais.push({ tipo: "top", nome: t, valor: 0, prova });
    }
  }
  for (const d of perfil.destaques) {
    const todos = d.palavras.length === 1 && d.palavras[0] === "";
    if (todos) continue; // especialidade inteira: já entra na cota da especialidade
    const m = MAPA[norm(d.nome)];
    const bate = m ? m.includes(c) : d.especialidade === q.especialidade && d.palavras.some((p) => p && c.includes(norm(p)));
    if (bate) sinais.push({ tipo: d.tipo, nome: d.nome, valor: d.valor, prova });
  }
  return sinais;
}

/**
 * Quanto o tema da questão pesa no sorteio, segundo o guia da prova (1 = neutro).
 * A chance de um tema sair já acompanha quantas vezes ele caiu nas provas (o banco é feito de provas reais);
 * o guia multiplica por cima:
 * - tema da lista da área com p% da área: × (1 + p/10)       (ex.: 35% → ×4,5)
 * - entre os assuntos mais cobrados: × 2
 * - tema em destaque com p% da prova: × (1 + p/2)             (ex.: 5,5% → ×3,7)
 * - tema acima da média nacional em p%: × (1 + p/100)         (ex.: +124% → ×2,2)
 * - tema pouco cobrado: × 0,3
 * Com várias provas-alvo, vale a prova em que o tema pesa mais.
 */
const memoPeso = new WeakMap<PerfilProva, Map<string, number>>();
export function pesoDoTema(perfil: PerfilProva, q: Pick<Candidata, "especialidade" | "caminho">): number {
  let m = memoPeso.get(perfil);
  if (!m) { m = new Map(); memoPeso.set(perfil, m); }
  const chave = `${q.especialidade}|${q.caminho}`;
  let v = m.get(chave);
  if (v === undefined) { v = pesoDoTemaSemCache(perfil, q); m.set(chave, v); }
  return v;
}
function pesoDoTemaSemCache(perfil: PerfilProva, q: Pick<Candidata, "especialidade" | "caminho">): number {
  if (perfil.componentes?.length) return Math.max(...perfil.componentes.map((p) => pesoDoTema(p, q)));
  let peso = 1, top = false, temaPct = 0;
  for (const s of sinaisDoTema(perfil, q)) {
    if (s.tipo === "tema") temaPct = Math.max(temaPct, s.valor);
    else if (s.tipo === "top") top = true;
    else if (s.tipo === "incidencia") peso *= 1 + s.valor / 2;
    else if (s.tipo === "acimaMedia") peso *= 1 + s.valor / 100;
    else peso *= 0.3;
  }
  if (temaPct) peso *= 1 + temaPct / 10;
  if (top) peso *= 2;
  return peso;
}

export type NivelFrequencia = "alta" | "acima" | "baixa";
export interface Frequencia { nivel: NivelFrequencia; motivo: string; peso: number }

/** Frase com o sinal mais forte do guia para o tema (para o marcador). */
function motivoDe(sinais: SinalTema[]): string {
  const fmt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const maior = (t: SinalTema["tipo"]) => sinais.filter((s) => s.tipo === t).sort((a, b) => b.valor - a.valor)[0];
  const inc = maior("incidencia"); if (inc) return `${inc.prova}: ${fmt(inc.valor)}% da prova (${inc.nome})`;
  const ac = maior("acimaMedia"); if (ac) return `${ac.prova}: ${fmt(ac.valor)}% acima da média nacional (${ac.nome})`;
  const tema = maior("tema"); if (tema) return `${tema.prova}: ${fmt(tema.valor)}% das questões da área (${tema.nome})`;
  const top = maior("top"); if (top) return `${top.prova}: entre os assuntos mais cobrados (${top.nome})`;
  const baixo = maior("menosIncidente"); if (baixo) return `${baixo.prova}: só ${fmt(baixo.valor)}% da prova (${baixo.nome})`;
  return "";
}

/**
 * Marcador de frequência para cada tema do banco, comparando os temas entre si:
 * "alta" = o peso do tema (pesoDoTema, na prova-alvo em que pesa mais) está entre os 20% maiores
 * e é pelo menos o dobro do neutro; "acima" = acima da média nacional sem chegar a alta;
 * "baixa" = o guia diz que é pouco cobrado.
 */
export function mapaDeFrequencia(perfis: PerfilProva[], temas: Pick<Candidata, "especialidade" | "caminho">[]): Map<string, Frequencia> {
  const res = new Map<string, Frequencia>();
  if (!perfis.length) return res;
  const linhas = temas.map((t) => {
    const sinais = perfis.flatMap((p) => sinaisDoTema(p, t));
    return { t, sinais, peso: Math.max(...perfis.map((p) => pesoDoTema(p, t))) };
  });
  const pesos = linhas.map((l) => l.peso).filter((p) => p > 1).sort((a, b) => a - b);
  const p80 = pesos.length ? pesos[Math.floor(pesos.length * 0.8)] : Infinity;
  const corte = Math.max(2, p80);
  for (const l of linhas) {
    if (!l.sinais.length) continue;
    const nivel: NivelFrequencia | null = l.peso >= corte ? "alta"
      : l.sinais.some((s) => s.tipo === "acimaMedia") && l.peso > 1 ? "acima"
      : l.peso < 1 ? "baixa" : null;
    if (nivel) res.set(norm(l.t.caminho), { nivel, motivo: motivoDe(l.sinais), peso: l.peso });
  }
  return res;
}

/** Procura o marcador de um caminho ("Cardiologia › Síncope") no mapa. */
export const frequenciaNoMapa = (mapa: Map<string, Frequencia>, caminho: string) => mapa.get(norm(caminho)) ?? null;

/** De onde vem a questão: da própria banca, de uma banca irmã (com similaridade) ou de outra. */
export function pesoDaBanca(perfil: PerfilProva, banca: string): { origem: "propria" | "irmas" | "outras"; peso: number } {
  const s = siglaNorm(banca);
  if (perfil.siglasNoBanco.some((x) => siglaNorm(x) === s)) return { origem: "propria", peso: 1 };
  const irma = perfil.bancasIrmas.find((b) => siglaNorm(b.sigla) === s);
  if (irma) {
    const sim = irma.similaridade ?? 75;
    // 75% de similaridade vale 0,3; 85% vale 0,7. Banca irmã sempre fica entre a própria e as outras.
    return { origem: "irmas", peso: Math.min(0.9, Math.max(0.2, (sim - 67.5) / 25)) };
  }
  return { origem: "outras", peso: 0.05 };
}


/** Chance de cada sorteio vir de cada origem; se a origem acabou, passa para a próxima. */
export const CHANCE_ORIGEM = { propria: 0.65, irmas: 0.3, outras: 0.05 } as const;
type Origem = keyof typeof CHANCE_ORIGEM;

/**
 * Sorteia `n` itens sem repetição: primeiro escolhe a origem (própria banca, irmã ou outra)
 * pela CHANCE_ORIGEM, depois um item dessa origem com peso (tema, parecença, ineditismo).
 */
export function sortearPorOrigem<T extends { origem: Origem; peso: number }>(pool: T[], n: number, rnd: () => number): T[] {
  const grupos: Record<Origem, T[]> = { propria: [], irmas: [], outras: [] };
  for (const x of pool) grupos[x.origem].push(x);
  const ordem: Origem[] = ["propria", "irmas", "outras"];
  const saida: T[] = [];
  while (saida.length < n) {
    const vivas = ordem.filter((o) => grupos[o].length);
    if (!vivas.length) break;
    const somaO = vivas.reduce((s, o) => s + CHANCE_ORIGEM[o], 0);
    let r = rnd() * somaO, o = vivas[0];
    for (const v of vivas) { if ((r -= CHANCE_ORIGEM[v]) <= 0) { o = v; break; } }
    const g = grupos[o];
    const soma = g.reduce((s, x) => s + x.peso, 0);
    let t = rnd() * soma, i = 0;
    while (i < g.length - 1 && (t -= g[i].peso) > 0) i++;
    saida.push(g.splice(i, 1)[0]);
  }
  return saida;
}

/** Parte de cada cota reservada aos temas fora dos mais cobrados (que variam de um ano para outro). */
export const PARTE_VARIAVEL = 0.25;
/** Tema com peso a partir disso conta como "mais cobrado" (o resto entra na parte variável). */
const TEMA_PRINCIPAL = 2;

/** Monta um simulado: cotas por especialidade, sorteio com peso por tema, banca e ineditismo. */
export function montarSimulado(perfil: PerfilProva, banco: Candidata[], op: OpcoesSimulado): ResultadoSimulado {
  const rnd = op.aleatorio ?? Math.random;
  const completar = op.completarComOutras ?? true;
  const calib = op.calibrar ?? true;
  const planejadas = cotas(calib ? pesosCalibrados(perfil, banco, typeof calib === "object" ? calib : {}) : pesosPorEspecialidade(perfil), op.total);
  const disponiveis = banco
    .map((q) => {
      const b = pesoDaBanca(perfil, q.banca);
      const tema = pesoDoTema(perfil, q);
      return { q, origem: b.origem, tema, peso: b.peso * tema * (q.jaFeita ? 0.25 : 1) };
    })
    .filter((x) => completar || x.origem !== "outras");

  const escolhidas: typeof disponiveis = [];
  const usadas = new Set<number>();
  const sortear = (pool: typeof disponiveis, n: number) => {
    const escolha = sortearPorOrigem(pool.filter((x) => !usadas.has(x.q.id)), n, rnd);
    for (const x of escolha) { usadas.add(x.q.id); escolhidas.push(x); }
  };

  // 1) Cada especialidade com a sua cota. Uma parte da cota (PARTE_VARIAVEL) vai para os temas fora dos
  //    mais cobrados, sorteando o tema por igual (e não pelo tamanho), para cobrir o que muda de ano para ano.
  for (const [esp, n] of Object.entries(planejadas)) {
    const daEsp = disponiveis.filter((x) => x.q.especialidade === esp);
    const nVar = n >= 3 ? Math.max(1, Math.round(n * PARTE_VARIAVEL)) : 0;
    if (nVar) {
      const variaveis = daEsp.filter((x) => x.tema < TEMA_PRINCIPAL);
      const porTema = new Map<string, number>();
      for (const x of variaveis) porTema.set(x.q.caminho, (porTema.get(x.q.caminho) ?? 0) + x.peso / x.tema);
      sortear(variaveis.map((x) => ({ ...x, peso: x.peso / x.tema / (porTema.get(x.q.caminho) || 1) })), nVar);
    }
    sortear(daEsp, n - escolhidas.filter((x) => x.q.especialidade === esp).length);
  }
  // 2) Se faltou questão em alguma especialidade, completa com o que houver, mantendo os pesos.
  const falta = op.total - escolhidas.length;
  if (falta > 0) sortear(disponiveis.filter((x) => x.q.especialidade in planejadas), falta);

  const porOrigem = { propria: 0, irmas: 0, outras: 0 };
  for (const x of escolhidas) porOrigem[x.origem]++;
  return { questoes: escolhidas.map((x) => x.q), cotas: planejadas, porOrigem, faltaram: op.total - escolhidas.length };
}

// ---------- Várias provas-alvo ----------

/** Preferência de uma banca para um conjunto de provas-alvo: vale a melhor entre elas. */
export function pesoDaBancaParaProvas(perfis: PerfilProva[], banca: string): { origem: "propria" | "irmas" | "outras"; peso: number } {
  if (perfis.length === 0) return { origem: "outras", peso: 1 };   // não tenho preferência: um grupo só, todos iguais
  let melhor = { origem: "outras" as "propria" | "irmas" | "outras", peso: 0 };
  for (const p of perfis) {
    const b = pesoDaBanca(p, banca);
    if (b.peso > melhor.peso) melhor = b;
  }
  return melhor;
}

/**
 * Treino por tema (ou por área, ou tudo): sorteia `n` questões das candidatas,
 * puxando primeiro as bancas escolhidas, depois as irmãs mais parecidas, e por último as outras.
 * Sem provas-alvo, todas as bancas valem o mesmo. Questões já feitas pesam menos.
 */
/** Banca conta como alvo: é de uma prova-alvo ou uma banca irmã. Sem prova-alvo, todas contam. */
export function ehBancaAlvo(perfis: PerfilProva[], banca: string | null | undefined): boolean {
  if (!perfis.length) return true;
  return !!banca && pesoDaBancaParaProvas(perfis, banca).origem !== "outras";
}

/**
 * Aplica a opção "Como usar as bancas-alvo" fora do simulado: devolve as candidatas e os perfis
 * que o sorteio deve usar. "so" deixa só as bancas-alvo e irmãs (se não sobrar nenhuma, mantém todas);
 * "ignorar" sorteia sem preferência de banca.
 */
export function aplicarUsoDasBancas<T extends Candidata>(uso: "priorizar" | "so" | "ignorar", perfis: PerfilProva[], cands: T[]): { cands: T[]; perfis: PerfilProva[] } {
  if (uso === "ignorar") return { cands, perfis: [] };
  if (uso === "so" && perfis.length) {
    const so = cands.filter((c) => ehBancaAlvo(perfis, c.banca));
    return { cands: so.length ? so : cands, perfis };
  }
  return { cands, perfis };
}

export function escolherQuestoes(perfis: PerfilProva[], candidatas: Candidata[], n: number, aleatorio: () => number = Math.random) {
  const pool = candidatas.map((q) => {
    const b = pesoDaBancaParaProvas(perfis, q.banca);
    const tema = perfis.length ? Math.max(...perfis.map((p) => pesoDoTema(p, q))) : 1;
    return { q, origem: b.origem, peso: b.peso * tema * (q.jaFeita ? 0.25 : 1) };
  });
  const saida = sortearPorOrigem(pool, n, aleatorio);
  const porOrigem = { propria: 0, irmas: 0, outras: 0 };
  for (const x of saida) porOrigem[x.origem]++;
  return { questoes: saida.map((x) => x.q), porOrigem };
}

/** Simulado para várias provas-alvo: mistura os perfis (média dos pesos) e une as bancas e irmãs. */
export function perfilCombinado(perfis: PerfilProva[]): PerfilProva | null {
  if (perfis.length === 0) return null;
  if (perfis.length === 1) return perfis[0];
  const pesos: Record<string, number> = {};
  for (const p of perfis) for (const [e, w] of Object.entries(pesosPorEspecialidade(p))) pesos[e] = (pesos[e] ?? 0) + w / perfis.length;
  const irmas = new Map<string, PerfilProva["bancasIrmas"][number]>();
  for (const p of perfis) for (const b of p.bancasIrmas) {
    const atual = irmas.get(b.sigla);
    if (!atual || (b.similaridade ?? 0) > (atual.similaridade ?? 0)) irmas.set(b.sigla, b);
  }
  return {
    id: perfis.map((p) => p.id).join("+"),
    nome: perfis.map((p) => p.nome).join(" + "),
    instituicao: "Combinação de provas-alvo",
    siglasNoBanco: perfis.flatMap((p) => p.siglasNoBanco),
    fontes: perfis.flatMap((p) => p.fontes),
    areas: Object.entries(pesos).map(([e, w]) => ({ area: e, peso: w * 100, especialidades: [e], temas: [], assuntosTop: [] })),
    destaques: [],
    bancasIrmas: [...irmas.values()].filter((b) => !perfis.some((p) => p.siglasNoBanco.includes(b.sigla))),
    notas: [],
    // Os temas e destaques de cada prova continuam valendo no sorteio (pesoDoTema usa o maior).
    componentes: perfis,
  };
}

/**
 * Troca uma fração das questões reais do simulado por inéditas (IA), mantendo a distribuição:
 * cada troca usa uma inédita do mesmo tema da questão que sai. Com livre, se faltar inédita do mesmo
 * tema, usa qualquer uma do pool (o pool já vem só dos temas escolhidos). O resto continua real.
 */
export function misturarIneditas<T extends Candidata>(reais: T[], ineditas: T[], fracao: number, op: { livre?: boolean; aleatorio?: () => number } = {}): { questoes: T[]; trocadas: number; pedidas: number } {
  const rnd = op.aleatorio ?? Math.random;
  const pedidas = Math.round(Math.max(0, Math.min(1, fracao)) * reais.length);
  if (!pedidas || !ineditas.length) return { questoes: reais, trocadas: 0, pedidas };
  const embaralhar = <X,>(l: X[]) => { const c = [...l]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return c; };
  const porTema = new Map<string, T[]>();
  for (const q of embaralhar(ineditas)) porTema.set(q.caminho, [...(porTema.get(q.caminho) ?? []), q]);
  const usadas = new Set<number>();
  const saida = [...reais];
  let trocadas = 0;
  const ordem = embaralhar(reais.map((_, i) => i));
  for (const i of ordem) {
    if (trocadas >= pedidas) break;
    const q = porTema.get(reais[i].caminho)?.find((x) => !usadas.has(x.id));
    if (q) { saida[i] = q; usadas.add(q.id); trocadas++; }
  }
  if (op.livre) {
    const resto = embaralhar(ineditas).filter((x) => !usadas.has(x.id));
    for (const i of ordem) {
      if (trocadas >= pedidas || !resto.length) break;
      if (usadas.has(saida[i].id) && saida[i] !== reais[i]) continue;
      const q = resto.shift()!;
      saida[i] = q; usadas.add(q.id); trocadas++;
    }
  }
  return { questoes: saida, trocadas, pedidas };
}
