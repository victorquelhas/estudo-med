import type { PerfilProva } from "./perfil";

/** Questão candidata a entrar no simulado (vem do banco de questões, etapa 2). */
export interface Candidata {
  id: number;
  banca: string;          // sigla como está no banco, ex. "USP RP"
  especialidade: string;  // especialidade-raiz
  caminho: string;        // "Pediatria › Imunizações"
  ano?: number | null;
  jaFeita?: boolean;
}

export interface OpcoesSimulado {
  total: number;
  /** Incluir bancas sem relação com a prova quando faltar questão. Padrão: sim. */
  completarComOutras?: boolean;
  /** Gerador aleatório (0..1); permite testes determinísticos. */
  aleatorio?: () => number;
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

/** Quanto o tema da questão pesa dentro da especialidade, segundo o perfil. */
export function pesoDoTema(perfil: PerfilProva, q: Candidata): number {
  const c = norm(q.caminho);
  const bate = (nome: string) => {
    const n = norm(nome);
    return n.length > 2 && (c.includes(n) || c.split(" › ").some((p) => p.length > 3 && n.includes(p)));
  };
  let peso = 1;
  for (const a of perfil.areas) {
    if (!a.especialidades.includes(q.especialidade)) continue;
    for (const t of a.temas) if (bate(t.nome)) peso = Math.max(peso, 1 + t.percentual / 10);
    if (a.assuntosTop.some(bate)) peso *= 2;
  }
  for (const d of perfil.destaques) {
    if (d.especialidade !== q.especialidade) continue;
    const todos = d.palavras.length === 1 && d.palavras[0] === "";
    if (todos || !d.palavras.some((p) => p && c.includes(norm(p)))) continue;
    if (d.tipo === "incidencia") peso *= 1 + d.valor / 2;
    else if (d.tipo === "acimaMedia") peso *= 1 + d.valor / 100;
    else peso *= 0.3;
  }
  return peso;
}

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

/** Monta um simulado: cotas por especialidade, sorteio com peso por tema, banca e ineditismo. */
export function montarSimulado(perfil: PerfilProva, banco: Candidata[], op: OpcoesSimulado): ResultadoSimulado {
  const rnd = op.aleatorio ?? Math.random;
  const completar = op.completarComOutras ?? true;
  const planejadas = cotas(pesosPorEspecialidade(perfil), op.total);
  const disponiveis = banco
    .map((q) => {
      const b = pesoDaBanca(perfil, q.banca);
      return { q, origem: b.origem, peso: b.peso * pesoDoTema(perfil, q) * (q.jaFeita ? 0.25 : 1) };
    })
    .filter((x) => completar || x.origem !== "outras");

  const escolhidas: typeof disponiveis = [];
  const usadas = new Set<number>();
  const sortear = (pool: typeof disponiveis, n: number) => {
    const escolha = sortearPorOrigem(pool.filter((x) => !usadas.has(x.q.id)), n, rnd);
    for (const x of escolha) { usadas.add(x.q.id); escolhidas.push(x); }
  };

  // 1) Cada especialidade com a sua cota.
  for (const [esp, n] of Object.entries(planejadas)) sortear(disponiveis.filter((x) => x.q.especialidade === esp), n);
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
    destaques: perfis.flatMap((p) => p.destaques.filter((d) => d.palavras.some((x) => x !== ""))),
    bancasIrmas: [...irmas.values()].filter((b) => !perfis.some((p) => p.siglasNoBanco.includes(b.sigla))),
    notas: [],
  };
}
