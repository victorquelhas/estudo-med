import type { QuestaoNova } from "./colar";
import { lerTextoColado } from "./colar";

/** Uma palavra de uma linha do PDF, já sem a marca d'água girada. */
export interface Palavra { texto: string; x: number; negrito: boolean; tamanho: number; colada?: boolean }

/** Junta as palavras de uma linha; "colada" = sem espaço antes (pedaços de uma palavra só no PDF). */
export const textoDaLinha = (ws: Palavra[]) => ws.map((w, i) => (i && !w.colada ? " " : "") + w.texto).join("");
export type Linha = Palavra[];

const LIGADURAS: Record<string, string> = { "(cid:72)": "fi", "(cid:73)": "fl" };
// Nas fontes desses PDFs a ligadura "fi" sai como "$" no meio da palavra ("de$nir", "$lhos").
const limpar = (s: string) => Object.entries(LIGADURAS).reduce((t, [k, v]) => t.split(k).join(v), s).replace(/(?<![R\d])\$(?=\p{L})/gu, "fi");

/**
 * Texto justificado sai do PDF com espaços no meio das palavras ("d i a s", "filho s", "e m").
 * Letra solta que não é palavra em português (a, e, o, é, à, ó) é colada à vizinha.
 */
export function juntarFragmentos(s: string): string {
  return s
    .replace(/(?<!\p{L})(?:\p{Ll} ){2,}\p{Ll}(?!\p{L})/gu, (m) => m.replace(/ /g, ""))
    .replace(/(\p{L}) ([b-df-hj-np-zç])(?=[\s.,;:!?)]|$)/gu, "$1$2");
}

/** O PDF segue o formato dos cadernos da Estratégia MED ("Questão N" em negrito)? */
export const ehFormatoEstrategia = (paginas: Linha[][]) =>
  paginas.some((p) => p.some((l) => l[0]?.texto === "Questão" && l[0].negrito && /^\d+$/.test(l[1]?.texto ?? "")));

/**
 * Lê as questões de um caderno da Estratégia (mesma lógica do parse.py do banco):
 * cabeçalho "Questão N" em negrito, etiquetas em negrito pequeno, alternativas "A ..." na margem,
 * código de 9 a 14 dígitos, e a chave "Respostas:" no fim.
 */
export function lerCadernoEstrategia(paginas: Linha[][], banca: string | null, ano: number | null): QuestaoNova[] {
  type Q = { n: number; tags: string[]; enunciado: string[]; alts: [string, string][]; codigo: string | null };
  const qs: Q[] = [];
  const respostas = new Map<number, string | null>();
  let atual: Q | null = null, naChave = false;

  for (const pagina of paginas) for (const ws of pagina) {
    if (!ws.length) continue;
    const texto = juntarFragmentos(limpar(textoDaLinha(ws)));
    if (texto.startsWith("Respostas:")) { naChave = true; continue; }
    if (naChave) {
      const toks = texto.split(/\s+/);
      toks.forEach((t, i) => { if (/^\d+$/.test(t)) respostas.set(Number(t), /^[A-G]$/.test(toks[i + 1] ?? "") ? toks[i + 1] : null); });
      continue;
    }
    const m = texto.match(/^Questão (\d+)/);
    if (m && ws[0].texto === "Questão" && ws[0].negrito) {
      atual = { n: Number(m[1]), tags: [textoDaLinha(ws.slice(2).filter((w) => w.negrito && w.tamanho < 9))].filter(Boolean), enunciado: [], alts: [], codigo: null };
      qs.push(atual);
      continue;
    }
    if (!atual) continue;
    if (!atual.enunciado.length && ws.every((w) => w.negrito && w.tamanho < 9)) { atual.tags.push(textoDaLinha(ws)); continue; }
    const semEspaco = texto.replace(/\s/g, "");
    if (semEspaco.includes("comentáriodoprofessor") || /^[\d ]{9,14}$/.test(texto)) {
      const id = texto.match(/([\d ]{9,14})$/);
      if (id) atual.codigo = id[1].replace(/\s/g, "");
      continue;
    }
    const a = texto.match(/^([A-E])\s+(.*)$/);
    if (a && ws[0].texto === a[1] && ws[0].x < 70) { atual.alts.push([a[1], a[2]]); continue; }
    if (/^\(?\s*[A-E]\s*\)?$/.test(texto)) continue;
    if (atual.alts.length) atual.alts[atual.alts.length - 1][1] += " " + texto;
    else atual.enunciado.push(texto);
  }
  return qs.filter((q) => q.enunciado.length).map((q) => ({
    enunciado: q.enunciado.join(" ").trim(),
    alternativas: q.alts.map(([letra, texto]) => ({ letra, texto: texto.trim() })),
    gabarito: respostas.get(q.n) ?? null,
    banca, ano, codigoExt: q.codigo, tags: q.tags,
  }));
}

/** Qualquer PDF: Estratégia pelo formato; senão, o texto corrido passa pelo leitor de texto colado. */
export function lerPaginas(paginas: Linha[][], banca: string | null, ano: number | null): QuestaoNova[] {
  if (ehFormatoEstrategia(paginas)) return lerCadernoEstrategia(paginas, banca, ano);
  const texto = paginas.map((p) => p.map((l) => limpar(textoDaLinha(l))).join("\n")).join("\n\n\n");
  return lerTextoColado(texto).map((q) => ({ ...q, banca: q.banca ?? banca, ano: q.ano ?? ano }));
}

/** Banca e ano pelo nome do arquivo, como no banco ("USP RP 2022.pdf"). */
export function bancaAnoDoArquivo(nome: string): { banca: string | null; ano: number | null } {
  const base = nome.replace(/\.[^.]+$/, "").toUpperCase();
  const m = base.match(/\b((?:19|20)\d\d)\b/);
  if (!m) return { banca: null, ano: null };
  const banca = base.replace(m[0], " ").replace(/\b(R1|OBJETIVA|DESCRITIVA|\d+)\b/g, " ").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return { banca: banca || null, ano: Number(m[1]) };
}
