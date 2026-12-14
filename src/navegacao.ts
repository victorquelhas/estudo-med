import type { Cand } from "./db/materias";

/** Um tema do banco, como as questões o guardam. */
export type Tema = { especialidade: string; topico: string };
/** Prática de uma matéria, ou de várias (o semestre inteiro) quando materiaIds vem preenchido. */
export type MateriaPratica = { materiaId: number; nome: string; materiaIds?: number[] };
/** Série já montada (monitor de desempenho): abre direto na sessão. */
export type SeriePronta = { nome: string; questoes: Cand[] };
/** Reforço de alguns cards (monitor de desempenho): entram também os que ainda não venceram. */
export type FocoRevisao = { nome: string; guids: string[] };
export type AbaMateria = "geral" | "temas" | "cards" | "materiais" | "aulas";

/**
 * Para onde ir, e com o quê. É o único jeito de trocar de tela: cada página
 * recebe a rota inteira e não precisa limpar nada da anterior.
 */
export type Rota =
  | { pagina: "inicio" }
  | { pagina: "materias"; materia?: number; aba?: AbaMateria }
  | { pagina: "topicos" }
  | { pagina: "provas" }
  | { pagina: "desempenho" }
  | { pagina: "ajustes"; importar?: boolean }
  | { pagina: "materiais"; material?: number }
  | { pagina: "questoes"; temas?: Tema[]; materia?: MateriaPratica; questao?: number; serie?: SeriePronta; rever?: boolean }
  | { pagina: "flashcards"; materia?: MateriaPratica; revisarTudo?: boolean; card?: { baralho: number; guid: string }; foco?: FocoRevisao };

export type Pagina = Rota["pagina"];

const EVENTO = "navegar";

/** Troca de tela de qualquer lugar do app. */
export function navegar(rota: Rota) {
  window.dispatchEvent(new CustomEvent<Rota>(EVENTO, { detail: rota }));
}

/** Usado só pelo App: escuta os pedidos de navegação. */
export function ouvirNavegacao(fn: (r: Rota) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<Rota>).detail);
  window.addEventListener(EVENTO, h);
  return () => window.removeEventListener(EVENTO, h);
}

/** Atalhos usados em várias telas. */
export const praticarTemas = (temas: Tema[]) => navegar({ pagina: "questoes", temas });
export const praticarMateria = (materia: MateriaPratica) => navegar({ pagina: "questoes", materia });
export const revisarMateria = (materia: MateriaPratica) => navegar({ pagina: "flashcards", materia });
export const abrirMateria = (materia: number, aba?: AbaMateria) => navegar({ pagina: "materias", materia, aba });
export const abrirMaterial = (material: number) => navegar({ pagina: "materiais", material });

/** Divide "Especialidade › Tema" no par que as questões usam. */
export function temaDoCaminho(caminho: string): Tema {
  const [especialidade, topico = ""] = caminho.split(" › ");
  return { especialidade, topico };
}
