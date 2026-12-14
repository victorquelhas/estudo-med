import { useCallback, useEffect, useMemo, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import * as repo from "../db/repo";
import * as bq from "../db/questoes";
import * as fc from "../db/flashcards";
import * as mt from "../db/materias";
import type { Questao } from "../db/questoes";
import { abrirPdf, lerImagemBanco, salvarArquivo } from "../db/tauri";
import { imagensDaQuestao, mimeDosBytes } from "./imagens";
import { dataUrl, documentoDoSimulado, gerarPdf, type ItemPdf } from "./pdf";
import type { Db } from "../db/tipos";
import { Figuras, useFiguras } from "./Figuras";
import { useBanco } from "../contexto";
import { Botao } from "../components/ui";
import { BaseadaEm, Comentarios, ReportarErro, SeloInedita } from "./Ineditas";
import { AvisoGabarito, SeloAviso } from "./AvisoGabarito";
import { MarcadorFrequencia, useFrequencia } from "./Frequencia";
import type { Cand } from "../db/materias";

export type Modo = "tema" | "area" | "tudo" | "simulado";
export type Origem = { propria: number; irmas: number; outras: number; ineditas?: { trocadas: number; pedidas: number } };
type Resposta = { questao: Questao; especialidade: string; resposta: string | null; acertou: boolean };

/** Card do erro já ligado ao tema da questão (assim ele entra nas matérias que têm esse tema). */
const cardDoErro = async (db: Db, e: fc.ErroDeQuestao) => fc.criarCardDoErro(db, e, await mt.topicoPorCaminho(db, e.caminho));

/** Sessão de questões: uma por vez, trilha de acertos, cronômetro no simulado e o resultado no fim. */
export function Sessao({ banco, modo, questoes, porOrigem, segundos, aoSair }: { banco: Db; modo: Modo; questoes: Cand[]; porOrigem: Origem; segundos: number | null; aoSair: () => void }) {
  const db = useBanco();
  const [i, setI] = useState(0);
  const [q, setQ] = useState<Questao | null>(null);
  const [escolha, setEscolha] = useState<string | null>(null);
  const [respostas, setRespostas] = useState<Resposta[]>([]);
  const simulado = modo === "simulado";
  const fim = i >= questoes.length;
  const atual = questoes[i];
  const [restante, setRestante] = useState(segundos);
  const figuras = useFiguras(banco, fim ? null : atual.id);
  const freq = useFrequencia(banco);
  const [esgotou, setEsgotou] = useState(false);

  useEffect(() => {
    if (segundos === null || fim) return;
    const inicio = Date.now();
    const t = setInterval(() => {
      const r = Math.max(0, segundos - Math.floor((Date.now() - inicio) / 1000));
      setRestante(r);
      if (r === 0) { setEsgotou(true); setI(questoes.length); }
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segundos]);

  useEffect(() => {
    if (fim) return;
    setQ(null); setEscolha(null);
    void bq.obterQuestao(banco, atual.id).then(setQ);
  }, [banco, atual, fim]);

  const [cardsAuto, setCardsAuto] = useState(false);
  const [cardCriado, setCardCriado] = useState<boolean | null>(null);
  useEffect(() => { void repo.obterAjustes(db).then((a) => setCardsAuto(a.cardsDosErros)); }, [db]);
  const erroDe = (x: Questao, resp: string | null, caminho: string): fc.ErroDeQuestao =>
    ({ ref: x.ref, enunciado: x.enunciado, banca: x.banca, ano: x.ano, alternativas: x.alternativas, gabarito: x.gabarito, resposta: resp, caminho: x.topicos[0] ?? caminho, comentarios: x.comentarios });

  const responder = async (letra: string | null) => {
    if (!q || escolha !== null) return;
    const acertou = !!letra && letra === q.gabarito;
    setCardCriado(null);
    await bq.registrarTentativa(db, { ref: q.ref, banca: q.banca, especialidade: atual.especialidade, resposta: letra, acertou, modo, comGabarito: !!q.gabarito });
    if (!acertou && q.gabarito && cardsAuto && !simulado) { await cardDoErro(db, erroDe(q, letra, atual.caminho)); setCardCriado(true); }
    setRespostas((r) => [...r, { questao: q, especialidade: atual.especialidade, resposta: letra, acertou }]);
    setEscolha(letra ?? "");
    if (simulado) setI(i + 1);
  };

  const acertos = respostas.filter((r) => r.acertou).length;
  if (fim) return <Resultado banco={banco} questoes={questoes} simulado={simulado} cardsAuto={cardsAuto && simulado} respostas={respostas} total={questoes.length} esgotou={esgotou} porOrigem={porOrigem} aoSair={aoSair} />;
  const revelar = !simulado && escolha !== null;

  return (
    <div className="mx-auto max-w-6xl p-8">
      <header className="mb-3 flex flex-wrap items-center gap-3">
        <Botao variante="fantasma" onClick={aoSair}>← Sair</Botao>
        <div className="flex-1">
          <p className="lbl">{simulado ? "Simulado" : "Sessão de questões"}</p>
          <h1 className="text-2xl font-semibold tracking-tight">Questão <span className="num">{i + 1}</span> <span className="font-normal text-apagado">de {questoes.length}</span></h1>
        </div>
        {restante !== null && <span className={`num rounded-full px-3 py-1 text-sm font-semibold ${restante < 300 ? "bg-acento/15 text-acento-texto" : "bg-linha-suave"}`}>{relogio(restante)}</span>}
        {simulado && <Botao variante="secundario" onClick={() => setI(questoes.length)}>Encerrar</Botao>}
      </header>
      <Trilha total={questoes.length} respostas={respostas} atual={i} simulado={simulado} />
      <div className="mt-6 grid grid-cols-[1fr_260px] items-start gap-6">
      {!q ? <p className="text-apagado">Carregando…</p> : (
        <article className="rounded-xl border border-linha bg-superficie p-6">
          <header className="mb-4 flex flex-wrap items-center gap-2">
            {bq.ehInedita(q) ? <SeloInedita /> : (
            <span className={`rounded-full px-3 py-1 text-sm font-semibold ${q.banca ? "bg-tinta text-superficie" : "bg-linha-suave text-apagado"}`}>
              {q.banca ?? (q.bancaProvavel ? `${q.bancaProvavel.banca} (provável)` : "Banca não informada")}{q.ano ? ` · ${q.ano}` : q.bancaProvavel ? ` · ${q.bancaProvavel.ano}` : ""}
            </span>)}
            {(q.topicos.length ? q.topicos : [atual.caminho]).map((t) => <span key={t} className="text-xs text-apagado">{t}</span>)}
            {q.temaSugerido && <span className="text-[11px] text-apagado" title="Tema escolhido pelo classificador automático (acerta cerca de 94%)">(tema sugerido)</span>}
            {q.aviso && <SeloAviso aviso={q.aviso} pequeno />}
            <MarcadorFrequencia f={(q.topicos.length ? q.topicos : [atual.caminho]).map(freq).filter((f) => f !== null).sort((a, b) => b.peso - a.peso)[0] ?? null} />
          </header>
          <p className="whitespace-pre-line leading-relaxed">{q.enunciado}</p>
          <Figuras figuras={figuras} />
          {q.tem_imagem === 1 && figuras !== null && figuras.length === 0 && <p className="mt-3 rounded-lg bg-linha-suave px-3 py-2 text-xs text-apagado">Esta questão tem imagem, que ainda não está no seu banco de questões.</p>}
          {q.tipo === "discursiva" || q.alternativas.length === 0 ? (
            <div className="mt-5 flex gap-2">
              <Botao variante="secundario" onClick={() => responder(null)}>Ver gabarito</Botao>
            </div>
          ) : (
            <ol className="mt-5 space-y-2">
              {q.alternativas.map((a) => {
                const certa = revelar && a.letra === q.gabarito;
                const errada = revelar && a.letra === escolha && a.letra !== q.gabarito;
                return (
                  <li key={a.letra}>
                    <button disabled={escolha !== null} onClick={() => responder(a.letra)}
                      className={`flex w-full gap-3 rounded-lg border px-4 py-3 text-left ${certa ? "border-acerto bg-acerto/10" : errada ? "border-acento-texto bg-acento/10" : "border-linha hover:bg-realce disabled:hover:bg-transparent"}`}>
                      <span className="font-semibold">{a.letra}</span><span>{a.texto}<Figuras figuras={figuras} local={a.letra} compacto /></span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          {q.aviso && <AvisoGabarito key={q.id} aviso={q.aviso} questaoRef={q.ref} detalhes={revelar} />}
          {revelar && <Figuras figuras={figuras} local="comentario" />}
          {revelar && <Comentarios textos={q.comentarios} />}
          {revelar && bq.ehInedita(q) && <BaseadaEm banco={banco} questaoId={q.id} />}
          {bq.ehInedita(q) && <div className="mt-3"><ReportarErro key={q.id} questaoRef={q.ref} /></div>}
          {revelar && (
            <div className="mt-5 flex items-center justify-between">
              <p className={`text-sm font-semibold ${q.gabarito && escolha === q.gabarito ? "text-acerto" : "text-acento-texto"}`}>
                {q.gabarito ? (escolha === q.gabarito ? "Acertou." : `Gabarito: ${q.gabarito}.`) : "Sem gabarito no banco (anulada ou discursiva)."}
              </p>
              <div className="flex items-center gap-2">
                {q.gabarito && escolha !== q.gabarito && (cardCriado
                  ? <span className="text-xs text-apagado">Card criado em "Erros de questões"</span>
                  : <Botao variante="secundario" onClick={async () => { await cardDoErro(db, erroDe(q, escolha, atual.caminho)); setCardCriado(true); }}>Criar flashcard</Botao>)}
                <Botao onClick={() => setI(i + 1)}>{i + 1 < questoes.length ? "Próxima" : "Ver resultado"}</Botao>
              </div>
            </div>
          )}
        </article>
      )}
      <aside className="flex flex-col gap-4">
        <div className="rounded-xl border border-linha bg-superficie p-5">
          <p className="lbl mb-3">Esta sessão</p>
          {simulado ? (
            <div className="grid grid-cols-2 gap-2">
              <div><div className="num text-[22px] font-semibold">{respostas.length}</div><div className="text-xs text-apagado">respondidas</div></div>
              <div><div className="num text-[22px] font-semibold">{questoes.length - respostas.length}</div><div className="text-xs text-apagado">faltam</div></div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <div><div className="num text-[22px] font-semibold">{acertos}</div><div className="text-xs text-apagado">acertos</div></div>
              <div><div className="num text-[22px] font-semibold">{respostas.length - acertos}</div><div className="text-xs text-apagado">erros</div></div>
              <div><div className="num text-[22px] font-semibold">{respostas.length ? `${Math.round((acertos / respostas.length) * 100)}%` : "—"}</div><div className="text-xs text-apagado">acerto</div></div>
            </div>
          )}
          <div className="mt-3 border-t border-linha-suave pt-3 text-[13px] text-tinta-2">
            {simulado ? "No simulado o gabarito só aparece no fim." : "Os erros podem virar flashcards na hora, no baralho \"Erros de questões\"."}
          </div>
          <label className="mt-2 flex items-center justify-between gap-2 text-[13px]">
            {simulado ? "Gerar cards dos erros no fim" : "Gerar cards dos erros"}
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-tinta)]" checked={cardsAuto}
              onChange={(e) => { setCardsAuto(e.target.checked); void repo.salvarAjustes(db, { cardsDosErros: e.target.checked }); }} />
          </label>
        </div>
      </aside>
      </div>
    </div>
  );
}

/** Uma barrinha por questão: preta = acerto, laranja-escuro = erro, laranja = atual, cinza = por vir. No simulado não revela acertos. */
function Trilha({ total, respostas, atual, simulado }: { total: number; respostas: Resposta[]; atual: number; simulado: boolean }) {
  const cor = (k: number) => {
    if (k < respostas.length) return simulado ? "bg-tinta-2" : respostas[k].acertou ? "bg-tinta" : "bg-acento-texto";
    if (k === atual) return "bg-acento";
    return "bg-linha";
  };
  const acertos = respostas.filter((r) => r.acertou).length;
  return (
    <div className="flex gap-[3px]" role="img" aria-label={simulado ? `${respostas.length} de ${total} respondidas` : `${acertos} acertos e ${respostas.length - acertos} erros em ${respostas.length} respondidas, de ${total}`}>
      {Array.from({ length: total }, (_, k) => <div key={k} className={`h-1 min-w-[2px] flex-1 rounded-sm ${cor(k)}`} />)}
    </div>
  );
}

const relogio = (s: number) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

function Resultado({ banco, questoes, simulado, cardsAuto, respostas, total, esgotou, porOrigem, aoSair }: { banco: Db; questoes: Cand[]; simulado: boolean; cardsAuto: boolean; respostas: Resposta[]; total: number; esgotou: boolean; porOrigem: Origem; aoSair: () => void }) {
  const db = useBanco();
  const acertos = respostas.filter((r) => r.acertou).length;
  const erradas = respostas.filter((r) => !r.acertou && r.questao.gabarito);
  const [cards, setCards] = useState<number | null>(null);
  const criarCards = useCallback(async () => {
    let n = 0;
    for (const r of erradas) if (await cardDoErro(db, { ref: r.questao.ref, enunciado: r.questao.enunciado, banca: r.questao.banca, ano: r.questao.ano, alternativas: r.questao.alternativas, gabarito: r.questao.gabarito, resposta: r.resposta, caminho: r.questao.topicos[0] ?? r.especialidade, comentarios: r.questao.comentarios })) n++;
    setCards(n);
  }, [db, erradas]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (cardsAuto && erradas.length) void criarCards(); }, []);
  const porEsp = useMemo(() => {
    const m = new Map<string, { feitas: number; acertos: number }>();
    for (const r of respostas) { const x = m.get(r.especialidade) ?? { feitas: 0, acertos: 0 }; x.feitas++; if (r.acertou) x.acertos++; m.set(r.especialidade, x); }
    return [...m.entries()].sort((a, b) => b[1].feitas - a[1].feitas);
  }, [respostas]);
  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="text-[32px] font-semibold tracking-tight">{esgotou ? "Tempo esgotado" : "Resultado"}</h1>
      <p className="num mt-1 text-lg">{acertos} de {respostas.length} ({respostas.length ? Math.round((acertos / respostas.length) * 100) : 0}%)</p>
      {respostas.length < total && <p className="text-sm text-apagado">{total - respostas.length} sem resposta.</p>}
      <p className="mt-1 text-xs text-apagado">
        Origem das questões: {porOrigem.propria} das provas-alvo, {porOrigem.irmas} de bancas irmãs, {porOrigem.outras} de outras bancas
        {porOrigem.ineditas?.pedidas ? <>. Depois, {porOrigem.ineditas.trocadas} delas foram trocadas por inéditas (IA) do mesmo tema{porOrigem.ineditas.trocadas < porOrigem.ineditas.pedidas ? ` (você pediu ${porOrigem.ineditas.pedidas}, mas não havia mais inéditas desses temas)` : ""}</> : null}.
      </p>
      {porEsp.length > 0 && <ul className="mt-5 space-y-1 rounded-xl border border-linha bg-superficie p-5 text-sm">
        {porEsp.map(([e, x]) => <li key={e} className="flex justify-between"><span>{e || "Sem especialidade"}</span><span className="num">{x.acertos}/{x.feitas}</span></li>)}
      </ul>}
      <ol className="mt-5 space-y-2">
        {respostas.map((r, k) => (
          <li key={k} className="rounded-lg border border-linha bg-superficie px-4 py-3 text-sm">
            <span className={`mr-2 font-semibold ${r.acertou ? "text-acerto" : "text-acento-texto"}`}>{r.acertou ? "✓" : "✗"}</span>
            {bq.ehInedita(r.questao) ? <SeloInedita pequeno /> : <span className="font-medium">{r.questao.banca ?? "Banca não informada"}{r.questao.ano ? ` · ${r.questao.ano}` : ""}</span>}
            <span className="text-apagado"> · sua resposta {r.resposta ?? "—"}, gabarito {r.questao.gabarito ?? "—"}</span>
            {r.questao.aviso && <> <SeloAviso aviso={r.questao.aviso} pequeno /></>}
            <p className="mt-1 line-clamp-2 text-apagado">{r.questao.enunciado}</p>
            {r.questao.aviso && <AvisoGabarito aviso={r.questao.aviso} questaoRef={r.questao.ref} detalhes />}
            {bq.ehInedita(r.questao) && <>
              <Comentarios textos={r.questao.comentarios} />
              <BaseadaEm banco={banco} questaoId={r.questao.id} />
              <div className="mt-2"><ReportarErro questaoRef={r.questao.ref} /></div>
            </>}
          </li>
        ))}
      </ol>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Botao onClick={aoSair}>Voltar</Botao>
        {simulado && <BotaoPdf banco={banco} questoes={questoes} respostas={respostas} porEsp={porEsp} />}
        {erradas.length > 0 && (cards === null
          ? <Botao variante="secundario" onClick={criarCards}>Criar flashcards dos {erradas.length} erros</Botao>
          : <span className="text-sm text-apagado">{cards} {cards === 1 ? "card criado" : "cards criados"} em "Erros de questões"{erradas.length - cards ? ` (${erradas.length - cards} já existiam)` : ""}.</span>)}
      </div>
    </div>
  );
}

/** Salva o simulado em PDF: questões, suas respostas, gabarito, comentários e figuras. */
function BotaoPdf({ banco, questoes, respostas, porEsp }: { banco: Db; questoes: Cand[]; respostas: Resposta[]; porEsp: [string, { feitas: number; acertos: number }][] }) {
  const [estado, setEstado] = useState<{ fase: "parado" | "gerando" } | { fase: "pronto"; caminho: string } | { fase: "erro"; msg: string }>({ fase: "parado" });
  const gerar = async () => {
    const hoje = new Date();
    const nome = `Simulado ${hoje.toLocaleDateString("pt-BR").replace(/\//g, "-")}.pdf`;
    const escolhido = await save({ defaultPath: nome, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (!escolhido) return;
    const destino = /\.pdf$/i.test(escolhido) ? escolhido : `${escolhido}.pdf`;
    setEstado({ fase: "gerando" });
    try {
      const porId = new Map(respostas.map((r) => [r.questao.id, r]));
      const itens: ItemPdf[] = [];
      for (const [k, c] of questoes.entries()) {
        const r = porId.get(c.id);
        const q = r?.questao ?? await bq.obterQuestao(banco, c.id);
        if (!q) continue;
        const figs = await imagensDaQuestao(banco, q.id, lerImagemBanco).catch(() => []);
        const base = bq.ehInedita(q) ? (await bq.sementesDaQuestao(banco, q.id)).map((s) => `${s.banca ?? "questão"}${s.ano ? ` ${s.ano}` : ""}`) : undefined;
        itens.push({ numero: k + 1, questao: q, resposta: r ? r.resposta : undefined, acertou: !!r?.acertou, baseadaEm: base,
          figuras: figs.filter((f) => /png|jpe?g/.test(mimeDosBytes(f.bytes, f.mime))).map((f) => ({ local: f.local, dataUrl: dataUrl(f.bytes, mimeDosBytes(f.bytes, f.mime)) })) });
      }
      const bytes = await gerarPdf(documentoDoSimulado(itens, { titulo: "Simulado", data: hoje, porEspecialidade: porEsp }));
      await salvarArquivo(destino, bytes);
      setEstado({ fase: "pronto", caminho: destino });
    } catch (e) {
      setEstado({ fase: "erro", msg: e instanceof Error ? e.message : String(e) });
    }
  };
  if (estado.fase === "pronto") return (
    <span className="flex items-center gap-2 text-sm text-apagado">PDF salvo.
      <Botao variante="secundario" onClick={() => void abrirPdf(estado.caminho)}>Abrir PDF</Botao>
    </span>
  );
  return (
    <>
      <Botao variante="acento" disabled={estado.fase === "gerando"} onClick={() => void gerar()}>{estado.fase === "gerando" ? "Gerando PDF…" : "Gerar PDF"}</Botao>
      {estado.fase === "erro" && <span className="text-sm text-acento-texto">Não consegui gerar o PDF: {estado.msg}</span>}
    </>
  );
}
