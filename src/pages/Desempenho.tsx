import { useEffect, useMemo, useState, type ReactNode } from "react";
import * as dp from "../db/desempenho";
import * as bq from "../db/questoes";
import * as mt from "../db/materias";
import { normalizar } from "../db/repo";
import { useAcao, useBanco, useBancoQuestoes, useEscopo } from "../contexto";
import { Botao, Campo, Erro } from "../components/ui";
import { pct, useDesempenho } from "../components/Desempenho";

const disparar = (nome: string, detalhe?: unknown) => window.dispatchEvent(new CustomEvent(nome, { detail: detalhe }));
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const corDoAcerto = (p: number) => (p < 50 ? "bg-acento" : p < 75 ? "bg-tinta-2" : "bg-acerto");

function Barra({ valor, cor = "bg-tinta" }: { valor: number; cor?: string }) {
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-realce"><div className={`h-full rounded-full ${cor}`} style={{ width: `${Math.max(0, Math.min(100, valor))}%` }} /></div>;
}

function Cartao({ titulo, acao, children, className = "" }: { titulo: ReactNode; acao?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-linha bg-superficie p-5 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2"><p className="lbl">{titulo}</p>{acao}</div>
      {children}
    </section>
  );
}

function Indicador({ rotulo, valor, detalhe }: { rotulo: string; valor: ReactNode; detalhe?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-linha bg-superficie p-4">
      <p className="lbl">{rotulo}</p>
      <p className="num mt-2 text-[28px] font-semibold leading-none">{valor}</p>
      {detalhe && <p className="mt-1.5 text-xs text-apagado">{detalhe}</p>}
    </div>
  );
}

const Variacao = ({ v }: { v: number | null }) => (v === null || v === 0 ? null
  : <span className={v > 0 ? "text-acerto" : "text-acento-texto"}>{v > 0 ? "▲" : "▼"} {Math.abs(v)} pts</span>);

/** Barras dos últimos 30 dias (uma série; o número de cada dia aparece ao passar o mouse). */
function Atividade({ dias, campo, rotulo, detalhe }: { dias: dp.Dia[]; campo: "questoes" | "cards"; rotulo: string; detalhe: (d: dp.Dia) => string }) {
  const max = Math.max(1, ...dias.map((d) => d[campo]));
  const total = dias.reduce((s, d) => s + d[campo], 0);
  const fmt = (dia: string) => { const [, m, d] = dia.split("-"); return `${d}/${m}`; };
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between text-xs"><span className="font-medium text-tinta-2">{rotulo}</span><span className="num text-apagado">{total} em 30 dias · máx. {max === 1 && !total ? 0 : max}/dia</span></div>
      <div className="flex h-16 items-end gap-[2px] border-b border-linha" role="img" aria-label={`${rotulo}: ${total} nos últimos 30 dias`}>
        {dias.map((d) => (
          <div key={d.dia} className="group relative flex h-full flex-1 items-end" title={`${fmt(d.dia)}: ${detalhe(d)}`}>
            <div className={`w-full rounded-t-[3px] ${d[campo] ? "bg-tinta-2 group-hover:bg-tinta" : ""}`} style={{ height: d[campo] ? `${Math.max(6, (d[campo] / max) * 100)}%` : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-apagado"><span>{fmt(dias[0].dia)}</span><span>hoje</span></div>
    </div>
  );
}

function ListaTemas({ titulo, dica, temas, marcados, alternar, vazio, limite = 8 }: { titulo: string; dica: string; temas: dp.TemaDesempenho[]; marcados: Set<string>; alternar: (c: string) => void; vazio: string; limite?: number }) {
  const [todos, setTodos] = useState(false);
  const lista = todos ? temas : temas.slice(0, limite);
  return (
    <Cartao titulo={<>{titulo} <span className="num">· {temas.length}</span></>}>
      <p className="-mt-2 mb-3 text-xs text-apagado">{dica}</p>
      {!temas.length ? <p className="text-sm text-apagado">{vazio}</p> : (
        <ul className="flex flex-col gap-3">
          {lista.map((t) => {
            const p = t.taxa === null ? null : Math.round(t.taxa * 100);
            return (
              <li key={t.caminho} className="flex gap-2.5">
                <input type="checkbox" className="mt-1 accent-[var(--color-acento)]" checked={marcados.has(t.caminho)} onChange={() => alternar(t.caminho)} aria-label={`Incluir ${t.topico} no reforço`} />
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-baseline justify-between gap-2">
                    <button className="truncate text-left hover:underline" title="Praticar este tema" onClick={() => disparar("praticar", [{ especialidade: t.especialidade, topico: t.topico }])}>
                      <span className="font-medium">{t.topico || t.especialidade}</span> <span className="text-xs text-apagado">{t.especialidade}</span>
                    </button>
                    <span className="num shrink-0 text-xs text-apagado">
                      {t.feitas ? `${t.acertos}/${t.feitas}` : t.cards.revisoes ? `${t.cards.revisoes} cards` : "—"}
                      {p !== null && <> · <span className="font-semibold text-tinta">{p}%</span></>}
                    </span>
                  </div>
                  {p !== null && <Barra valor={p} cor={corDoAcerto(p)} />}
                  <div className="mt-1 flex gap-3 text-[11px] text-apagado">
                    {t.tendencia !== null && <Variacao v={t.tendencia} />}
                    {t.cards.revisoes > 0 && t.feitas > 0 && <span>cards: {pct(t.cards.lembrou, t.cards.revisoes)}% lembrados</span>}
                    {t.erradas.length > 0 && <span>{plural(t.erradas.length, "erro a refazer", "erros a refazer")}</span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {temas.length > limite && <button className="mt-3 text-xs font-medium text-tinta-2 hover:underline" onClick={() => setTodos(!todos)}>{todos ? "Mostrar menos" : `Ver todos (${temas.length})`}</button>}
    </Cartao>
  );
}

/** Monitor de desempenho: no semestre, só os temas das matérias; no treino, o global da residência. */
export function PaginaDesempenho() {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const escopo = useEscopo();
  const [versao, setVersao] = useState(0);
  const dados = useDesempenho(versao);
  const { erro, setErro, rodar } = useAcao();
  const [marcados, setMarcados] = useState<Set<string> | null>(null);
  const [totalTexto, setTotalTexto] = useState("20");
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const r = dados?.relatorio;
  // Começa marcando os fracos e os primeiros "a melhorar" (até 8 temas).
  useEffect(() => {
    if (r && marcados === null) setMarcados(new Set([...r.fracos, ...r.melhorar].slice(0, 8).map((t) => t.caminho)));
  }, [r, marcados]);
  const alternar = (c: string) => setMarcados((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const escolhidos = useMemo(() => (r && marcados ? r.temas.filter((t) => marcados.has(t.caminho)) : []), [r, marcados]);
  const erros = escolhidos.reduce((s, t) => s + t.erradas.length, 0);

  if (!dados || !r) return <p className="mt-24 text-center text-apagado">Calculando o desempenho…</p>;
  const semestre = dados.materias !== null;
  const acertoSemana = r.semana.feitas ? pct(r.semana.acertos, r.semana.feitas) : null;
  const delta = acertoSemana !== null && r.semanaAnterior.feitas ? acertoSemana - pct(r.semanaAnterior.acertos, r.semanaAnterior.feitas) : null;
  const porMateria = dados.materias?.map((m) => {
    const alvo = new Set(m.caminhos.map(normalizar));
    const ts = r.temas.filter((t) => alvo.has(normalizar(t.caminho)));
    // Uma questão com dois temas da mesma matéria conta uma vez só.
    const refs = new Map<string, boolean>();
    for (const t of dados.historico.tentativas) if (t.caminhos.some((c) => alvo.has(normalizar(c)))) refs.set(`${t.ref}|${t.quando.getTime()}`, t.acertou);
    const feitas = refs.size, acertos = [...refs.values()].filter(Boolean).length;
    return { nome: m.nome, feitas, acertos, fracos: ts.filter((t) => t.classe === "fraco").length };
  }) ?? [];
  const linhas = semestre ? porMateria : r.areas.map((a) => ({ nome: a.nome, feitas: a.feitas, acertos: a.acertos, fracos: r.fracos.filter((t) => t.especialidade === a.nome).length }));

  const comecarSerie = () => rodar(async () => {
    if (!banco) throw new Error("Instale o banco de questões (em Questões) para montar a série.");
    if (!escolhidos.length) throw new Error("Marque pelo menos um tema.");
    const n = Math.max(1, Math.min(200, Number(totalTexto) || 20));
    const topicos = escolhidos.map((t) => ({ especialidade: t.especialidade, topico: t.topico }));
    const cands = await mt.soAsDoEstudo(db, await bq.listarCandidatas(banco, { topicos }), escopo);
    const ultimaVez = new Map(dados.historico.tentativas.map((t) => [t.ref, t.quando]));
    const serie = dp.montarSerie(cands, new Map(escolhidos.map((t) => [t.caminho, dp.pesoDoTema(t)])), n, {
      erradas: new Set(escolhidos.flatMap((t) => t.erradas)), ultimaVez,
    });
    if (!serie.length) throw new Error("Esses temas ainda não têm questões no banco.");
    disparar("praticar-serie", { nome: "Reforço dos pontos fracos", questoes: serie.map((c) => ({ ...c, jaFeita: ultimaVez.has(c.ref) })) });
  });

  const gerarCards = () => rodar(async () => {
    if (!banco) throw new Error("Instale o banco de questões para gerar cards dos erros.");
    setOcupado(true); setAviso(null);
    try {
      const resposta = new Map(dados.historico.tentativas.map((t) => [t.ref, t.resposta]));
      const g = await dp.gerarCardsDosErros(db, banco, escolhidos, resposta);
      setAviso(g.criados ? `${plural(g.criados, "card novo", "cards novos")} no baralho "Erros de questões", ligados aos temas.` : "Os erros desses temas já tinham virado cards.");
      setVersao((v) => v + 1);
    } finally { setOcupado(false); }
  });

  const revisar = () => rodar(async () => {
    if (!escolhidos.length) throw new Error("Marque pelo menos um tema.");
    const cards = await dp.cardsDosTemas(db, escolhidos.map((t) => t.caminho));
    if (!cards.length) { setErro(`Nenhum card ligado a esses temas ainda.${erros ? " Gere os cards dos erros primeiro." : ""}`); return; }
    disparar("revisar-foco", { nome: "Reforço dos pontos fracos", guids: [...new Set(cards.map((c) => c.guid))] });
  });

  return (
    <div className="mx-auto max-w-5xl p-8">
      <header className="mb-6">
        <p className="lbl">{semestre ? (dados.semestre ? `Semestre · ${dados.semestre}` : "Semestre") : "Residência · global"}</p>
        <h1 className="mt-1 text-[32px] font-semibold leading-tight tracking-tight">Desempenho</h1>
        <p className="mt-1 text-tinta-2">
          {semestre ? "Só os temas das matérias do semestre e os cards delas." : "Todas as questões e todos os cards, para a residência."}
          {!dados.temBanco && " Sem o banco de questões instalado, os temas das questões não aparecem."}
        </p>
      </header>

      <div className="grid grid-cols-4 gap-3">
        <Indicador rotulo="Dias seguidos" valor={<span className="text-acento-texto">{r.sequencia}</span>} detalhe={`${r.diasAtivos30} de 30 dias com estudo`} />
        <Indicador rotulo="Questões" valor={r.questoes.feitas.toLocaleString("pt-BR")} detalhe={<>{r.semana.feitas} nos últimos 7 dias</>} />
        <Indicador rotulo="Acerto" valor={r.questoes.feitas ? `${pct(r.questoes.acertos, r.questoes.feitas)}%` : "—"}
          detalhe={acertoSemana !== null ? <>semana: {acertoSemana}% <Variacao v={delta} /></> : "nenhuma questão na semana"} />
        <Indicador rotulo="Cards revisados" valor={r.cards.revisoes.toLocaleString("pt-BR")}
          detalhe={r.cards.revisoes ? `${pct(r.cards.lembrou, r.cards.revisoes)}% lembrados · ${r.cardsSemana} na semana` : "nenhuma revisão ainda"} />
      </div>

      <div className="mt-4 grid grid-cols-[1fr_320px] gap-4">
        <Cartao titulo="Últimos 30 dias">
          <div className="flex flex-col gap-5">
            <Atividade dias={r.porDia} campo="questoes" rotulo="Questões por dia" detalhe={(d) => (d.questoes ? `${d.questoes} questões, ${pct(d.acertos, d.questoes)}% de acerto` : "nenhuma questão")} />
            <Atividade dias={r.porDia} campo="cards" rotulo="Cards revisados por dia" detalhe={(d) => (d.cards ? `${d.cards} cards` : "nenhum card")} />
          </div>
        </Cartao>
        <Cartao titulo={semestre ? "Acerto por matéria" : "Acerto por área"}>
          {!linhas.length ? <p className="text-sm text-apagado">{semestre ? "Adicione matérias e temas ao semestre." : "Nenhuma questão feita ainda."}</p> : (
            <ul className="flex flex-col gap-3">
              {linhas.slice(0, 9).map((x) => {
                const p = pct(x.acertos, x.feitas);
                return (
                  <li key={x.nome}>
                    <div className="mb-1 flex justify-between gap-2 text-sm"><span className="truncate font-medium">{x.nome}</span>
                      <span className="num shrink-0 text-xs text-apagado">{x.feitas ? <>{x.acertos}/{x.feitas} · <span className="font-semibold text-tinta">{p}%</span></> : "sem questões"}</span></div>
                    {x.feitas > 0 && <Barra valor={p} cor={corDoAcerto(p)} />}
                  </li>
                );
              })}
            </ul>
          )}
        </Cartao>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-4">
        <ListaTemas titulo="Pontos fracos" dica="Menos de 50% de acerto." temas={r.fracos} marcados={marcados ?? new Set()} alternar={alternar}
          vazio={`Nenhum tema abaixo de 50%. Os temas aparecem depois de ${dp.MINIMO_QUESTOES} questões.`} />
        <ListaTemas titulo="A melhorar" dica="De 50% a 74%, ou fortes que caíram nas últimas duas semanas." temas={r.melhorar} marcados={marcados ?? new Set()} alternar={alternar} vazio="Nada aqui por enquanto." />
        <ListaTemas titulo="Pontos fortes" dica="75% ou mais de acerto." temas={r.fortes} marcados={marcados ?? new Set()} alternar={alternar} vazio="Continue fazendo questões para aparecerem aqui." />
      </div>

      {semestre && r.pouco.length > 0 && (
        <div className="mt-4">
          <ListaTemas titulo="Pouco treinados" dica={`Temas do semestre com menos de ${dp.MINIMO_QUESTOES} questões feitas.`} temas={r.pouco} marcados={marcados ?? new Set()} alternar={alternar} vazio="" limite={6} />
        </div>
      )}

      <section className="mt-4 rounded-2xl bg-grafite p-6 text-[#FAFAF8] [.escuro_&]:ring-1 [.escuro_&]:ring-linha">
        <p className="text-sm font-medium opacity-80">Plano de reforço</p>
        <p className="mt-1 text-[15px]">
          {escolhidos.length ? <>{plural(escolhidos.length, "tema marcado", "temas marcados")}{erros ? <> · {plural(erros, "questão errada", "questões erradas")} para refazer</> : null}.</> : "Marque os temas nas listas acima."}
        </p>
        <p className="mt-1 text-xs opacity-60">A série dá mais questões aos temas com pior acerto, começa pelas que você errou e depois traz questões ainda não feitas.</p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm"><Campo className="w-16 text-center !text-tinta" inputMode="numeric" value={totalTexto} onChange={(e) => setTotalTexto(e.target.value.replace(/\D/g, ""))} aria-label="Número de questões" /> questões</label>
          <button className="h-10 rounded-lg bg-acento px-4 font-medium text-white hover:brightness-110 disabled:opacity-40" disabled={!escolhidos.length || !banco} onClick={() => void comecarSerie()}>Começar série personalizada</button>
          <button className="h-10 rounded-lg border border-white/20 px-4 font-medium text-white hover:bg-white/10 disabled:opacity-40" disabled={!erros || !banco || ocupado} onClick={() => void gerarCards()}>{ocupado ? "Gerando…" : `Gerar cards dos erros${erros ? ` (${erros})` : ""}`}</button>
          <button className="h-10 rounded-lg border border-white/20 px-4 font-medium text-white hover:bg-white/10 disabled:opacity-40" disabled={!escolhidos.length} onClick={() => void revisar()}>Revisar cards desses temas</button>
        </div>
        {aviso && <p className="mt-3 text-sm text-[#BFE3CC]">{aviso}</p>}
        <div className="mt-3 [&_p]:bg-white/10 [&_p]:text-white"><Erro mensagem={erro} /></div>
      </section>
      <div className="mt-3 flex justify-end"><Botao variante="fantasma" onClick={() => setVersao((v) => v + 1)}>Recalcular</Botao></div>
    </div>
  );
}
