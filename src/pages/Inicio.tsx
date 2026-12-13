import { useEffect, useMemo, useState, type ReactNode } from "react";
import * as repo from "../db/repo";
import * as mt from "../db/materias";
import * as ini from "../db/inicio";
import { desempenho } from "../db/questoes";
import { filaDeRevisao } from "../db/flashcards";
import { aplicarFiltroOsler } from "../db/osler";
import type { Materia, Semestre, TopicoDaMateria } from "../db/tipos";
import { useBanco, useBancoQuestoes } from "../contexto";
import { ProximasAulas } from "../components/ProximasAulas";
import { WidgetDesempenho } from "../components/Desempenho";
import type { ProximaAula } from "../db/agenda";

const disparar = (nome: string, detalhe?: unknown) => window.dispatchEvent(new CustomEvent(nome, { detail: detalhe }));
const pct = (a: number, f: number) => (f ? Math.round((a / f) * 100) : 0);
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function dataDeHoje(): string {
  const t = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// ---------- Peças comuns ----------

function Cabecalho({ titulo, sub }: { titulo: string; sub?: ReactNode }) {
  return (
    <header className="mb-6">
      <p className="lbl">{dataDeHoje()}</p>
      <h1 className="mt-1 text-[32px] font-semibold leading-tight tracking-tight">{titulo}</h1>
      {sub && <p className="mt-1 text-tinta-2">{sub}</p>}
    </header>
  );
}

/** Anel de progresso da meta do dia. */
function Anel({ valor }: { valor: number }) {
  const r = 52, c = 2 * Math.PI * r;
  return (
    <div className="relative h-[132px] w-[132px] shrink-0">
      <svg viewBox="0 0 132 132" className="h-full w-full -rotate-90">
        <circle cx="66" cy="66" r={r} fill="none" stroke="currentColor" strokeOpacity={0.14} strokeWidth="10" />
        <circle cx="66" cy="66" r={r} fill="none" stroke="var(--color-acento)" strokeWidth="10" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, valor))} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="num text-[30px] font-semibold leading-none">{Math.round(Math.min(1, valor) * 100)}%</span>
        <span className="mt-1 text-[10px] tracking-[.12em] opacity-60">META DE HOJE</span>
      </div>
    </div>
  );
}

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: ReactNode; detalhe?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] uppercase tracking-[.08em] opacity-60">{rotulo}</span>
      <span className="num text-[26px] font-semibold leading-none">{valor}</span>
      {detalhe && <span className="text-xs opacity-60">{detalhe}</span>}
    </div>
  );
}

function PainelHoje({ titulo, meta, numeros, botoes }: { titulo: string; meta: number; numeros: ReactNode; botoes: ReactNode }) {
  return (
    <section className="rounded-2xl bg-grafite p-6 text-[#FAFAF8] [.escuro_&]:ring-1 [.escuro_&]:ring-linha">
      <p className="mb-4 text-sm font-medium opacity-80">{titulo}</p>
      <div className="flex items-center gap-8">
        <Anel valor={meta} />
        <div className="grid flex-1 grid-cols-3 gap-6">{numeros}</div>
      </div>
      <div className="mt-6 flex gap-2">{botoes}</div>
    </section>
  );
}

function BotaoEscuro({ acento, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { acento?: boolean }) {
  return <button {...p} className={`h-10 rounded-lg px-4 font-medium disabled:opacity-40 ${acento ? "bg-acento text-white hover:brightness-110" : "border border-white/20 text-white hover:bg-white/10"}`} />;
}

function Cartao({ titulo, acao, children, className = "" }: { titulo: string; acao?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-linha bg-superficie p-5 ${className}`}>
      <div className="mb-3 flex items-center justify-between"><p className="lbl">{titulo}</p>{acao}</div>
      {children}
    </section>
  );
}

function Barra({ valor, cor = "bg-tinta" }: { valor: number; cor?: string }) {
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-realce"><div className={`h-full rounded-full ${cor}`} style={{ width: `${Math.max(0, Math.min(100, valor))}%` }} /></div>;
}

/** Cor da taxa de acerto: abaixo de 50% laranja, até 70% grafite, acima verde. */
const corDoAcerto = (p: number) => (p < 50 ? "bg-acento" : p < 70 ? "bg-tinta-2" : "bg-acerto");

function PontosFracos({ temas, banco, vazio }: { temas: ini.DesempenhoTema[] | null; banco: boolean; vazio: string }) {
  return (
    <Cartao titulo="Pontos fracos">
      {!banco ? <p className="text-sm text-apagado">Instale o banco de questões para ver o acerto por tema.</p>
        : temas === null ? <p className="text-sm text-apagado">Calculando…</p>
        : !temas.length ? <p className="text-sm text-apagado">{vazio}</p>
        : (
          <ul className="flex flex-col gap-3">
            {temas.map((t) => {
              const [esp, top] = t.caminho.split(" › ");
              const p = pct(t.acertos, t.feitas);
              return (
                <li key={t.caminho}>
                  <button className="group w-full text-left" title="Praticar este tema" onClick={() => disparar("praticar", [{ especialidade: esp, topico: top }])}>
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <span className="truncate"><span className="font-medium group-hover:underline">{top}</span> <span className="text-xs text-apagado">{esp}</span></span>
                      <span className="num shrink-0 text-xs text-apagado">{t.acertos}/{t.feitas} · <span className="font-semibold text-tinta">{p}%</span></span>
                    </div>
                    <Barra valor={p} cor={corDoAcerto(p)} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </Cartao>
  );
}

// ---------- Início do semestre ----------

interface ResumoMateria { materia: Materia; temas: TopicoDaMateria[]; comAula: number; cardsHoje: number }

export function InicioSemestre({ ir }: { ir: (pagina: "semestres" | "materiais" | "desempenho", materia?: number) => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const [semestre, setSemestre] = useState<Semestre | null | undefined>(undefined);
  const [nome, setNome] = useState("");
  const [meta, setMeta] = useState(20);
  const [materias, setMaterias] = useState<ResumoMateria[]>([]);
  const [cardsPendentes, setCardsPendentes] = useState(0);
  const [feito, setFeito] = useState({ questoes: 0, acertos: 0, cards: 0 });
  const [temas, setTemas] = useState<ini.DesempenhoTema[] | null>(null);

  useEffect(() => {
    void (async () => {
      const a = await repo.obterAjustes(db);
      setNome(a.nome.trim()); setMeta(a.metaQuestoes);
      setFeito(await ini.feitoHoje(db));
      const s = await repo.obterSemestreAtual(db);
      setSemestre(s);
      if (!s) return;
      const hoje = repo.dataLocal(new Date());
      const lista: ResumoMateria[] = [];
      const guids = new Set<string>();
      for (const m of await repo.listarMaterias(db, s.id)) {
        const ts = await repo.listarTopicosDaMateria(db, m.id);
        const cards = await mt.cardsDaMateria(db, m.id);
        cards.forEach((c) => guids.add(c.guid));
        const fila = cards.length ? await filaDeRevisao(db, null, new Date(), a.novosPorDia, [...new Set(cards.map((c) => c.guid))]) : [];
        lista.push({ materia: m, temas: ts, comAula: ts.filter((t) => t.data_aula && t.data_aula <= hoje).length, cardsHoje: fila.length });
      }
      setMaterias(lista);
      setCardsPendentes(guids.size ? (await filaDeRevisao(db, null, new Date(), a.novosPorDia, [...guids])).length : 0);
    })();
  }, [db]);

  useEffect(() => { if (banco) void ini.desempenhoPorTema(db, banco).then(setTemas); }, [db, banco]);

  const [aulasSemana, setAulasSemana] = useState<number | null>(null);
  const listaMaterias = useMemo(() => materias.map((m) => ({ id: m.materia.id, nome: m.materia.nome })), [materias]);
  // Datas de aula do plano de ensino (só o dia, sem hora) nos próximos 7 dias.
  const aulasDoPlano = useMemo<ProximaAula[]>(() => {
    const hj = repo.dataLocal(new Date());
    const fim = repo.dataLocal(new Date(Date.now() + 7 * 86400000));
    return materias.flatMap((m) => m.temas.filter((t) => t.data_aula && t.data_aula >= hj && t.data_aula <= fim).map((t) => {
      const [a, me, d] = t.data_aula!.split("-").map(Number);
      return { quando: new Date(a, me - 1, d), temHora: false, fim: null, titulo: t.nome, materia: m.materia.nome, local: null, origem: "plano" as const };
    }));
  }, [materias]);
  if (semestre === undefined) return null;
  const titulo = `Bom estudo${nome ? `, ${nome}` : ""}.`;
  if (!semestre) {
    return (
      <div className="mx-auto max-w-5xl p-8">
        <Cabecalho titulo={titulo} />
        <Cartao titulo="Comece pelo semestre">
          <p className="mb-4 text-tinta-2">Crie o semestre e as matérias para o Início mostrar o plano do dia, as próximas aulas e o acerto por matéria.</p>
          <button className="h-10 rounded-lg bg-tinta px-4 font-medium text-superficie" onClick={() => ir("semestres")}>Criar semestre</button>
        </Cartao>
      </div>
    );
  }

  const ids = materias.map((m) => m.materia.id);
  const todosOsTemas = materias.flatMap((m) => m.temas.map((t) => t.caminho));
  const fracos = temas && ini.pontosFracos(temas, { caminhos: todosOsTemas });
  const alvo = feito.cards + cardsPendentes + meta;
  const progresso = alvo ? (feito.cards + Math.min(feito.questoes, meta)) / alvo : 1;
  const hoje = repo.dataLocal(new Date());
  const daqui7 = repo.dataLocal(new Date(Date.now() + 7 * 86400000));
  const proximas = materias.flatMap((m) => m.temas.filter((t) => t.data_aula && t.data_aula >= hoje && t.data_aula <= daqui7).map((t) => ({ ...t, materia: m.materia.nome })))
    .sort((a, b) => a.data_aula!.localeCompare(b.data_aula!)).slice(0, 6);
  const doSemestre = { materiaId: ids[0] ?? 0, nome: semestre.nome, materiaIds: ids };

  return (
    <div className="mx-auto max-w-5xl p-8">
      <Cabecalho titulo={titulo} sub={<>{semestre.nome} · {plural(materias.length, "matéria", "matérias")}</>} />
      <div className="grid grid-cols-[1fr_320px] gap-4">
        <PainelHoje titulo="Plano de hoje" meta={progresso}
          numeros={<>
            <Numero rotulo="Cards para revisar" valor={cardsPendentes} detalhe={feito.cards ? `${plural(feito.cards, "revisado", "revisados")} hoje` : "dos temas do semestre"} />
            <Numero rotulo="Questões" valor={<>{feito.questoes}<span className="text-base opacity-50">/{meta}</span></>} detalhe={feito.questoes ? `${pct(feito.acertos, feito.questoes)}% de acerto` : "meta do dia"} />
            <Numero rotulo="Aulas na semana" valor={aulasSemana ?? proximas.length} detalhe="próximos 7 dias" />
          </>}
          botoes={<>
            <BotaoEscuro acento disabled={!ids.length} onClick={() => disparar(cardsPendentes ? "revisar-materia" : "praticar-materia", doSemestre)}>
              {cardsPendentes ? "Começar pelos cards" : "Começar pelas questões"}
            </BotaoEscuro>
            <BotaoEscuro disabled={!ids.length} onClick={() => disparar("praticar-materia", doSemestre)}>Só questões</BotaoEscuro>
          </>} />
        <ProximasAulas semestreId={semestre.id} materias={listaMaterias} plano={aulasDoPlano} aoContar={setAulasSemana} />
      </div>

      <div className="mt-4 grid grid-cols-[1fr_320px] gap-4">
        <section>
          <div className="mb-3 flex items-center justify-between">
            <p className="lbl">Matérias do semestre</p>
            <button className="text-xs font-medium text-tinta-2 hover:underline" onClick={() => ir("semestres")}>Organizar matérias</button>
          </div>
          {!materias.length ? <Cartao titulo="Sem matérias"><p className="text-sm text-apagado">Adicione as matérias do semestre na página Matérias.</p></Cartao> : (
            <div className="grid grid-cols-2 gap-3">
              {materias.map((m) => {
                const soma = temas ? ini.somarTemas(temas, m.temas.map((t) => t.caminho)) : null;
                const p = soma ? pct(soma.acertos, soma.feitas) : 0;
                return (
                  <article key={m.materia.id} className="flex flex-col rounded-2xl border border-linha bg-superficie p-4">
                    <button className="text-left" onClick={() => ir("semestres", m.materia.id)}>
                      <span className="block truncate text-[15px] font-semibold hover:underline">{m.materia.nome}</span>
                      <span className="block truncate text-xs text-apagado">{m.materia.especialidade_nome ?? "Sem especialidade"}</span>
                    </button>
                    <div className="mt-3 flex items-baseline justify-between text-xs text-apagado">
                      <span>Aulas dadas</span><span className="num">{m.comAula}/{m.temas.length}</span>
                    </div>
                    <div className="mt-1"><Barra valor={pct(m.comAula, m.temas.length)} /></div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <span><span className="block text-apagado">Acerto</span><span className="num text-sm font-semibold">{soma?.feitas ? `${p}%` : "—"}</span></span>
                      <span><span className="block text-apagado">Cards hoje</span><span className={`num text-sm font-semibold ${m.cardsHoje ? "text-acento-texto" : ""}`}>{m.cardsHoje}</span></span>
                    </div>
                    <div className="mt-3 flex gap-1.5 border-t border-linha-suave pt-3">
                      <button className="h-8 flex-1 rounded-lg border border-linha text-xs font-medium hover:bg-realce" onClick={() => disparar("praticar-materia", { materiaId: m.materia.id, nome: m.materia.nome })}>Praticar</button>
                      <button className="h-8 flex-1 rounded-lg border border-linha text-xs font-medium hover:bg-realce disabled:opacity-40" disabled={!m.cardsHoje}
                        onClick={() => disparar("revisar-materia", { materiaId: m.materia.id, nome: m.materia.nome })}>Revisar</button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
        <div className="flex flex-col gap-4">
          <WidgetDesempenho aoAbrir={() => ir("desempenho")} />
          <PontosFracos temas={fracos} banco={!!banco} vazio="Ainda sem erros suficientes nos temas do semestre. Faça questões das matérias para aparecerem aqui." />
          <Cartao titulo="Biblioteca">
            <p className="mb-3 text-sm text-apagado">Resumos, apostilas e links das matérias.</p>
            <button className="h-9 w-full rounded-lg border border-linha font-medium hover:bg-realce" onClick={() => ir("materiais")}>Abrir biblioteca</button>
          </Cartao>
        </div>
      </div>
    </div>
  );
}

// ---------- Início do treino ----------

export function InicioTreino({ ir }: { ir: (pagina: "questoes" | "flashcards" | "provas" | "desempenho") => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const [nome, setNome] = useState("");
  const [meta, setMeta] = useState(20);
  const [cardsPendentes, setCardsPendentes] = useState(0);
  const [feito, setFeito] = useState({ questoes: 0, acertos: 0, cards: 0 });
  const [temas, setTemas] = useState<ini.DesempenhoTema[] | null>(null);
  const [areas, setAreas] = useState<{ especialidade: string; feitas: number; acertos: number }[]>([]);
  const [provas, setProvas] = useState<repo.ProvaAlvo[]>([]);

  useEffect(() => {
    void (async () => {
      const a = await repo.obterAjustes(db);
      setNome(a.nome.trim()); setMeta(a.metaQuestoes);
      setFeito(await ini.feitoHoje(db));
      const visiveis = await aplicarFiltroOsler(db, "treino", null);
      setCardsPendentes((await filaDeRevisao(db, visiveis ? [...visiveis] : null, new Date(), a.novosPorDia)).length);
      setAreas(await desempenho(db));
      setProvas(await repo.obterProvasAlvo(db));
    })();
  }, [db]);
  useEffect(() => { if (banco) void ini.desempenhoPorTema(db, banco).then(setTemas); }, [db, banco]);

  const alvo = feito.cards + cardsPendentes + meta;
  const progresso = alvo ? (feito.cards + Math.min(feito.questoes, meta)) / alvo : 1;
  const totalFeitas = areas.reduce((s, x) => s + x.feitas, 0);
  const totalAcertos = areas.reduce((s, x) => s + x.acertos, 0);

  return (
    <div className="mx-auto max-w-5xl p-8">
      <Cabecalho titulo={`Bom treino${nome ? `, ${nome}` : ""}.`}
        sub={totalFeitas ? <>{plural(totalFeitas, "questão feita", "questões feitas")} até hoje · <span className="num">{pct(totalAcertos, totalFeitas)}%</span> de acerto</> : "Flashcards e questões para a residência"} />
      <div className="grid grid-cols-[1fr_320px] gap-4">
        <PainelHoje titulo="Treino de hoje" meta={progresso}
          numeros={<>
            <Numero rotulo="Cards para revisar" valor={cardsPendentes} detalhe={feito.cards ? `${plural(feito.cards, "revisado", "revisados")} hoje` : "vencidos e novos"} />
            <Numero rotulo="Questões" valor={<>{feito.questoes}<span className="text-base opacity-50">/{meta}</span></>} detalhe="meta do dia" />
            <Numero rotulo="Acerto hoje" valor={feito.questoes ? `${pct(feito.acertos, feito.questoes)}%` : "—"} detalhe={feito.questoes ? plural(feito.acertos, "acerto", "acertos") : "nenhuma questão ainda"} />
          </>}
          botoes={<>
            <BotaoEscuro acento disabled={!cardsPendentes} onClick={() => disparar("revisar-tudo")}>Revisar cards</BotaoEscuro>
            <BotaoEscuro onClick={() => ir("questoes")}>Fazer questões</BotaoEscuro>
          </>} />
        <div className="flex flex-col gap-4">
        <WidgetDesempenho aoAbrir={() => ir("desempenho")} />
        <Cartao titulo="Provas-alvo" acao={<button className="text-xs font-medium text-tinta-2 hover:underline" onClick={() => ir("provas")}>Mudar</button>}>
          {!provas.length ? <p className="text-sm text-apagado">Escolha as provas que você vai fazer. Os simulados e a prioridade das bancas seguem essa escolha.</p> : (
            <ul className="flex flex-col gap-2">
              {provas.slice(0, 3).map((p) => (
                <li key={p.id}><span className="block truncate font-medium">{p.nome}</span>{p.instituicao && <span className="block truncate text-xs text-apagado">{p.instituicao}</span>}</li>
              ))}
              {provas.length > 3 && <li className="text-xs text-apagado">e mais {provas.length - 3}</li>}
            </ul>
          )}
        </Cartao>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4">
        <PontosFracos temas={temas && ini.pontosFracos(temas, { limite: 6 })} banco={!!banco} vazio="Ainda sem erros suficientes. Os temas aparecem aqui depois de 3 questões feitas." />
        <Cartao titulo="Acerto por área">
          {!areas.length ? <p className="text-sm text-apagado">Nenhuma questão feita ainda.</p> : (
            <ul className="flex flex-col gap-3">
              {areas.slice(0, 7).map((x) => {
                const p = pct(x.acertos, x.feitas);
                return (
                  <li key={x.especialidade}>
                    <div className="mb-1 flex justify-between text-sm"><span className="font-medium">{x.especialidade}</span><span className="num text-xs text-apagado">{x.acertos}/{x.feitas} · <span className="font-semibold text-tinta">{p}%</span></span></div>
                    <Barra valor={p} cor={corDoAcerto(p)} />
                  </li>
                );
              })}
            </ul>
          )}
        </Cartao>
      </div>
    </div>
  );
}
