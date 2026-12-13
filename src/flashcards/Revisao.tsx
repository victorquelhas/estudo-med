import { useCallback, useEffect, useRef, useState } from "react";
import * as fc from "../db/flashcards";
import type { Card, Nota } from "../db/flashcards";
import * as repo from "../db/repo";
import * as mt from "../db/materias";
import { filaDeReforco } from "../db/desempenho";
import { useBanco } from "../contexto";
import { Botao } from "../components/ui";
import { frenteDaLacuna, versoDaLacuna } from "./lacuna";

import { useEscopoBaralhos } from "./escopo";
import type { FocoRevisao, MateriaPratica } from "../navegacao";
import { HtmlCard } from "./Editor";

/** Frente e verso prontos para mostrar (lacuna ou básico). */
function lados(c: Card) {
  if (c.tipo === "lacuna") return { frente: frenteDaLacuna(c.frente, c.ord + 1), verso: versoDaLacuna(c.frente, c.ord + 1) + (c.verso ? `<hr>${c.verso}` : "") };
  return { frente: c.frente, verso: c.verso };
}

const ROTULOS: Record<Nota, string> = { 1: "Errei", 2: "Difícil", 3: "Bom", 4: "Fácil" };

export function Revisao({ baralho, nome, materia, foco, aoSair }: { baralho: number | number[] | null; nome?: string; materia?: MateriaPratica; foco?: FocoRevisao; aoSair: () => void }) {
  const db = useBanco();
  const [fila, setFila] = useState<Card[] | null>(null);
  const [virado, setVirado] = useState(false);
  const [feitos, setFeitos] = useState(0);

  const vistos = useRef(new Set<number>());
  const escopo = useEscopoBaralhos();
  const recarregar = useCallback(async () => {
    if (foco) {
      const cards = foco.guids.length ? await db.select<Card>(`SELECT * FROM cards WHERE guid IN (${foco.guids.map(() => "?").join(",")})`, foco.guids) : [];
      setFila(filaDeReforco(cards, { vistos: vistos.current }));
      setVirado(false);
      return;
    }
    const a = await repo.obterAjustes(db);
    const guids = materia ? (await mt.cardsDasMaterias(db, materia.materiaIds ?? [materia.materiaId])).map((c) => c.guid) : undefined;
    // "Todos os cards": só os baralhos que este modo mostra (os Osler dependem da opção do modo).
    const visiveis = baralho === null && !materia ? await escopo.ids() : null;
    setFila(await fc.filaDeRevisao(db, visiveis ? [...visiveis] : baralho, new Date(), a.novosPorDia, guids));
    setVirado(false);
  }, [db, baralho, materia, foco, escopo.ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void recarregar(); }, [recarregar]);

  const card = fila?.[0];
  const responder = useCallback(async (n: Nota) => {
    if (!card) return;
    await fc.responder(db, card.id, n);
    vistos.current.add(card.id);
    setFeitos((x) => x + 1);
    await recarregar();
  }, [card, db, recarregar]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!virado && (e.key === " " || e.key === "Enter")) { e.preventDefault(); setVirado(true); }
      else if (virado && ["1", "2", "3", "4"].includes(e.key)) void responder(Number(e.key) as Nota);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [virado, responder]);

  if (!fila) return <p className="mt-24 text-center text-apagado">Carregando…</p>;
  if (!card) {
    return (
      <div className="mx-auto mt-24 max-w-md text-center">
        <p className="text-2xl font-semibold">Tudo em dia</p>
        <p className="mt-2 text-sm text-apagado">{feitos} {feitos === 1 ? "card revisado" : "cards revisados"} agora.</p>
        <Botao className="mt-6" onClick={aoSair}>Voltar</Botao>
      </div>
    );
  }
  const l = lados(card);
  const prev = fc.previsao(card);
  return (
    <div className="mx-auto max-w-3xl p-8">
      <div className="mb-4 flex items-center gap-3">
        <Botao variante="fantasma" onClick={aoSair}>← Sair</Botao>
        <span className="num text-sm text-apagado">{materia ? `${materia.nome} · ` : nome ? `${nome} · ` : ""}{fila.length} na fila · {feitos} feitos</span>
        <div className="flex-1" />
        <Botao variante="fantasma" disabled={!feitos} onClick={async () => { const id = await fc.desfazerUltima(db); if (id) vistos.current.delete(id); setFeitos((x) => Math.max(0, x - 1)); await recarregar(); }}>Desfazer</Botao>
      </div>
      <article className="min-h-64 rounded-xl border border-linha bg-superficie p-8 text-lg leading-relaxed [&_.lacuna]:text-acento-texto [&_hr]:my-3 [&_hr]:border-linha">
        <HtmlCard html={l.frente} />
        {virado && <><hr className="my-5 border-linha" /><HtmlCard html={l.verso} /></>}
      </article>
      <div className="mt-5 flex justify-center gap-3">
        {!virado ? <Botao className="w-56" onClick={() => setVirado(true)}>Mostrar resposta <span className="opacity-60">(espaço)</span></Botao> : (
          ([1, 2, 3, 4] as Nota[]).map((n) => (
            <button key={n} onClick={() => void responder(n)}
              className={`flex w-28 flex-col items-center rounded-xl border py-2 ${n === 1 ? "border-acento-texto/40 text-acento-texto" : n === 3 ? "border-acerto/50 text-acerto" : "border-linha"} hover:bg-realce`}>
              <span className="font-semibold">{ROTULOS[n]}</span>
              <span className="num text-xs text-apagado">{prev[n]} · {n}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

