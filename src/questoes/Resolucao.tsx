import { useEffect, useRef, type ReactNode } from "react";
import type * as bq from "../db/questoes";
import { abrirLink } from "../db/tauri";
import { lerComentario, linkDeBusca, trechosComAlternativas } from "./comentario";

/**
 * Painel que aparece logo depois de responder: se acertou ou errou, a sua resposta e o gabarito,
 * e o comentário da questão (com a fonte) em tipografia de leitura. Sem comentário no banco,
 * diz isso e oferece buscar a questão na web.
 */
export function Resolucao({ questao, escolha, acoes, nota, figuras }: {
  questao: bq.Questao;
  /** Letra marcada; "" = pediu só o gabarito (discursiva) ou não respondeu. */
  escolha: string;
  /** Botões à direita, empilhados (o primeiro é a ação principal, ex.: "Próxima"). */
  acoes?: ReactNode;
  /** Linha discreta abaixo da resposta (ex.: "Card criado em …"). */
  nota?: ReactNode;
  /** Figuras do comentário (local "comentario"), quando houver. */
  figuras?: ReactNode;
}) {
  const g = questao.gabarito;
  const estado = !g ? "sem" : escolha === g ? "acerto" : "erro";
  const faixa = {
    acerto: "border-acerto/40 bg-acerto/10",
    erro: "border-acento-texto/40 bg-acento/10",
    sem: "border-linha bg-linha-suave",
  }[estado];
  const icone = {
    acerto: <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-acerto text-lg font-bold text-superficie" aria-hidden>✓</span>,
    erro: <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-acento-texto text-lg font-bold text-superficie" aria-hidden>✕</span>,
    sem: <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-realce text-lg font-bold text-tinta-2" aria-hidden>?</span>,
  }[estado];
  const titulo = { acerto: "Você acertou", erro: escolha ? "Você errou" : "Gabarito", sem: "Sem gabarito no banco" }[estado];
  const temComentario = !!questao.comentarios?.length;
  // Se o painel abriu abaixo da dobra, rola só o bastante para mostrar o resultado e o começo do comentário.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.scrollIntoView !== "function") return;
    const topo = el.getBoundingClientRect().top;
    if (topo > window.innerHeight - 160) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [questao.id]);

  return (
    <section ref={ref} className="mt-6 overflow-hidden rounded-xl border border-linha" aria-label="Resolução da questão">
      <div className={`flex items-center gap-4 border-b px-5 py-4 ${faixa}`}>
        {icone}
        <div className="min-w-0 flex-1">
          <p className={`font-semibold ${estado === "acerto" ? "text-acerto" : estado === "erro" ? "text-acento-texto" : "text-tinta"}`}>{titulo}</p>
          <p className="mt-0.5 text-sm text-tinta-2">
            {g
              ? <>{escolha ? <span className="whitespace-nowrap">Sua resposta: <b className="font-semibold text-tinta">{escolha}</b></span> : null}{escolha ? <span className="mx-2 text-apagado" aria-hidden>·</span> : null}<span className="whitespace-nowrap">Gabarito: <b className="font-semibold text-tinta">{g}</b></span></>
              : "Questão anulada ou discursiva."}
          </p>
          {nota && <div className="mt-1.5 text-xs text-apagado">{nota}</div>}
        </div>
        {acoes && <div className="flex w-40 shrink-0 flex-col items-stretch gap-2">{acoes}</div>}
      </div>
      <div className="bg-superficie px-5 py-5">
        {figuras}
        {temComentario ? <>
          <CorpoDoComentario comentarios={questao.comentarios!} />
          <div className="mt-4 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-linha-suave pt-4">
            <span className="text-xs text-apagado">Quer ver outra explicação?</span>
            <BotaoBuscarNaWeb questao={questao} />
          </div>
        </> : <SemComentario questao={questao} />}
      </div>
    </section>
  );
}

/** O texto do comentário para ler com calma: parágrafos, alternativas em destaque e a fonte num cartão. */
export function CorpoDoComentario({ comentarios, compacto = false }: { comentarios: bq.Comentario[]; compacto?: boolean }) {
  return (
    <div className={compacto ? "space-y-4" : "space-y-6"}>
      {comentarios.map((c, i) => {
        const l = lerComentario(c.texto);
        return (
          <article key={i}>
            <p className="lbl mb-2">{comentarios.length > 1 ? `Comentário ${i + 1}` : "Comentário"}</p>
            <div className={`max-w-[70ch] space-y-3 text-tinta ${compacto ? "text-sm leading-6" : "text-[15px] leading-7"}`}>
              {l.paragrafos.map((p, k) => (
                <p key={k} className="whitespace-pre-line">
                  {trechosComAlternativas(p).map((t, j) => t.destaque ? <strong key={j} className="font-semibold text-tinta">{t.texto}</strong> : <span key={j}>{t.texto}</span>)}
                </p>
              ))}
            </div>
            {(c.fonte || l.baseadoEm || l.autoria) && <CartaoFonte fonte={c.fonte ?? null} baseadoEm={l.baseadoEm} autoria={l.autoria} />}
          </article>
        );
      })}
    </div>
  );
}

function CartaoFonte({ fonte, baseadoEm, autoria }: { fonte: bq.Comentario["fonte"] | null; baseadoEm: string | null; autoria: string | null }) {
  const titulo = fonte?.titulo ?? baseadoEm;
  return (
    <div className="mt-4 flex items-start gap-3 rounded-lg border border-linha-suave bg-lateral px-4 py-3 text-[13px]">
      <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0 text-apagado" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z" /><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5Z" />
      </svg>
      <div className="min-w-0 flex-1">
        {titulo && <p className="text-tinta-2"><span className="font-medium text-tinta">Fonte: </span>{titulo}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-apagado">
          {fonte?.url && (
            <button className="font-medium text-tinta-2 underline decoration-dotted underline-offset-2 hover:text-tinta" title={fonte.url} onClick={() => void abrirLink(fonte.url!)}>
              Abrir a fonte ↗
            </button>
          )}
          {fonte && !fonte.consultada && <span title="A IA citou esta fonte, mas não conseguiu abrir o documento para conferir.">Fonte não conferida</span>}
          {autoria && <span>{autoria}. Confira na fonte em caso de dúvida.</span>}
        </div>
      </div>
    </div>
  );
}

function SemComentario({ questao }: { questao: bq.Questao }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1">
        <p className="lbl mb-1">Comentário</p>
        <p className="text-sm text-tinta-2">Esta questão ainda não tem comentário no banco.</p>
        <p className="mt-0.5 text-xs text-apagado">Os comentários entram aos poucos, com as atualizações do banco de questões.</p>
      </div>
      <BotaoBuscarNaWeb questao={questao} />
    </div>
  );
}

/** Abre no navegador uma busca pela questão (banca, ano e começo do enunciado). */
function BotaoBuscarNaWeb({ questao }: { questao: bq.Questao }) {
  return (
    <button className="rounded-full border border-contorno px-3.5 py-1.5 text-[13px] font-medium text-tinta hover:bg-realce"
      onClick={() => void abrirLink(linkDeBusca(questao))}>
      Buscar comentário na web ↗
    </button>
  );
}
