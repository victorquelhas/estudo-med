/** Lacunas no formato do Anki: {{c1::resposta}} ou {{c1::resposta::dica}}. */
const LACUNA = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;

/** Números das lacunas presentes no texto (c1, c2…), em ordem. */
export function numerosDasLacunas(texto: string): number[] {
  return [...new Set([...texto.matchAll(LACUNA)].map((m) => Number(m[1])))].sort((a, b) => a - b);
}

export const temLacuna = (texto: string) => numerosDasLacunas(texto).length > 0;

/** Frente: a lacuna n vira [...] (ou [dica]); as outras aparecem preenchidas. */
export function frenteDaLacuna(texto: string, n: number): string {
  return texto.replace(LACUNA, (_, num: string, resp: string, dica?: string) => (Number(num) === n ? `<b class="lacuna">[${dica ?? "..."}]</b>` : resp));
}

/** Verso: a lacuna n em destaque; as outras preenchidas. */
export function versoDaLacuna(texto: string, n: number): string {
  return texto.replace(LACUNA, (_, num: string, resp: string) => (Number(num) === n ? `<b class="lacuna">${resp}</b>` : resp));
}
