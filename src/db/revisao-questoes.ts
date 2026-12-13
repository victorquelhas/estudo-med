import type { Db } from "./tipos";

/** Dias até rever uma questão errada: 1 dia, depois 7, depois 30. Acertar o último passo encerra. */
export const INTERVALOS_REVISAO_DIAS = [1, 7, 30] as const;

const somarDias = (d: Date, dias: number) => new Date(d.getTime() + dias * 86400000);

/**
 * Registra uma resposta numa questão com gabarito.
 * Erro: entra na fila (ou volta ao começo dela) para rever em 1 dia.
 * Acerto de uma questão que está na fila e já venceu: avança um passo (7 dias, 30 dias, e sai da fila).
 * Acerto antes de vencer não muda nada, para o espaçamento não encurtar.
 */
export async function registrarResultadoNaRevisao(db: Db, ref: string, acertou: boolean, agora = new Date()): Promise<void> {
  const [linha] = await db.select<{ estagio: number; proxima_em: string }>("SELECT estagio, proxima_em FROM questoes_revisao WHERE questao_ref = ?", [ref]);
  if (!acertou) {
    await db.execute(
      `INSERT INTO questoes_revisao (questao_ref, estagio, proxima_em) VALUES (?, 0, ?)
       ON CONFLICT (questao_ref) DO UPDATE SET estagio = 0, proxima_em = excluded.proxima_em, atualizada_em = datetime('now')`,
      [ref, somarDias(agora, INTERVALOS_REVISAO_DIAS[0]).toISOString()],
    );
    return;
  }
  if (!linha || linha.proxima_em > agora.toISOString()) return;
  const proximo = linha.estagio + 1;
  if (proximo >= INTERVALOS_REVISAO_DIAS.length) {
    await db.execute("DELETE FROM questoes_revisao WHERE questao_ref = ?", [ref]);
    return;
  }
  await db.execute("UPDATE questoes_revisao SET estagio = ?, proxima_em = ?, atualizada_em = datetime('now') WHERE questao_ref = ?",
    [proximo, somarDias(agora, INTERVALOS_REVISAO_DIAS[proximo]).toISOString(), ref]);
}

export interface QuestaoParaRever { ref: string; estagio: number; proxima_em: string }

/** Questões da fila que já venceram, as mais atrasadas primeiro. */
export async function questoesParaRever(db: Db, agora = new Date(), limite = 50): Promise<QuestaoParaRever[]> {
  return db.select<QuestaoParaRever>("SELECT questao_ref AS ref, estagio, proxima_em FROM questoes_revisao WHERE proxima_em <= ? ORDER BY proxima_em LIMIT ?", [agora.toISOString(), limite]);
}

/** Quantas questões estão na fila (vencidas ou não). */
export async function questoesNaFila(db: Db): Promise<number> {
  const [r] = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM questoes_revisao");
  return r?.n ?? 0;
}
