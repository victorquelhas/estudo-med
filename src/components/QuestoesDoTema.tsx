import { useCallback, useEffect, useState } from "react";
import { ASPECTOS, aspectoDaTag, type Aspecto } from "../curriculo/aspectos";
import * as bq from "../db/questoes";
import type { Questao, ResumoQuestao } from "../db/questoes";
import type { Db } from "../db/tipos";
import { useAcao, useBanco, useEscopo, useModo } from "../contexto";
import * as mt from "../db/materias";
import { Botao, Campo, Erro } from "./ui";
import { BuscaTema } from "../pages/Importar";
import { Figuras, useFiguras } from "../questoes/Figuras";
import { CorpoDoComentario } from "../questoes/Resolucao";
import * as repo from "../db/repo";
import { ehBancaAlvo } from "../simulado/planejar";

/**
 * Filtro de bancas para a lista de questões de um tema: só existe quando a opção de bancas-alvo
 * (página Provas-alvo) é "Só elas" e há prova-alvo escolhida.
 */
export function useFiltroBancasAlvo(): ((banca: string | null) => boolean) | null {
  const db = useBanco();
  const { modo } = useModo();
  const [filtro, setFiltro] = useState<{ fn: (banca: string | null) => boolean } | null>(null);
  useEffect(() => {
    void (async () => {
      const [a, provas] = await Promise.all([repo.obterAjustes(db), repo.obterProvasAlvo(db, modo)]);
      const perfis = provas.map((p) => p.perfil);
      setFiltro(a.usoBancasAlvo === "so" && perfis.length ? { fn: (b) => ehBancaAlvo(perfis, b) } : null);
    })();
  }, [db, modo]);
  return filtro?.fn ?? null;
}

/**
 * Lista as questões de um tema (fim da árvore). A caixa de cada uma diz se ela aparece quando
 * o usuário estuda por questões (tema, área, matéria); nos simulados todas continuam valendo.
 * Clicar no texto abre a questão para corrigir, tirar do tema ou pôr em outro.
 */
export function QuestoesDoTema({ banco, especialidade, topico, recuo = 0, detalhado = false, ehAlvo = null }: {
  banco: Db; especialidade: string; topico: string; recuo?: number;
  /** Mostra banca, ano e palavras-chave de cada questão (modo semestre). */
  detalhado?: boolean;
  /** Se vier, esconde as questões cuja banca não é alvo nem irmã. */
  ehAlvo?: ((banca: string | null) => boolean) | null;
}) {
  const db = useBanco();
  const escopo = useEscopo();
  const [lista, setLista] = useState<ResumoQuestao[] | null>(null);
  const [fora, setFora] = useState<Set<string>>(new Set());
  const [aberta, setAberta] = useState<number | null>(null);
  const [limite, setLimite] = useState(20);
  const [verOcultas, setVerOcultas] = useState(false);
  const [aspecto, setAspecto] = useState<Aspecto | null>(null);
  const caminho = `${especialidade} › ${topico}`.normalize("NFC");
  const carregar = useCallback(async () => {
    setLista(await bq.questoesDoTema(banco, especialidade, topico));
    const f = await mt.foraDoEstudo(db, escopo);
    setFora(new Set([...f].filter((k) => k.startsWith(`${caminho}|`)).map((k) => k.slice(caminho.length + 1))));
  }, [banco, db, especialidade, topico, caminho, escopo]);
  useEffect(() => { void carregar(); }, [carregar]);
  if (!lista) return <p className="py-2 text-xs text-apagado" style={{ paddingLeft: recuo }}>Carregando questões…</p>;
  const noEstudo = lista.filter((q) => !fora.has(q.ref)).length;
  const marcar = async (refs: string[], incluir: boolean) => { await mt.definirNoEstudo(db, caminho, refs, incluir, escopo); await carregar(); };
  const temAspecto = (q: ResumoQuestao) => !aspecto || q.tags.some((t) => aspectoDaTag(t) === aspecto);
  const contaAspecto = (a: Aspecto) => lista.filter((q) => q.tags.some((t) => aspectoDaTag(t) === a)).length;
  const aspectosComQuestoes = ASPECTOS.filter((a) => contaAspecto(a) > 0);
  const doAlvo = (ehAlvo ? lista.filter((q) => ehAlvo(q.banca)) : lista).filter(temAspecto);
  const ocultas = lista.filter((q) => (ehAlvo ? !ehAlvo(q.banca) : false) && temAspecto(q));
  // "Ver as ocultas": as de outras bancas aparecem depois das bancas-alvo, apagadas, e podem ser marcadas.
  const visiveis = verOcultas ? [...doAlvo, ...ocultas] : doAlvo;
  const ehOculta = (q: ResumoQuestao) => !!ehAlvo && !ehAlvo(q.banca);
  const ocultasNoEstudo = ocultas.filter((q) => !fora.has(q.ref));
  return (
    <div className="my-1 rounded-lg border border-linha-suave bg-fundo/50 p-2" style={{ marginLeft: recuo }}>
      <div className="mb-1 flex items-center justify-between gap-2 px-1">
        <p className="lbl">{noEstudo} de {lista.length} {lista.length === 1 ? "questão" : "questões"} no seu estudo</p>
        <span className="flex gap-1">
          {noEstudo < lista.length && <Botao variante="fantasma" className="h-7 text-xs" onClick={() => void marcar(lista.map((q) => q.ref), true)}>Marcar todas</Botao>}
          {noEstudo > 0 && <Botao variante="fantasma" className="h-7 text-xs" onClick={() => void marcar(lista.map((q) => q.ref), false)}>Desmarcar todas</Botao>}
        </span>
      </div>
      <p className="mb-1 px-1 text-xs text-apagado">{escopo
        ? "Desmarcadas não aparecem nas listas nem nos simulados deste semestre."
        : "Desmarcadas não aparecem quando você estuda este tema por questões. Nos simulados, todas valem."}</p>
      {ehAlvo && ocultas.length > 0 && (
        <div className="mb-1 flex items-center justify-between gap-2 rounded-md bg-realce/60 px-2 py-1 text-xs text-tinta-2">
          <span>{ocultas.length} {ocultas.length === 1 ? "questão oculta" : "questões ocultas"} (de outras bancas ou sem banca){ocultasNoEstudo.length ? `, ${ocultasNoEstudo.length} ainda no estudo` : ""}.</span>
          <span className="flex shrink-0 gap-1">
            <Botao variante="fantasma" className="h-7 text-xs" onClick={() => setVerOcultas(!verOcultas)}>{verOcultas ? "Esconder de novo" : "Ver as ocultas"}</Botao>
            {ocultasNoEstudo.length > 0 && <Botao variante="fantasma" className="h-7 text-xs" onClick={() => void marcar(ocultasNoEstudo.map((q) => q.ref), false)}>Tirar todas do estudo</Botao>}
            {ocultasNoEstudo.length < ocultas.length && <Botao variante="fantasma" className="h-7 text-xs" onClick={() => void marcar(ocultas.map((q) => q.ref), true)}>Pôr todas no estudo</Botao>}
          </span>
        </div>
      )}
      {aspectosComQuestoes.length > 1 && (
        <div className="mb-1 flex flex-wrap items-center gap-1 px-1" role="group" aria-label="Aspecto">
          <span className="lbl mr-1">Aspecto</span>
          {aspectosComQuestoes.map((a) => (
            <button key={a} aria-pressed={aspecto === a} onClick={() => { setAspecto(aspecto === a ? null : a); setLimite(20); }}
              className={`rounded-full px-2.5 py-0.5 text-[11px] ${aspecto === a ? "bg-tinta text-superficie" : "border border-linha text-apagado hover:bg-realce"}`}>{a} · {contaAspecto(a)}</button>
          ))}
        </div>
      )}
      <ul className="space-y-1">
        {visiveis.slice(0, limite).map((q) => (
          <li key={q.id}>
            {aberta === q.id
              ? <EditorQuestao banco={banco} id={q.id} especialidade={especialidade} topico={topico} aoFechar={async () => { setAberta(null); await carregar(); }} />
              : (
                <div className={`flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-superficie ${fora.has(q.ref) ? "opacity-50" : ""} ${ehOculta(q) && verOcultas ? "border-l-2 border-dashed border-contorno" : ""}`}>
                  <input type="checkbox" className="accent-tinta" title="Aparece no estudo por questões" checked={!fora.has(q.ref)} onChange={() => void marcar([q.ref], fora.has(q.ref))} />
                  {detalhado ? (
                    <button onClick={() => setAberta(q.id)} className="min-w-0 flex-1 py-1 text-left">
                      <span className="flex items-center gap-2">
                        <span className={`shrink-0 rounded px-1.5 text-xs font-semibold ${q.banca ? (ehAlvo?.(q.banca) ? "bg-tinta text-superficie" : "bg-realce") : "bg-realce text-apagado"}`}>{q.banca ?? (q.bancaProvavel ? `${q.bancaProvavel}?` : "Sem banca")}</span>
                        {q.ano && <span className="num shrink-0 text-xs text-apagado">{q.ano}</span>}
                        {!q.banca && q.bancaProvavel && <span className="shrink-0 text-[11px] text-apagado" title="Banca deduzida pela posição da questão no banco (acerta 97% das vezes)">provável{q.anoProvavel ? ` · ${q.anoProvavel}` : ""}</span>}
                        {ehOculta(q) && <span className="shrink-0 text-[11px] text-apagado">fora das bancas-alvo</span>}
                        <span className="min-w-0 flex-1 truncate text-tinta-2">{q.enunciado}</span>
                        {q.origem === "usuario" && <span className="text-xs text-apagado">sua</span>}
                        {q.revisada === 1 && <span className="text-xs text-acerto">corrigida</span>}
                        {!!q.sugerido && <span className="shrink-0 text-[11px] text-apagado" title="Tema escolhido pelo classificador automático (acerta cerca de 94%). Se estiver errado, abra a questão e tire do tema.">tema sugerido</span>}
                      </span>
                      {q.tags.length > 0 && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {q.tags.map((t) => <span key={t} className="rounded-full border border-linha px-2 text-[11px] text-apagado">{t}</span>)}
                        </span>
                      )}
                    </button>
                  ) : (
                  <button onClick={() => setAberta(q.id)} className="flex min-w-0 flex-1 gap-2 py-0.5 text-left">
                    <span className="shrink-0 text-xs font-semibold">{q.banca ?? (q.bancaProvavel ? `${q.bancaProvavel} (provável)` : "—")}{q.ano ? ` ${q.ano}` : ""}</span>
                    <span className="min-w-0 flex-1 truncate text-tinta-2">{q.enunciado}</span>
                    {q.origem === "usuario" && <span className="text-xs text-apagado">sua</span>}
                    {q.revisada === 1 && <span className="text-xs text-acerto">corrigida</span>}
                  </button>
                  )}
                </div>
              )}
          </li>
        ))}
      </ul>
      {visiveis.length > limite && <Botao variante="fantasma" className="mt-1" onClick={() => setLimite(limite + 50)}>Mostrar mais {Math.min(50, visiveis.length - limite)}</Botao>}
    </div>
  );
}

/** Questão aberta para conferir e corrigir. */
export function EditorQuestao({ banco, id, especialidade, topico, aoFechar }: { banco: Db; id: number; especialidade?: string; topico?: string; aoFechar: () => void }) {
  const { erro, rodar } = useAcao();
  const [q, setQ] = useState<Questao | null>(null);
  const [form, setForm] = useState<{ enunciado: string; alternativas: { letra: string; texto: string }[]; gabarito: string | null; banca: string; ano: string } | null>(null);
  const [mover, setMover] = useState<{ especialidade: string; topico: string }[]>([]);
  const figuras = useFiguras(banco, id);
  useEffect(() => {
    void bq.obterQuestao(banco, id).then((x) => {
      setQ(x);
      if (x) setForm({ enunciado: x.enunciado, alternativas: ["A", "B", "C", "D", "E"].map((l) => ({ letra: l, texto: x.alternativas.find((a) => a.letra === l)?.texto ?? "" })), gabarito: x.gabarito, banca: x.banca ?? "", ano: x.ano ? String(x.ano) : "" });
    });
  }, [banco, id]);
  if (!q || !form) return <p className="px-2 text-xs text-apagado">Abrindo…</p>;
  return (
    <div className="space-y-2 rounded-lg border border-linha bg-superficie p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Campo className="w-32" placeholder="Banca" value={form.banca} onChange={(e) => setForm({ ...form, banca: e.target.value })} />
        <Campo className="w-20" placeholder="Ano" value={form.ano} onChange={(e) => setForm({ ...form, ano: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
        <span className="text-xs text-apagado">{q.topicos.join(" · ")}</span>
      </div>
      <textarea value={form.enunciado} rows={5} onChange={(e) => setForm({ ...form, enunciado: e.target.value })}
        className="w-full rounded-lg border border-borda-campo bg-superficie p-2 outline-none focus:border-tinta" />
      <Figuras figuras={figuras} compacto />
      {form.alternativas.filter((a) => a.texto.trim()).map((a) => (
        <div key={a.letra} className="flex items-center gap-2">
          <button title="Marcar como gabarito" onClick={() => setForm({ ...form, gabarito: a.letra })}
            className={`h-7 w-7 shrink-0 rounded-full text-xs font-semibold ${form.gabarito === a.letra ? "bg-acerto text-white" : "border border-borda-campo"}`}>{a.letra}</button>
          <p className="flex-1 rounded-lg bg-fundo/60 px-3 py-1.5 text-tinta-2">{a.texto}</p>
        </div>
      ))}
      <ComentarioDaQuestao questao={q} figuras={figuras} />
      <Erro mensagem={erro} />
      <div className="flex flex-wrap items-center gap-2">
        <Botao onClick={() => rodar(async () => {
          await bq.editarQuestao(banco, id, { enunciado: form.enunciado, alternativas: q.alternativas, gabarito: form.gabarito, banca: form.banca.trim() || null, ano: form.ano ? Number(form.ano) : null });
          aoFechar();
        })}>Salvar correção</Botao>
        {especialidade && topico && <Botao variante="secundario" onClick={() => rodar(async () => { await bq.tirarDoTema(banco, id, especialidade, topico); aoFechar(); })}>Tirar deste tema</Botao>}
        <Botao variante="fantasma" onClick={aoFechar}>Fechar</Botao>
      </div>
      <div className="border-t border-linha-suave pt-2">
        <p className="lbl mb-1">Pôr também em outro tema</p>
        <BuscaTema temas={mover} setTemas={(t) => {
          const novo = t.find((x) => x.topico && !mover.includes(x));
          setMover(t);
          if (novo) void rodar(async () => { await bq.colocarNoTema(banco, id, novo.especialidade, novo.topico); setQ((await bq.obterQuestao(banco, id))); });
        }} />
      </div>
    </div>
  );
}

/** Comentário da questão no editor (aberto; dá para recolher), com a fonte. */
function ComentarioDaQuestao({ questao, figuras }: { questao: Questao; figuras: ReturnType<typeof useFiguras> }) {
  const n = questao.comentarios?.length ?? 0;
  if (!n) return <p className="border-t border-linha-suave pt-2 text-xs text-apagado">Esta questão ainda não tem comentário no banco.</p>;
  return (
    <details className="group border-t border-linha-suave pt-2" open>
      <summary className="cursor-pointer select-none text-xs font-medium text-tinta-2 hover:text-tinta">
        <span className="group-open:hidden">Mostrar comentário e fonte</span><span className="hidden group-open:inline">Esconder comentário</span>
      </summary>
      <div className="mt-2 rounded-lg border border-linha-suave bg-fundo/40 px-4 py-3">
        <Figuras figuras={figuras} local="comentario" compacto />
        <CorpoDoComentario comentarios={questao.comentarios!} compacto />
      </div>
    </details>
  );
}
