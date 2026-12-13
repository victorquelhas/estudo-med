import { useCallback } from "react";
import * as mt from "../db/materias";
import * as osler from "../db/osler";
import { useBanco, useModo } from "../contexto";

/**
 * No modo semestre, só os baralhos do semestre atual (ids); no treino, todos (null).
 * Os cards são os mesmos nos dois modos: revisar no semestre já conta para a residência.
 */
export function useEscopoBaralhos() {
  const db = useBanco();
  const { modo, semestreId, semestreNome } = useModo();
  const semestre = modo === "semestre" && semestreId ? { id: semestreId, nome: semestreNome ?? "" } : null;
  // Os baralhos Osler entram conforme a opção "usar flashcards Osler" de cada modo.
  const ids = useCallback(async () => osler.aplicarFiltroOsler(db, semestre ? semestre.id : "treino", semestre ? new Set(await mt.baralhosDoSemestre(db, semestre.id)) : null), [db, semestre?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  /** No semestre, baralho novo vai para dentro do semestre. */
  const nomeNovo = (nome: string) => (semestre && !/::/.test(nome) ? `${semestre.nome.replace(/::/g, " ")}::${nome}` : nome);
  return { semestre, ids, nomeNovo };
}

/** Baralhos do Anki usam "::" para subbaralhos; na tela, "Medicina › Cardio". */
export const nomeDoBaralho = (n: string) => n.split("::").map((p) => p.trim()).join(" › ");
