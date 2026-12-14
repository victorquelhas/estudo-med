import type { Db } from "../db/tipos";
import * as repo from "../db/repo";
import { lerHistorico } from "../db/desempenho";
import { exportarOpinioes, NOME_ARQUIVO_OPINIOES } from "../db/videoaulas";
import { salvarArquivo } from "../db/tauri";
import { catalogoAtual } from "./catalogo";

/** Monta o arquivo de opiniões (com o acerto antes e depois das aulas, se o banco de questões estiver instalado). */
export async function arquivoDeOpinioes(db: Db, banco: Db | null): Promise<Uint8Array> {
  const { tentativas } = await lerHistorico(db, banco).catch(() => ({ tentativas: [] }));
  const dados = await exportarOpinioes(db, catalogoAtual(), tentativas);
  return new TextEncoder().encode(JSON.stringify(dados, null, 1));
}

/** Junta pasta e nome do arquivo com a barra do sistema. */
export const naPasta = (pasta: string) => `${pasta.replace(/[\\/]+$/, "")}${pasta.includes("\\") && !pasta.includes("/") ? "\\" : "/"}${NOME_ARQUIVO_OPINIOES}`;

/** Grava o arquivo na pasta escolhida em Ajustes, se houver. Falha calada: opinar nunca pode travar. */
export async function exportarSozinho(db: Db, banco: Db | null) {
  try {
    const { videoaulasPasta } = await repo.obterAjustes(db);
    if (!videoaulasPasta) return;
    await salvarArquivo(naPasta(videoaulasPasta), await arquivoDeOpinioes(db, banco));
  } catch { /* pasta sumiu ou sem permissão: fica para o botão em Ajustes */ }
}
