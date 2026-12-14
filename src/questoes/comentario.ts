/**
 * Prepara o texto de um comentário de questão para leitura.
 * Os comentários escritos por IA terminam com "Explicação escrita por Claude (IA), com base em: …";
 * essa assinatura sai do corpo e vira o rodapé (a fonte já aparece à parte).
 */
export interface ComentarioLegivel {
  paragrafos: string[];
  /** "Explicação escrita por Claude (IA)" etc., sem a lista de fontes. */
  autoria: string | null;
  /** O que vem depois de "com base em:", quando o comentário não tem fonte estruturada. */
  baseadoEm: string | null;
}

const ASSINATURA = /\n*\s*(Explica[çc][ãa]o escrita por [^\n,]*?(?:\([^)]*\))?)(?:\s*,\s*com base em:\s*([\s\S]*?))?\s*\.?\s*$/i;

export function lerComentario(texto: string): ComentarioLegivel {
  let corpo = texto.replace(/\r\n?/g, "\n").trim();
  let autoria: string | null = null;
  let baseadoEm: string | null = null;
  const m = ASSINATURA.exec(corpo);
  if (m) {
    autoria = m[1].trim();
    baseadoEm = m[2]?.trim().replace(/\.$/, "") || null;
    corpo = corpo.slice(0, m.index).trim();
  }
  // Parágrafos: linhas em branco separam; quebras simples ficam dentro do parágrafo.
  const paragrafos = corpo.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return { paragrafos, autoria, baseadoEm };
}

/** Pedaços de um parágrafo, com as menções a alternativas ("alternativa D", "as alternativas B e C") marcadas para destaque. */
export function trechosComAlternativas(paragrafo: string): { texto: string; destaque: boolean }[] {
  const re = /\b(?:alternativas?|letras?|op[çc][õo]es|op[çc][ãa]o)\s+[A-E](?:\s*(?:,|e|ou)\s*[A-E])*\b/gi;
  const out: { texto: string; destaque: boolean }[] = [];
  let ultimo = 0;
  for (const m of paragrafo.matchAll(re)) {
    if (m.index! > ultimo) out.push({ texto: paragrafo.slice(ultimo, m.index), destaque: false });
    out.push({ texto: m[0], destaque: true });
    ultimo = m.index! + m[0].length;
  }
  if (ultimo < paragrafo.length) out.push({ texto: paragrafo.slice(ultimo), destaque: false });
  return out;
}

/** Busca na web pela questão (para quando o banco não tem comentário). */
export function linkDeBusca(q: { banca: string | null; ano: number | null; enunciado: string }): string {
  const inicio = q.enunciado.replace(/\s+/g, " ").trim().split(" ").slice(0, 18).join(" ");
  const termos = [q.banca, q.ano ? String(q.ano) : null, `"${inicio}"`, "comentário"].filter(Boolean).join(" ");
  return `https://www.google.com/search?q=${encodeURIComponent(termos)}`;
}
