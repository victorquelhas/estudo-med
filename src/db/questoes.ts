import type { Db } from "./tipos";
import type { Candidata } from "../simulado/planejar";
import { normalizar } from "./repo";

/** Nomes do banco que mudaram na árvore do app. */
const NOME_NO_APP: Record<string, string> = { Obstetricia: "Obstetrícia", Otorrinologia: "Otorrinolaringologia" };
export const especialidadeNoApp = (nome: string) => NOME_NO_APP[nome] ?? nome;

/** Grandes áreas do banco que correspondem a uma só especialidade (para questões sem tópico). */
const AREA_PARA_ESPECIALIDADE: Record<string, string> = {
  Cirurgia: "Cirurgia", Ginecologia: "Ginecologia", Obstetrícia: "Obstetrícia", Pediatria: "Pediatria", "Medicina Preventiva": "Medicina Preventiva",
};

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
}

export interface Filtro {
  /** Especialidades (nome no app). Vazio = todas. */
  especialidades?: string[];
  /** Tópicos: pares especialidade/tópico (nomes do app). Vazio = sem filtro de tópico. */
  topicos?: { especialidade: string; topico: string }[];
  /** Incluir discursivas. Padrão: não. */
  discursivas?: boolean;
}

export const refDaQuestao = (q: { id: number; codigo_ext: string | null }) => q.codigo_ext ?? `id:${q.id}`;

/**
 * Lista as questões candidatas (só metadados) que passam no filtro.
 * Cada questão aparece uma vez; a especialidade é a do primeiro tópico (ou da grande área).
 */
export async function listarCandidatas(banco: Db, filtro: Filtro = {}): Promise<(Candidata & { ref: string })[]> {
  const linhas = await banco.select<{ id: number; codigo_ext: string | null; banca: string | null; ano: number | null; area: string | null; materia: string | null; topico: string | null; tipo: string }>(
    `SELECT q.id, q.codigo_ext, q.banca, q.ano, q.area, q.tipo, m.nome AS materia, t.nome AS topico
       FROM questoes q
       LEFT JOIN questao_topicos qt ON qt.questao_id = q.id
       LEFT JOIN topicos t ON t.id = qt.topico_id
       LEFT JOIN materias m ON m.id = t.materia_id
      ORDER BY q.id`,
  );
  const esp = filtro.especialidades?.length ? new Set(filtro.especialidades) : null;
  const tops = filtro.topicos?.length ? new Set(filtro.topicos.map((t) => `${t.especialidade}|${normalizar(t.topico)}`)) : null;
  const porId = new Map<number, Candidata & { ref: string; passa: boolean }>();
  for (const l of linhas) {
    if (!filtro.discursivas && l.tipo === "discursiva") continue;
    const e = l.materia ? especialidadeNoApp(l.materia) : (l.area && AREA_PARA_ESPECIALIDADE[l.area]) || "";
    const passa = (!esp || esp.has(e)) && (!tops || (!!l.topico && tops.has(`${e}|${normalizar(l.topico)}`)));
    const atual = porId.get(l.id);
    if (atual) { if (passa && !atual.passa) Object.assign(atual, { especialidade: e, caminho: `${e} › ${l.topico}`, passa }); continue; }
    porId.set(l.id, {
      id: l.id, ref: refDaQuestao(l), banca: l.banca ?? "", ano: l.ano, especialidade: e,
      caminho: l.topico ? `${e} › ${l.topico}` : e, passa,
    });
  }
  return [...porId.values()].filter((c) => c.passa).map(({ passa: _, ...c }) => c);
}

export async function obterQuestao(banco: Db, id: number): Promise<Questao | null> {
  const [q] = await banco.select<Omit<Questao, "ref" | "alternativas" | "topicos"> & { codigo_ext: string | null }>(
    "SELECT id, codigo_ext, enunciado, tipo, gabarito, banca, ano, area, tem_imagem FROM questoes WHERE id = ?", [id],
  );
  if (!q) return null;
  const alternativas = await banco.select<{ letra: string; texto: string }>("SELECT letra, texto FROM alternativas WHERE questao_id = ? ORDER BY letra", [id]);
  const tops = await banco.select<{ materia: string; topico: string }>(
    "SELECT m.nome AS materia, t.nome AS topico FROM questao_topicos qt JOIN topicos t ON t.id = qt.topico_id JOIN materias m ON m.id = t.materia_id WHERE qt.questao_id = ?", [id],
  );
  const { codigo_ext, ...resto } = q;
  return { ...resto, ref: refDaQuestao({ id, codigo_ext }), alternativas, topicos: tops.map((t) => `${especialidadeNoApp(t.materia)} › ${t.topico}`) };
}

/** Quantas questões o banco tem por especialidade (para os filtros). */
export async function contarPorEspecialidade(banco: Db): Promise<Record<string, number>> {
  const cs = await listarCandidatas(banco);
  const r: Record<string, number> = {};
  for (const c of cs) if (c.especialidade) r[c.especialidade] = (r[c.especialidade] ?? 0) + 1;
  return r;
}

// ---------- Tentativas (no estudo.db) ----------

export async function registrarTentativa(db: Db, t: { ref: string; banca: string | null; especialidade: string; resposta: string | null; acertou: boolean; modo: string }): Promise<void> {
  await db.execute(
    "INSERT INTO tentativas (questao_ref, banca, especialidade, resposta, acertou, modo) VALUES (?, ?, ?, ?, ?, ?)",
    [t.ref, t.banca, t.especialidade, t.resposta, t.acertou ? 1 : 0, t.modo],
  );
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
