import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBanco, useBancoQuestoes } from "../contexto";
import * as va from "../db/videoaulas";
import { abrirLink, portaPlayer } from "../db/tauri";
import { Botao } from "../components/ui";
import { doTema, duracaoTexto, linkYoutube, ordenarAulas, useCatalogo, type Aula } from "./catalogo";
import { exportarSozinho } from "./exportar";

/** Pedido para abrir a janela de videoaulas de um tema (opcionalmente numa aula específica). */
export interface PedidoAula { caminho: string; videoId?: string }
const EVENTO = "abrir-videoaulas";

/** Abre a janela de videoaulas de qualquer lugar do app. */
export function abrirAulas(p: PedidoAula) {
  window.dispatchEvent(new CustomEvent<PedidoAula>(EVENTO, { detail: p }));
}

/** Porta do servidor local do player (descoberta uma vez). */
let porta: Promise<number | null> | null = null;
const obterPorta = () => (porta ??= portaPlayer().catch(() => null));

/** Endereço da página do player. Fora do app (navegador, testes) usa a própria origem http. */
async function enderecoPlayer(id: string, inicio: number): Promise<string | null> {
  const q = `player.html?v=${encodeURIComponent(id)}${inicio > 0 ? `&t=${Math.floor(inicio)}` : ""}`;
  const p = await obterPorta();
  if (p) return `http://127.0.0.1:${p}/${q}`;
  if (location.protocol === "http:" || location.protocol === "https:") return `${location.origin}/${q}`;
  return null;
}

const mesAno = (iso?: string | null) => {
  if (!iso) return "";
  const [a, m] = iso.split("-");
  return `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(m) - 1]}/${a}`;
};

/** Janela global das videoaulas. Fica montada no App e abre com `abrirAulas`. */
export function JanelaAula() {
  const [pedido, setPedido] = useState<PedidoAula | null>(null);
  useEffect(() => {
    const h = (e: Event) => setPedido((e as CustomEvent<PedidoAula>).detail);
    window.addEventListener(EVENTO, h);
    return () => window.removeEventListener(EVENTO, h);
  }, []);
  if (!pedido) return null;
  return <Janela key={`${pedido.caminho}|${pedido.videoId ?? ""}`} pedido={pedido} aoFechar={() => setPedido(null)} />;
}

type Dados = { vistas: Map<string, va.Vista>; ultima: Map<string, va.Opiniao>; ocultas: Set<string>; notas: Map<string, number> };

function Janela({ pedido, aoFechar }: { pedido: PedidoAula; aoFechar: () => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const catalogo = useCatalogo();
  const { aulas: todas, tema } = useMemo(() => doTema(pedido.caminho, catalogo), [pedido.caminho, catalogo]);
  const [dados, setDados] = useState<Dados | null>(null);
  const [atualId, setAtualId] = useState<string | null>(pedido.videoId ?? null);
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  const [falhou, setFalhou] = useState(false);
  const [terminou, setTerminou] = useState(false);
  const [perguntando, setPerguntando] = useState(false);
  const [escolhendoMotivo, setEscolhendoMotivo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const fracaoAgora = useRef(0);

  const recarregar = useCallback(async () => {
    const [vs, ops, ocs] = await Promise.all([va.vistas(db), va.opinioes(db), va.ocultas(db)]);
    setDados({ vistas: vs, ultima: va.ultimaOpiniao(ops), ocultas: new Set(ocs.map((o) => o.video_id)), notas: va.notasPonderadas(ops) });
  }, [db]);
  useEffect(() => { void recarregar(); }, [recarregar]);

  const lista = useMemo(() => (dados ? ordenarAulas(todas, { ocultas: dados.ocultas, nota: dados.notas }) : []), [todas, dados]);
  const atual: Aula | undefined = lista.find((a) => a.id === atualId) ?? lista[0];

  // Ao trocar de aula: registra a abertura e monta o endereço do player, retomando de onde parou.
  useEffect(() => {
    if (!atual || !dados) return;
    let vivo = true;
    setFalhou(false); setTerminou(false); setPerguntando(false); setEscolhendoMotivo(false); setSrc(undefined);
    const v = dados.vistas.get(atual.id);
    fracaoAgora.current = v?.fracao ?? 0;
    const inicio = v && v.fracao < 0.95 && v.posicao > 30 ? v.posicao - 5 : 0;
    void va.registrarAbertura(db, atual.id);
    void enderecoPlayer(atual.id, inicio).then((s) => { if (vivo) setSrc(s); });
    return () => { vivo = false; };
    // dados muda a cada opinião; o player só recarrega quando muda a aula.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atual?.id, !!dados, db]);

  // Mensagens do player: progresso, fim e erro.
  useEffect(() => {
    if (!atual) return;
    const h = (e: MessageEvent) => {
      const m = e.data as { origem?: string; evento?: string; id?: string; posicao?: number; duracao?: number };
      if (!m || m.origem !== "estudo-med-player" || m.id !== atual.id) return;
      if (m.evento === "progresso" && m.duracao) {
        fracaoAgora.current = Math.max(fracaoAgora.current, Math.min(1, (m.posicao ?? 0) / m.duracao));
        void va.registrarProgresso(db, atual.id, m.posicao ?? 0, m.duracao);
      }
      if (m.evento === "fim") { fracaoAgora.current = 1; setTerminou(true); }
      if (m.evento === "erro") setFalhou(true);
    };
    window.addEventListener("message", h);
    return () => window.removeEventListener("message", h);
  }, [atual, db]);

  const opiniao = atual ? dados?.ultima.get(atual.id) : undefined;

  /** Fecha, mas antes pergunta uma vez se a aula ajudou (quando viu um quarto ou mais e ainda não opinou). */
  const pedirFechar = useCallback(() => {
    frame.current?.contentWindow?.postMessage({ origem: "estudo-med-app", cmd: "pausar" }, "*");
    if (atual && !opiniao && !perguntando && fracaoAgora.current >= 0.25) { setPerguntando(true); return; }
    aoFechar();
  }, [atual, opiniao, perguntando, aoFechar]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); pedirFechar(); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [pedirFechar]);

  async function opinar(nota: va.Nota) {
    if (!atual) return;
    await va.opinar(db, atual.id, nota, { caminho: pedido.caminho, fracao: fracaoAgora.current });
    await recarregar();
    void exportarSozinho(db, banco);
    if (perguntando) { aoFechar(); return; }
    setAviso(nota === -1 ? "Anotado. Se quiser, marque como aula ruim para tirá-la da lista." : "Anotado. Obrigado!");
  }

  async function marcarRuim(motivo: string) {
    if (!atual) return;
    await va.marcarRuim(db, atual.id, motivo, { caminho: pedido.caminho, fracao: fracaoAgora.current });
    const proxima = lista.find((a) => a.id !== atual.id);
    setAtualId(proxima?.id ?? null);
    await recarregar();
    void exportarSozinho(db, banco);
    setAviso("Aula escondida. Ela volta pela lista em Ajustes, e a revisão mensal procura outra no lugar.");
  }

  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 5000); return () => clearTimeout(t); }, [aviso]);

  const vista = (a: Aula) => dados?.vistas.get(a.id)?.fracao ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-tinta/40 p-4" onMouseDown={pedirFechar}>
      <div role="dialog" aria-modal="true" aria-label={`Videoaulas: ${tema?.nome ?? pedido.caminho}`}
        className="flex max-h-[94vh] w-[min(1120px,96vw)] flex-col overflow-hidden rounded-2xl border border-linha bg-superficie shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center gap-3 border-b border-linha px-5 py-3">
          <div className="min-w-0 flex-1">
            <p className="lbl">Videoaula</p>
            <p className="truncate text-[15px] font-semibold">{tema?.nome ?? pedido.caminho.split("›").pop()?.trim()}</p>
          </div>
          <button onClick={pedirFechar} aria-label="Fechar" className="grid h-9 w-9 place-items-center rounded-full text-tinta-2 hover:bg-realce">
            <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>

        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_300px]">
          <section className="min-w-0 p-5">
            {!dados ? <div className="aspect-video w-full animate-pulse rounded-xl bg-realce" /> : !atual ? (
              <div className="grid aspect-video w-full place-items-center rounded-xl border border-dashed border-contorno p-8 text-center">
                <div>
                  <p className="font-semibold">{todas.length ? "Você escondeu todas as aulas deste tema." : "Ainda não há aula para este tema."}</p>
                  <p className="mt-1 text-sm text-apagado">{todas.length ? "A revisão mensal procura outras. Para trazer alguma de volta, vá em Ajustes › Videoaulas." : "Ele entra numa das próximas revisões mensais."}</p>
                </div>
              </div>
            ) : (
              <>
                <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
                  {src && !falhou && (
                    <iframe ref={frame} key={atual.id} src={src} title={atual.titulo} className="absolute inset-0 h-full w-full"
                      allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
                  )}
                  {(falhou || src === null) && (
                    <div className="absolute inset-0 grid place-items-center p-6 text-center text-white">
                      <div>
                        <p className="font-semibold">Esta aula não abriu dentro do app.</p>
                        <p className="mt-1 text-sm text-white/70">Ela continua disponível no YouTube.</p>
                        <button onClick={() => void abrirLink(linkYoutube(atual.id))} className="mt-4 inline-flex h-9 items-center rounded-full bg-white px-4 text-sm font-medium text-black hover:bg-white/90">Abrir no YouTube</button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-start gap-x-4 gap-y-1">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[17px] font-semibold leading-snug">{atual.titulo}</h2>
                    <p className="mt-0.5 text-sm text-apagado">
                      {[atual.canal, duracaoTexto(atual.duracaoMin), mesAno(atual.publicada), atual.idioma === "en" ? "em inglês" : ""].filter(Boolean).join(" · ")}
                    </p>
                    {atual.obs && <p className="mt-1.5 text-sm text-tinta-2">{atual.obs}</p>}
                  </div>
                  <Botao variante="fantasma" className="-mr-2" onClick={() => void abrirLink(linkYoutube(atual.id))}>
                    <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M18 14v5H5V6h5" /></svg>
                    Abrir no YouTube
                  </Botao>
                </div>

                {/* Opinião: sempre no mesmo lugar, para a janela não mudar de tamanho. */}
                <div className={`mt-4 rounded-xl border px-4 py-3 transition-colors ${perguntando || terminou ? "border-acento bg-acento/5" : "border-linha"}`}>
                  {escolhendoMotivo ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mr-1 text-sm font-medium">Por que é ruim?</span>
                      {va.MOTIVOS_RUIM.map((m) => (
                        <button key={m} onClick={() => void marcarRuim(m)} className="h-8 rounded-full border border-contorno px-3 text-sm hover:bg-realce">{m}</button>
                      ))}
                      <Botao variante="fantasma" className="ml-auto h-8" onClick={() => setEscolhendoMotivo(false)}>Cancelar</Botao>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mr-1 text-sm font-medium">
                        {perguntando ? "Antes de sair: essa aula ajudou?" : terminou && !opiniao ? "Terminou. Essa aula ajudou?" : opiniao ? "Sua opinião:" : "Essa aula ajuda?"}
                      </span>
                      {va.NOTAS.map(({ nota, rotulo }) => (
                        <button key={nota} onClick={() => void opinar(nota)} aria-pressed={opiniao?.nota === nota}
                          className={`h-8 rounded-full border px-3 text-sm ${opiniao?.nota === nota ? "border-tinta bg-tinta text-superficie" : "border-contorno hover:bg-realce"}`}>{rotulo}</button>
                      ))}
                      <span className="ml-auto flex items-center gap-1">
                        {perguntando
                          ? <Botao variante="fantasma" className="h-8" onClick={aoFechar}>Fechar sem responder</Botao>
                          : <Botao variante="fantasma" className="h-8 text-acento-texto" onClick={() => setEscolhendoMotivo(true)}>Aula ruim</Botao>}
                      </span>
                    </div>
                  )}
                  <p className="mt-1.5 min-h-[1.25rem] text-xs text-apagado" aria-live="polite">
                    {aviso ?? "Sua opinião vale mais quanto mais da aula você viu. Ela guia a troca de aulas na revisão mensal."}
                  </p>
                </div>
              </>
            )}
          </section>

          <aside className="border-t border-linha p-4 md:border-l md:border-t-0">
            <p className="lbl mb-2 px-1">Aulas do tema</p>
            <ul className="space-y-1">
              {lista.map((a, k) => {
                const f = vista(a);
                const ativa = a.id === atual?.id;
                return (
                  <li key={a.id}>
                    <button onClick={() => setAtualId(a.id)} aria-current={ativa}
                      className={`w-full rounded-lg px-2.5 py-2 text-left ${ativa ? "bg-realce" : "hover:bg-realce/60"}`}>
                      <span className="flex items-start gap-2">
                        <span className={`mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-full text-[11px] font-semibold ${f >= 0.8 ? "bg-acerto text-superficie" : "bg-linha text-tinta-2"}`}>{f >= 0.8 ? "✓" : k + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-sm leading-snug">{a.titulo}</span>
                          <span className="mt-0.5 block text-xs text-apagado">{[a.canal, duracaoTexto(a.duracaoMin)].filter(Boolean).join(" · ")}{a.sugestao ? " · " : ""}{a.sugestao && <span className="font-medium text-acento-texto">sugestão nova</span>}</span>
                          {f > 0 && f < 0.8 && <span className="mt-1 block h-1 overflow-hidden rounded-full bg-linha"><span className="block h-full bg-tinta-2" style={{ width: `${Math.round(f * 100)}%` }} /></span>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {tema && (tema.diretriz || tema.notaDiretriz) && (
              <div className="mt-4 rounded-lg border border-linha p-3">
                <p className="lbl mb-1">Diretriz</p>
                {tema.diretriz ? (
                  <>
                    <button onClick={() => void abrirLink(tema.diretriz!.url)} className="text-left text-sm font-medium underline decoration-contorno underline-offset-2 hover:decoration-tinta">{tema.diretriz.titulo}</button>
                    {tema.diretriz.aviso && <p className="mt-1 text-xs text-apagado">{tema.diretriz.aviso}</p>}
                  </>
                ) : <p className="text-sm text-tinta-2">{tema.notaDiretriz}</p>}
              </div>
            )}
            <p className="mt-4 px-1 text-xs leading-relaxed text-apagado">Aulas gratuitas, escolhidas por tema e revistas todo mês. Elas tocam no player oficial do YouTube.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
