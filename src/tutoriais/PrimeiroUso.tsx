import { useEffect, useState } from "react";
import { useBanco } from "../contexto";
import * as repo from "../db/repo";
import type { Tutorial } from "../db/repo";
import { Tour } from "./Tour";
import { TOUR_GERAL, TOUR_SEMESTRE, TOUR_TREINO } from "./conteudo";

export const PASSOS: Record<Tutorial, typeof TOUR_GERAL> = { geral: TOUR_GERAL, semestre: TOUR_SEMESTRE, treino: TOUR_TREINO };

/** Mostra o tutorial `tipo` se ele ainda não foi visto. Concluir ou pular marca como visto: não volta sozinho. */
export function TutorialPrimeiroUso({ tipo }: { tipo: Tutorial }) {
  const db = useBanco();
  const [mostrar, setMostrar] = useState(false);
  useEffect(() => {
    let vivo = true;
    // Um instante para a tela de baixo terminar de desenhar (o tour mede os elementos dela).
    const t = setTimeout(() => void repo.obterAjustes(db).then((a) => { if (vivo && !a.tutoriais[tipo]) setMostrar(true); }), 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [db, tipo]);
  if (!mostrar) return null;
  return <Tour passos={PASSOS[tipo]} aoFechar={() => { setMostrar(false); void repo.marcarTutorialVisto(db, tipo); }} />;
}
