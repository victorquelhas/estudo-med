import type { Db } from "./tipos";
import { especialidadeNoApp } from "./questoes";
import { normalizar } from "./repo";

/** Início do dia local, nos dois formatos de data guardados no banco. */
function inicioDoDia(agora: Date) {
  const d = new Date(agora); d.setHours(0, 0, 0, 0);
  const iso = d.toISOString();
  return { iso, sqlite: iso.replace("T", " ").slice(0, 19) };
}

/** O que já foi feito hoje: questões respondidas (e acertos) e cards revisados. */
export async function feitoHoje(db: Db, agora = new Date()): Promise<{ questoes: number; acertos: number; cards: number }> {
  const { iso, sqlite } = inicioDoDia(agora);
  const [q] = await db.select<{ n: number; a: number | null }>("SELECT COUNT(*) AS n, SUM(acertou) AS a FROM tentativas WHERE respondida_em >= ?", [sqlite]);
  const [c] = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM revisoes WHERE revisado_em >= ?", [iso]);
  return { questoes: q.n, acertos: q.a ?? 0, cards: c.n };
}

export interface DesempenhoTema { caminho: string; feitas: number; acertos: number }

/**
 * Acertos por tema ("Especialidade › Tópico"), juntando as tentativas (estudo.db)
 * com os temas das questões no banco. Uma questão com dois temas conta nos dois.
 */
export async function desempenhoPorTema(db: Db, banco: Db): Promise<DesempenhoTema[]> {
  const porRef = await db.select<{ ref: string; feitas: number; acertos: number }>(
    "SELECT questao_ref AS ref, COUNT(*) AS feitas, SUM(acertou) AS acertos FROM tentativas GROUP BY questao_ref",
  );
  const temas = new Map<string, DesempenhoTema>();
  for (let i = 0; i < porRef.length; i += 400) {
    const lote = porRef.slice(i, i + 400);
    const ids = lote.filter((r) => r.ref.startsWith("id:")).map((r) => Number(r.ref.slice(3)));
    const codigos = lote.filter((r) => !r.ref.startsWith("id:")).map((r) => r.ref);
    const linhas = await banco.select<{ id: number; codigo_ext: string | null; materia: string; topico: string }>(
      `SELECT q.id, q.codigo_ext, m.nome AS materia, t.nome AS topico
         FROM questoes q JOIN questao_topicos qt ON qt.questao_id = q.id JOIN topicos t ON t.id = qt.topico_id JOIN materias m ON m.id = t.materia_id
        WHERE q.id IN (${ids.map(() => "?").join(",") || "NULL"}) OR q.codigo_ext IN (${codigos.map(() => "?").join(",") || "NULL"})`,
      [...ids, ...codigos],
    );
    const dados = new Map(lote.map((r) => [r.ref, r]));
    for (const l of linhas) {
      const r = dados.get(l.codigo_ext ?? `id:${l.id}`) ?? dados.get(`id:${l.id}`);
      if (!r) continue;
      const caminho = `${especialidadeNoApp(l.materia)} › ${l.topico}`.normalize("NFC");
      const t = temas.get(caminho) ?? { caminho, feitas: 0, acertos: 0 };
      t.feitas += r.feitas; t.acertos += r.acertos;
      temas.set(caminho, t);
    }
  }
  return [...temas.values()];
}

/** Os temas com menor taxa de acerto (com um mínimo de questões feitas), opcionalmente só entre alguns caminhos. */
export function pontosFracos(temas: DesempenhoTema[], { caminhos, minimo = 3, limite = 5 }: { caminhos?: string[]; minimo?: number; limite?: number } = {}): DesempenhoTema[] {
  const filtro = caminhos ? new Set(caminhos.map(normalizar)) : null;
  return temas
    .filter((t) => t.feitas >= minimo && t.acertos < t.feitas && (!filtro || filtro.has(normalizar(t.caminho))))
    .sort((a, b) => a.acertos / a.feitas - b.acertos / b.feitas || b.feitas - a.feitas)
    .slice(0, limite);
}

/** Soma o desempenho de um conjunto de temas (para a taxa de acerto de uma matéria). */
export function somarTemas(temas: DesempenhoTema[], caminhos: string[]): { feitas: number; acertos: number } {
  const alvo = new Set(caminhos.map(normalizar));
  return temas.filter((t) => alvo.has(normalizar(t.caminho))).reduce((s, t) => ({ feitas: s.feitas + t.feitas, acertos: s.acertos + t.acertos }), { feitas: 0, acertos: 0 });
}
