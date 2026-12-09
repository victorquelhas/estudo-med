/** Questão lida de um texto colado, de um PDF ou do formulário, antes de entrar no banco. */
export interface QuestaoNova {
  enunciado: string;
  alternativas: { letra: string; texto: string }[];
  gabarito: string | null;
  banca: string | null;
  ano: number | null;
  codigoExt?: string | null;
  tags?: string[];
  temImagem?: boolean;
}

const ALT = /^\s*\(?([A-Ea-e])\s*[\)\.\-:–]\s*(.+)$/;
const GAB = /^\s*(?:gabarito|resposta(?: correta)?|alternativa correta)\s*[:\-–]?\s*(?:letra\s*)?\(?([A-Ea-e])\)?\b/i;
const BANCA_ANO = /\(?\s*([A-ZÀ-Ú][A-ZÀ-Ú0-9\- ]{1,30}?)\s*[-–\/,]?\s*((?:19|20)\d\d)\s*\)?/;

/** Siglas como estão no banco: hífen vira espaço ("USP-RP" → "USP RP"). */
export const normalizarBanca = (b: string) => b.toUpperCase().replace(/[-–_]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * Lê uma ou mais questões coladas. Aceita alternativas "A)", "a.", "(A)", "A -";
 * gabarito em linha "Gabarito: C" ou "Resposta: letra C"; banca e ano na primeira linha, ex. "(USP-RP 2022)".
 * Questões são separadas por linha em branco dupla ou por "Questão N".
 */
export function lerTextoColado(texto: string): QuestaoNova[] {
  const blocos = texto.replace(/\r/g, "").split(/\n\s*\n\s*\n+|\n(?=\s*Quest[aã]o\s+\d+)/i).map((b) => b.trim()).filter(Boolean);
  return blocos.map(lerBloco).filter((q): q is QuestaoNova => !!q);
}

function lerBloco(bloco: string): QuestaoNova | null {
  const linhas = bloco.split("\n").map((l) => l.trim()).filter(Boolean);
  let banca: string | null = null, ano: number | null = null, gabarito: string | null = null;
  const enunciado: string[] = [];
  const alternativas: { letra: string; texto: string }[] = [];

  linhas.forEach((l, i) => {
    if (/^quest[aã]o\s+\d+\s*$/i.test(l)) return;
    const g = l.match(GAB);
    if (g) { gabarito = g[1].toUpperCase(); return; }
    if (i === 0 || (i === 1 && /^quest[aã]o/i.test(linhas[0]))) {
      const m = l.match(BANCA_ANO);
      // Só considera banca/ano se a linha for curta (um cabeçalho, não o começo do enunciado).
      if (m && l.length <= 45) { banca = normalizarBanca(m[1]); ano = Number(m[2]); return; }
    }
    const a = l.match(ALT);
    const esperada = String.fromCharCode(65 + alternativas.length);
    if (a && a[1].toUpperCase() === esperada) { alternativas.push({ letra: esperada, texto: a[2].trim() }); return; }
    if (alternativas.length) alternativas[alternativas.length - 1].texto += " " + l;
    else enunciado.push(l);
  });
  const e = enunciado.join("\n").trim();
  if (!e) return null;
  return { enunciado: e, alternativas, gabarito, banca, ano };
}
