import { useSyncExternalStore } from "react";
import embutido from "./catalogo.json";
import type { Db } from "../db/tipos";
import { normalizar } from "../db/repo";

/**
 * Catálogo de videoaulas gratuitas por tema. Vem embutido no app e é atualizado pela internet
 * (o mesmo arquivo, lido do GitHub) no máximo uma vez por dia. A curadoria mensal troca as aulas
 * com base nas opiniões exportadas pelo usuário; o app só mostra o que o catálogo traz.
 */
export interface Aula {
  /** Id do vídeo no YouTube. */
  id: string;
  titulo: string;
  canal: string;
  idioma: "pt" | "en";
  duracaoMin: number | null;
  /** Data de publicação (AAAA-MM-DD). */
  publicada?: string | null;
  /** Canal de cursinho preparatório (prioridade na curadoria). */
  cursinho: boolean;
  /** Caminhos "Especialidade › Tópico" que a aula cobre. */
  temas: string[];
  /** Ordem dentro do tema (menor primeiro). */
  ordem: number;
  /** Id da aula que vem antes (parte 1 antes da parte 2). */
  depoisDe?: string;
  /** Aula nova da curadoria, ainda em teste ao lado da atual. */
  sugestao?: boolean;
  obs: string | null;
}

export interface Diretriz { titulo: string; url: string; aviso?: string | null }

export interface TemaCatalogo {
  nome: string;
  caminhos: string[];
  diretriz: Diretriz | null;
  notaDiretriz: string | null;
}

export interface Catalogo {
  formato: "estudo-med/videoaulas";
  versao: string;
  atualizadoEm: string;
  temas: TemaCatalogo[];
  aulas: Aula[];
}

export const LINK_CATALOGO = "https://raw.githubusercontent.com/victorquelhas/estudo-med/main/src/videoaulas/catalogo.json";
const CHAVE_CACHE = "videoaulas_catalogo";
const CHAVE_CHECADO = "videoaulas_checado_em";

/** Confere se um JSON tem cara de catálogo. Lança erro com o motivo quando não tem. */
export function validarCatalogo(x: unknown): Catalogo {
  const c = x as Catalogo;
  if (!c || c.formato !== "estudo-med/videoaulas") throw new Error("Não é um catálogo de videoaulas.");
  if (typeof c.versao !== "string" || !Array.isArray(c.temas) || !Array.isArray(c.aulas)) throw new Error("Catálogo incompleto.");
  for (const a of c.aulas) {
    if (typeof a.id !== "string" || !/^[\w-]{11}$/.test(a.id)) throw new Error(`Aula com id inválido: ${String(a.id)}`);
    if (typeof a.titulo !== "string" || !Array.isArray(a.temas)) throw new Error(`Aula incompleta: ${a.id}`);
  }
  return c;
}

/** O mais novo dos dois (versões são datas AAAA-MM-DD, às vezes com sufixo). */
export const maisNovo = (a: Catalogo, b: Catalogo) => (b.versao.localeCompare(a.versao) > 0 ? b : a);

// ---------- Estado compartilhado (o catálogo em uso) ----------

let atual: Catalogo = validarCatalogo(embutido);
const ouvintes = new Set<() => void>();

export function catalogoAtual(): Catalogo { return atual; }
export function definirCatalogo(c: Catalogo) {
  atual = c;
  indice = null;
  ouvintes.forEach((f) => f());
}
export function useCatalogo(): Catalogo {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => atual);
}

/** Usa o catálogo guardado (se for mais novo que o embutido) e, uma vez por dia, procura um mais novo na internet. */
export async function carregarCatalogo(db: Db, lerUrl: (url: string) => Promise<string>, { forcar = false, agora = new Date() } = {}): Promise<{ versao: string; mudou: boolean }> {
  const embutidoValido = validarCatalogo(embutido);
  let usado = embutidoValido;
  const [cache] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = ?", [CHAVE_CACHE]);
  if (cache) { try { usado = maisNovo(usado, validarCatalogo(JSON.parse(cache.valor))); } catch { /* cache estragado: fica o embutido */ } }
  const antes = usado.versao;
  const [checado] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = ?", [CHAVE_CHECADO]);
  const hoje = agora.toISOString().slice(0, 10);
  if (forcar || checado?.valor !== hoje) {
    try {
      const remoto = validarCatalogo(JSON.parse(await lerUrl(LINK_CATALOGO)));
      if (remoto.versao.localeCompare(usado.versao) > 0) {
        usado = remoto;
        await db.execute("INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor", [CHAVE_CACHE, JSON.stringify(remoto)]);
      }
      await db.execute("INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor", [CHAVE_CHECADO, hoje]);
    } catch (e) {
      if (forcar) { definirCatalogo(usado); throw e; }
    }
  }
  definirCatalogo(usado);
  return { versao: usado.versao, mudou: usado.versao !== antes };
}

// ---------- Busca por tema ----------

const chave = (caminho: string) => normalizar(caminho.normalize("NFC")).replace(/\s*›\s*/g, "›").replace(/\s+/g, " ");
let indice: Map<string, { aulas: Aula[]; tema: TemaCatalogo | null }> | null = null;

function montarIndice(c: Catalogo) {
  const m = new Map<string, { aulas: Aula[]; tema: TemaCatalogo | null }>();
  const pegar = (k: string) => { let v = m.get(k); if (!v) { v = { aulas: [], tema: null }; m.set(k, v); } return v; };
  for (const t of c.temas) for (const cam of t.caminhos) pegar(chave(cam)).tema = t;
  for (const a of c.aulas) for (const cam of a.temas) pegar(chave(cam)).aulas.push(a);
  return m;
}

/** Aulas e diretriz do tema, na ordem do catálogo (sem considerar opiniões nem aulas escondidas). */
export function doTema(caminho: string, c: Catalogo = atual): { aulas: Aula[]; tema: TemaCatalogo | null } {
  if (!indice || c !== atual) { const m = montarIndice(c); if (c !== atual) return m.get(chave(caminho)) ?? { aulas: [], tema: null }; indice = m; }
  return indice.get(chave(caminho)) ?? { aulas: [], tema: null };
}

/** Tem ao menos uma aula para o tema? */
export const temAula = (caminho: string, c: Catalogo = atual) => doTema(caminho, c).aulas.length > 0;

/** Todos os caminhos com aula. */
export const caminhosComAula = (c: Catalogo = atual) => [...new Set(c.aulas.flatMap((a) => a.temas))];

/**
 * Ordena as aulas de um tema: as escondidas saem; as com nota pior descem; e a parte 1 de uma série
 * sempre vem antes da parte 2.
 */
export function ordenarAulas(aulas: Aula[], { ocultas = new Set<string>(), nota = new Map<string, number>() }: { ocultas?: Set<string>; nota?: Map<string, number> } = {}): Aula[] {
  const visiveis = aulas.filter((a) => !ocultas.has(a.id));
  // Nota pior (negativa) empurra para baixo; positiva não passa na frente da ordem da curadoria.
  const peso = (a: Aula) => (Math.min(0, nota.get(a.id) ?? 0) < 0 ? 1 : 0);
  const base = [...visiveis].sort((a, b) => peso(a) - peso(b) || a.ordem - b.ordem || a.titulo.localeCompare(b.titulo, "pt-BR"));
  // Parte 2 logo depois da parte 1, quando as duas estão na lista.
  const ids = new Set(base.map((a) => a.id));
  const saida: Aula[] = [];
  const posta = new Set<string>();
  const por = (a: Aula) => { if (posta.has(a.id)) return; if (a.depoisDe && ids.has(a.depoisDe) && !posta.has(a.depoisDe)) por(base.find((x) => x.id === a.depoisDe)!); saida.push(a); posta.add(a.id); };
  for (const a of base) por(a);
  return saida;
}

export const linkYoutube = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const duracaoTexto = (min: number | null) => (min == null ? "" : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, "0")}` : ""}`);
