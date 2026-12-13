import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Botao } from "../components/ui";

/** Um passo do tutorial. `alvo` é o valor de um `data-tour` na tela; sem alvo (ou se ele não estiver na tela), o cartão fica no centro. */
export interface Passo { alvo?: string; titulo: string; texto: ReactNode }

const MARGEM = 16;
const FOLGA = 6;

/**
 * Tutorial por cima da tela, sem mudar nada dela: escurece o fundo, destaca o elemento do passo
 * e mostra um cartão com o texto. Bloqueia cliques e teclas da tela enquanto está aberto
 * (Enter ou → avança, ← volta, Esc pula).
 */
export function Tour({ passos, aoFechar }: { passos: Passo[]; aoFechar: () => void }) {
  const [i, setI] = useState(0);
  const [ret, setRet] = useState<DOMRect | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const cartao = useRef<HTMLDivElement>(null);
  const passo = passos[i];
  const ultimo = i === passos.length - 1;

  const medir = useCallback(() => {
    const el = passo.alvo ? document.querySelector<HTMLElement>(`[data-tour="${passo.alvo}"]`) : null;
    if (el) el.scrollIntoView({ block: "nearest" });
    setRet(el ? el.getBoundingClientRect() : null);
  }, [passo]);

  useLayoutEffect(() => {
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [medir]);

  // Posição do cartão: ao lado do alvo (à direita se couber, senão abaixo ou acima); sem alvo, no centro.
  useLayoutEffect(() => {
    const c = cartao.current;
    if (!c) return;
    const w = c.offsetWidth, h = c.offsetHeight, W = window.innerWidth, H = window.innerHeight;
    const prender = (v: number, max: number) => Math.max(MARGEM, Math.min(v, max - MARGEM));
    if (!ret) { setPos({ top: Math.max(MARGEM, (H - h) / 2), left: Math.max(MARGEM, (W - w) / 2) }); return; }
    if (ret.right + FOLGA + MARGEM + w < W) { setPos({ top: prender(ret.top + ret.height / 2 - h / 2, H - h), left: ret.right + FOLGA + MARGEM }); return; }
    const left = prender(ret.left + ret.width / 2 - w / 2, W - w);
    if (ret.bottom + FOLGA + MARGEM + h < H) setPos({ top: ret.bottom + FOLGA + MARGEM, left });
    else setPos({ top: prender(ret.top - FOLGA - MARGEM - h, H - h), left });
  }, [ret, i]);

  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      // Fase de captura: a tela de baixo não recebe as teclas (Enter na entrada, Cmd+K etc.).
      e.stopImmediatePropagation();
      if (e.key === "Escape") { e.preventDefault(); fechar.current(); }
      else if (e.key === "Enter" || e.key === "ArrowRight") { e.preventDefault(); if (ultimo) fechar.current(); else setI((x) => x + 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [ultimo]);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="tour-titulo">
      {ret
        ? <div className="pointer-events-none fixed rounded-xl border-2 border-acento transition-all duration-200"
            style={{ top: ret.top - FOLGA, left: ret.left - FOLGA, width: ret.width + FOLGA * 2, height: ret.height + FOLGA * 2, boxShadow: "0 0 0 9999px rgba(15, 15, 14, 0.55)" }} />
        : <div className="fixed inset-0 bg-[rgba(15,15,14,0.55)]" />}
      <div ref={cartao} className="fixed w-[400px] max-w-[calc(100vw-32px)] rounded-2xl text-left border border-linha bg-superficie p-5 shadow-2xl"
        style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" }}>
        <p className="lbl num">Passo {i + 1} de {passos.length}</p>
        <p id="tour-titulo" className="mt-1 text-lg font-semibold tracking-tight">{passo.titulo}</p>
        <div className="mt-2 space-y-2 text-sm leading-relaxed text-tinta-2">{passo.texto}</div>
        <div className="mt-4 flex items-center gap-1" aria-hidden="true">
          {passos.map((_, k) => <span key={k} className={`h-1.5 rounded-full ${k === i ? "w-4 bg-tinta" : "w-1.5 bg-realce"}`} />)}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {!ultimo && <button className="text-xs text-apagado hover:text-tinta hover:underline" onClick={aoFechar}>Pular tutorial</button>}
          <span className="flex-1" />
          {i > 0 && <Botao variante="fantasma" onClick={() => setI(i - 1)}>Voltar</Botao>}
          <Botao autoFocus onClick={() => (ultimo ? aoFechar() : setI(i + 1))}>{ultimo ? "Concluir" : "Próximo"}</Botao>
        </div>
      </div>
    </div>
  );
}
