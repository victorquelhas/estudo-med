import type { Db } from "../db/tipos";

/** Figura de uma questão (ECG, foto clínica, gráfico), pronta para um <img>. */
export interface ImagemQuestao { id: number; local: string; mime: string; bytes: Uint8Array }

const colunasCache = new WeakMap<Db, Promise<Set<string>>>();
function colunas(banco: Db): Promise<Set<string>> {
  let c = colunasCache.get(banco);
  if (!c) {
    c = banco.select<{ name: string }>("PRAGMA table_info(imagens)").then((l) => new Set(l.map((x) => x.name))).catch(() => new Set<string>());
    colunasCache.set(banco, c);
  }
  return c;
}

export function hexParaBytes(hex: string): Uint8Array {
  const b = new Uint8Array(hex.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(hex.substr(i * 2, 2), 16);
  return b;
}

/** Tipo da imagem pelos primeiros bytes (PNG ou JPEG); se não reconhecer, usa o informado. */
export function mimeDosBytes(b: Uint8Array, padrao = "image/png"): string {
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  return padrao;
}

/**
 * Figuras de uma questão, na ordem. Lê os bytes da coluna dados; sem ela, o arquivo de caminho_png
 * (pasta imagens/ ao lado do banco). Bancos antigos, sem a tabela ou as colunas, devolvem lista vazia.
 */
export async function imagensDaQuestao(banco: Db, questaoId: number, lerArquivo: (caminho: string) => Promise<Uint8Array>): Promise<ImagemQuestao[]> {
  const cols = await colunas(banco);
  if (!cols.has("questao_id")) return [];
  const temDados = cols.has("dados");
  const linhas = await banco.select<{ id: number; local: string | null; mime: string | null; caminho_png: string | null; hex: string | null }>(
    `SELECT id, ${cols.has("local") ? "local" : "NULL"} AS local, ${cols.has("mime") ? "mime" : "NULL"} AS mime,
            ${cols.has("caminho_png") ? "caminho_png" : "NULL"} AS caminho_png, ${temDados ? "hex(dados)" : "NULL"} AS hex
       FROM imagens WHERE questao_id = ? ORDER BY ${cols.has("ordem") ? "ordem," : ""} id`,
    [questaoId],
  );
  const saida: ImagemQuestao[] = [];
  for (const l of linhas) {
    let bytes: Uint8Array | null = l.hex ? hexParaBytes(l.hex) : null;
    if (!bytes && l.caminho_png) bytes = await lerArquivo(l.caminho_png.replace(/^banco-questoes\//, "")).catch(() => null);
    if (bytes?.length) saida.push({ id: l.id, local: (l.local ?? "enunciado").trim() || "enunciado", mime: mimeDosBytes(bytes, l.mime ?? "image/png"), bytes });
  }
  return saida;
}
