import type { Db } from "./tipos";
import type { Catalogo } from "../videoaulas/catalogo";
import { dataDoBanco, type Tentativa } from "./desempenho";
import { normalizar } from "./repo";

/**
 * Dados do usuário sobre as videoaulas: quanto viu, o que achou e o que escondeu.
 * As opiniões não trocam a aula na hora: viram um arquivo que a curadoria mensal lê
 * para decidir se há aula melhor para pôr no lugar.
 */

export type Nota = -1 | 0 | 1;
export const NOTAS: { nota: Nota; rotulo: string }[] = [
  { nota: 1, rotulo: "Ajudou" },
  { nota: 0, rotulo: "Mais ou menos" },
  { nota: -1, rotulo: "Não ajudou" },
];
export const MOTIVOS_RUIM = ["Desatualizada", "Não é do tema", "Áudio ou imagem ruim", "Longa demais", "Superficial", "Outro"] as const;

export interface Vista { video_id: string; posicao: number; duracao: number | null; fracao: number; aberta_em: string; atualizada_em: string }
export interface Opiniao { id: number; video_id: string; caminho: string | null; nota: Nota; motivo: string | null; fracao: number; criada_em: string }
export interface Oculta { video_id: string; motivo: string | null; ocultada_em: string }

// ---------- Quanto foi visto ----------

/** Marca que a aula foi aberta (cria a linha se for a primeira vez). */
export async function registrarAbertura(db: Db, videoId: string) {
  await db.execute("INSERT INTO videoaulas_vistas (video_id) VALUES (?) ON CONFLICT(video_id) DO UPDATE SET atualizada_em = CURRENT_TIMESTAMP", [videoId]);
}

/** Guarda onde parou. A fração guardada é a maior já alcançada (voltar o vídeo não apaga o que foi visto). */
export async function registrarProgresso(db: Db, videoId: string, posicao: number, duracao: number) {
  if (!(duracao > 0) || !(posicao >= 0)) return;
  const fracao = Math.min(1, posicao / duracao);
  await db.execute(
    `INSERT INTO videoaulas_vistas (video_id, posicao, duracao, fracao) VALUES (?, ?, ?, ?)
     ON CONFLICT(video_id) DO UPDATE SET posicao = excluded.posicao, duracao = excluded.duracao,
       fracao = MAX(fracao, excluded.fracao), atualizada_em = CURRENT_TIMESTAMP`,
    [videoId, posicao, duracao, fracao],
  );
}

export async function vistas(db: Db): Promise<Map<string, Vista>> {
  const r = await db.select<Vista>("SELECT * FROM videoaulas_vistas");
  return new Map(r.map((v) => [v.video_id, v]));
}

// ---------- Opiniões ----------

export async function opinar(db: Db, videoId: string, nota: Nota, { caminho = null, motivo = null, fracao = 0 }: { caminho?: string | null; motivo?: string | null; fracao?: number } = {}) {
  await db.execute("INSERT INTO videoaulas_opinioes (video_id, caminho, nota, motivo, fracao) VALUES (?, ?, ?, ?, ?)", [videoId, caminho, nota, motivo, fracao]);
}

export async function opinioes(db: Db): Promise<Opiniao[]> {
  return db.select<Opiniao>("SELECT * FROM videoaulas_opinioes ORDER BY criada_em, id");
}

/**
 * Peso de uma opinião pelo quanto da aula tinha sido visto: quem viu quase tudo sabe mais
 * do que quem passou os olhos. Viu 80% ou mais: 1; de 30% a 80%: 0,5; menos que isso: 0,2.
 */
export const pesoDaOpiniao = (fracao: number) => (fracao >= 0.8 ? 1 : fracao >= 0.3 ? 0.5 : 0.2);

/** Nota ponderada de cada aula (soma de nota × peso). Positiva: ajudou; negativa: candidata a troca. */
export function notasPonderadas(ops: Pick<Opiniao, "video_id" | "nota" | "fracao">[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of ops) m.set(o.video_id, (m.get(o.video_id) ?? 0) + o.nota * pesoDaOpiniao(o.fracao));
  return m;
}

/** Última opinião dada a cada aula. */
export function ultimaOpiniao(ops: Opiniao[]): Map<string, Opiniao> {
  const m = new Map<string, Opiniao>();
  for (const o of ops) m.set(o.video_id, o);
  return m;
}

// ---------- Aulas escondidas ("Aula ruim") ----------

/** Esconde a aula e registra a opinião negativa com o motivo. */
export async function marcarRuim(db: Db, videoId: string, motivo: string, { caminho = null, fracao = 0 }: { caminho?: string | null; fracao?: number } = {}) {
  await db.execute("INSERT INTO videoaulas_ocultas (video_id, motivo) VALUES (?, ?) ON CONFLICT(video_id) DO UPDATE SET motivo = excluded.motivo, ocultada_em = CURRENT_TIMESTAMP", [videoId, motivo]);
  await opinar(db, videoId, -1, { caminho, motivo, fracao });
}

export async function ocultas(db: Db): Promise<Oculta[]> {
  return db.select<Oculta>("SELECT * FROM videoaulas_ocultas ORDER BY ocultada_em DESC");
}

export async function restaurar(db: Db, videoId: string) {
  await db.execute("DELETE FROM videoaulas_ocultas WHERE video_id = ?", [videoId]);
}

// ---------- Exportação para a curadoria mensal ----------

export interface TemaExportado { caminho: string; primeiraAulaEm: string; antes: { feitas: number; acertos: number }; depois: { feitas: number; acertos: number } }

/**
 * Arquivo que a curadoria mensal lê: cada aula com quanto foi vista, as opiniões e se foi escondida,
 * e, por tema, o acerto nas questões antes e depois da primeira aula vista.
 */
export async function exportarOpinioes(db: Db, catalogo: Catalogo, tentativas: Tentativa[] = [], agora = new Date()) {
  const [vs, ops, ocs] = await Promise.all([vistas(db), opinioes(db), ocultas(db)]);
  const oc = new Map(ocs.map((o) => [o.video_id, o]));
  const notas = notasPonderadas(ops);
  const porAula = new Map<string, Opiniao[]>();
  for (const o of ops) { const l = porAula.get(o.video_id) ?? []; l.push(o); porAula.set(o.video_id, l); }
  const ids = new Set([...vs.keys(), ...porAula.keys(), ...oc.keys()]);
  const daAula = new Map(catalogo.aulas.map((a) => [a.id, a]));

  const aulas = [...ids].map((id) => {
    const a = daAula.get(id);
    const v = vs.get(id);
    return {
      id,
      titulo: a?.titulo ?? null,
      canal: a?.canal ?? null,
      temas: a?.temas ?? [],
      noCatalogo: !!a,
      fracaoVista: v ? Math.round(v.fracao * 100) / 100 : 0,
      abertaEm: v?.aberta_em ?? null,
      notaPonderada: Math.round((notas.get(id) ?? 0) * 100) / 100,
      opinioes: (porAula.get(id) ?? []).map((o) => ({ nota: o.nota, motivo: o.motivo, fracaoVista: o.fracao, caminho: o.caminho, quando: o.criada_em })),
      escondida: oc.has(id) ? { motivo: oc.get(id)!.motivo, quando: oc.get(id)!.ocultada_em } : null,
    };
  });

  // Acerto antes e depois da primeira aula vista de cada tema.
  const primeira = new Map<string, Date>();
  for (const a of catalogo.aulas) {
    const v = vs.get(a.id);
    if (!v || v.fracao < 0.3) continue;
    const quando = dataDoBanco(v.aberta_em);
    for (const t of a.temas) { const k = normalizar(t); const p = primeira.get(k); if (!p || quando < p) primeira.set(k, quando); }
  }
  const nomes = new Map(catalogo.aulas.flatMap((a) => a.temas).map((t) => [normalizar(t), t]));
  const temas: TemaExportado[] = [...primeira].map(([k, quando]) => {
    const antes = { feitas: 0, acertos: 0 }, depois = { feitas: 0, acertos: 0 };
    for (const t of tentativas) {
      if (!t.caminhos.some((c) => normalizar(c) === k)) continue;
      const alvo = t.quando < quando ? antes : depois;
      alvo.feitas++; if (t.acertou) alvo.acertos++;
    }
    return { caminho: nomes.get(k) ?? k, primeiraAulaEm: quando.toISOString(), antes, depois };
  });

  return { formato: "estudo-med/opinioes-videoaulas" as const, geradoEm: agora.toISOString(), catalogoVersao: catalogo.versao, aulas, temas };
}

export const NOME_ARQUIVO_OPINIOES = "estudo-med-opinioes-videoaulas.json";
