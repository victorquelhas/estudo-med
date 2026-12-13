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
import { atualizarProvasDoCalendario } from "../db/provas-cards";

/** Frente e verso prontos para mostrar (lacuna ou básico). */
function lados(c: Card) {
  if (c.tipo === "lacuna") return { frente: frenteDaLacuna(c.frente, c.ord + 1), verso: versoDaLacuna(c.frente, c.ord + 1) + (c.verso ? `<hr>${c.verso}` : "") };
  return { frente: c.frente, verso: c.verso };
}

/**
 * Aviso de card muito esquecido: costuma ser card grande ou confuso. Deixa reescrever ali mesmo
 * (a agenda do card é mantida) ou tirar o card da fila por agora.
 */
function AvisoDeLapsos({ card, lapsos, aoMudar }: { card: Card; lapsos: number; aoMudar: () => void }) {
  const db = useBanco();
  const [editando, setEditando] = useState(false);
  const [frente, setFrente] = useState(card.frente);
  const [verso, setVerso] = useState(card.verso);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="mb-4 rounded-xl border border-acento/40 bg-acento/10 p-4 text-sm">
      <p><span className="font-semibold">Você já esqueceu este card {lapsos} vezes.</span> Costuma ajudar reescrever com menos informação, dividir em dois cards ou criar uma imagem ou frase mnemônica.</p>
      {!editando ? (
        <div className="mt-3 flex gap-2">
          <Botao variante="secundario" onClick={() => setEditando(true)}>Reescrever agora</Botao>
          <Botao variante="fantasma" onClick={async () => { await fc.suspender(db, card.id, true); aoMudar(); }}>Suspender por agora</Botao>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <textarea className="min-h-20 w-full rounded-lg border border-borda-campo bg-superficie p-2" value={frente} onChange={(e) => setFrente(e.target.value)} aria-label="Frente do card" />
          <textarea className="min-h-16 w-full rounded-lg border border-borda-campo bg-superficie p-2" value={verso} onChange={(e) => setVerso(e.target.value)} aria-label="Verso do card" />
          {card.tipo === "lacuna" && <p className="text-xs text-apagado">Mantenha as lacunas no formato {"{{c1::resposta}}"}.</p>}
          {erro && <p className="text-xs text-acento-texto">{erro}</p>}
          <div className="flex gap-2">
            <Botao onClick={async () => { try { await fc.editarNota(db, card.guid, frente, verso); aoMudar(); } catch (e) { setErro(e instanceof Error ? e.message : String(e)); } }}>Salvar</Botao>
            <Botao variante="fantasma" onClick={() => setEditando(false)}>Cancelar</Botao>
          </div>
        </div>
      )}
    </div>
  );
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
  // Retenção-alvo e prova do card atual (Ajustes), para os prazos mostrados nos botões.
  const [opcoes, setOpcoes] = useState<fc.OpcoesAgenda>(fc.OPCOES_PADRAO);
  useEffect(() => {
    if (!card) return;
    let vivo = true;
    void fc.opcoesDoCard(db, card).then((o) => { if (vivo) setOpcoes(o); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [db, card]);
  // Com a opção ligada, procura as provas do calendário ao abrir a revisão (usa a cópia guardada da agenda se estiver sem internet).
  useEffect(() => {
    void repo.obterAjustes(db).then((a) => a.provasGuiamCards ? atualizarProvasDoCalendario(db) : undefined).catch(() => undefined);
  }, [db]);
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
  const prev = fc.previsao(card, new Date(), opcoes);
  const lapsos = fc.lapsosDoCard(card);
  return (
    <div className="mx-auto max-w-3xl p-8">
      <div className="mb-4 flex items-center gap-3">
        <Botao variante="fantasma" onClick={aoSair}>← Sair</Botao>
        <span className="num text-sm text-apagado">{materia ? `${materia.nome} · ` : nome ? `${nome} · ` : ""}{fila.length} na fila · {feitos} feitos</span>
        <div className="flex-1" />
        <Botao variante="fantasma" disabled={!feitos} onClick={async () => { const id = await fc.desfazerUltima(db); if (id) vistos.current.delete(id); setFeitos((x) => Math.max(0, x - 1)); await recarregar(); }}>Desfazer</Botao>
      </div>
      {lapsos >= fc.LAPSOS_PARA_REESCREVER && <AvisoDeLapsos key={card.id} card={card} lapsos={lapsos} aoMudar={() => void recarregar()} />}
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

