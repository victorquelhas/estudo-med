import { useCallback, useEffect, useMemo, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import * as repo from "../db/repo";
import type { ProvaAlvo } from "../db/repo";
import * as bq from "../db/questoes";
import * as fc from "../db/flashcards";
import * as mt from "../db/materias";
import type { Questao } from "../db/questoes";
import { abrirBancoQuestoes, abrirPdf, bancoInstalado, instalarBanco, lerImagemBanco, salvarArquivo } from "../db/tauri";
import { imagensDaQuestao, mimeDosBytes } from "../questoes/imagens";
import { dataUrl, documentoDoSimulado, gerarPdf, type ItemPdf } from "../questoes/pdf";
import type { Db } from "../db/tipos";
import { Figuras, useFiguras } from "../questoes/Figuras";
import { useAcao, useBanco, useEscopo, useModo } from "../contexto";
import { Botao, Campo, Erro } from "../components/ui";
import { escolherQuestoes, misturarIneditas, montarSimulado, perfilCombinado, type Candidata } from "../simulado/planejar";
import { BuscaTema, Importar } from "./Importar";
import presets from "../db/presets-provas.json";
import type { PerfilProva } from "../simulado/perfil";
import { BaseadaEm, Comentarios, ReportarErro, SeloInedita } from "../questoes/Ineditas";
import { MarcadorFrequencia, useFrequencia } from "../questoes/Frequencia";

type Modo = "tema" | "area" | "tudo" | "simulado";
type Cand = Candidata & { ref: string };
type Origem = { propria: number; irmas: number; outras: number; ineditas?: { trocadas: number; pedidas: number } };
type Resposta = { questao: Questao; especialidade: string; resposta: string | null; acertou: boolean };

const MODOS: { id: Modo; rotulo: string; dica: string }[] = [
  { id: "tema", rotulo: "Por tema", dica: "Um ou mais tópicos, misturados." },
  { id: "area", rotulo: "Por área", dica: "Uma ou mais especialidades." },
  { id: "tudo", rotulo: "De tudo", dica: "Todas as especialidades." },
  { id: "simulado", rotulo: "Simulado", dica: "Distribuição da prova-alvo; gabarito só no fim." },
];
/** Card do erro já ligado ao tema da questão (assim ele entra nas matérias que têm esse tema). */
const cardDoErro = async (db: Db, e: fc.ErroDeQuestao) => fc.criarCardDoErro(db, e, await mt.topicoPorCaminho(db, e.caminho));
const NACIONAL = (presets.presets as unknown as PerfilProva[]).find((p) => p.id === "enamed")!;

/** Prática de uma matéria, ou de várias (o semestre inteiro) quando materiaIds vem preenchido. */
export type MateriaPratica = { materiaId: number; nome: string; materiaIds?: number[] };
/** Série já montada (monitor de desempenho): abre direto na sessão. */
export type SeriePronta = { nome: string; questoes: Cand[] };

export function PaginaQuestoes({ temasIniciais = [], materia = null, questao = null, serie = null }: { temasIniciais?: { especialidade: string; topico: string }[]; materia?: MateriaPratica | null; questao?: number | null; serie?: SeriePronta | null }) {
  const [estado, setEstado] = useState<"verificando" | "faltando" | Db>("verificando");
  const { erro, rodar } = useAcao();

  const abrir = useCallback(async () => setEstado((await bancoInstalado()) ? await abrirBancoQuestoes() : "faltando"), []);
  useEffect(() => { abrir().catch((e) => { console.error(e); setEstado("faltando"); }); }, [abrir]);

  if (estado === "verificando") return <p className="mt-24 text-center text-apagado">Abrindo o banco de questões…</p>;
  if (estado === "faltando") {
    return (
      <div className="mx-auto mt-20 max-w-lg rounded-xl border border-linha bg-superficie p-8">
        <h1 className="text-2xl font-semibold tracking-tight">Instalar o banco de questões</h1>
        <p className="mt-2 text-sm text-apagado">
          Escolha o arquivo <span className="font-medium text-tinta">questoes.sqlite</span> (pasta banco-questoes do projeto). O app copia o arquivo para a pasta dele no computador e funciona sem internet. Isso é feito uma vez só.
        </p>
        <Erro mensagem={erro} />
        <Botao variante="acento" className="mt-5" onClick={() => rodar(async () => {
          const arq = await open({ multiple: false, directory: false, filters: [{ name: "Banco de questões", extensions: ["sqlite", "db"] }] });
          if (!arq) return;
          await instalarBanco(arq);
          await abrir();
        })}>Escolher arquivo…</Botao>
      </div>
    );
  }
  return <Treino banco={estado} temasIniciais={temasIniciais} materiaInicial={materia} questaoInicial={questao} serie={serie} />;
}

function Treino({ banco, temasIniciais, materiaInicial, questaoInicial = null, serie = null }: { banco: Db; temasIniciais: { especialidade: string; topico: string }[]; materiaInicial: MateriaPratica | null; questaoInicial?: number | null; serie?: SeriePronta | null }) {
  const db = useBanco();
  const escopo = useEscopo();
  const { modo: modoApp, semestreId, semestreNome } = useModo();
  const [areasDoSemestre, setAreasDoSemestre] = useState<string[]>([]);
  const [verOutras, setVerOutras] = useState(false);
  const [materia, setMateria] = useState<MateriaPratica | null>(materiaInicial);
  const [naMateria, setNaMateria] = useState<number | null>(null);
  const { erro, setErro, rodar } = useAcao();
  const [modo, setModo] = useState<Modo>("tema");
  const [total, setTotal] = useState(20);
  const [alvos, setAlvos] = useState<ProvaAlvo[]>([]);
  const [priorizar, setPriorizar] = useState(true);
  const [contagem, setContagem] = useState<Record<string, number>>({});
  const [especialidades, setEspecialidades] = useState<string[]>([]);
  const [topicos, setTopicos] = useState<{ especialidade: string; topico: string }[]>(temasIniciais);
  const [sessao, setSessao] = useState<{ modo: Modo; questoes: Cand[]; porOrigem: Origem; segundos: number | null } | null>(
    serie?.questoes.length ? { modo: "tema", questoes: serie.questoes, porOrigem: { propria: 0, irmas: 0, outras: serie.questoes.length }, segundos: null } : null);
  const [importando, setImportando] = useState(false);
  const [todasProvas, setTodasProvas] = useState<ProvaAlvo[]>([]);
  // Simulado: geral (média das provas-alvo), de uma prova, ou de um tema.
  const [tipoSim, setTipoSim] = useState<"geral" | "prova" | "tema">("geral");
  const [provaSim, setProvaSim] = useState<number | null>(null);
  const [temasSim, setTemasSim] = useState<{ especialidade: string; topico: string }[]>([]);
  const [cronometro, setCronometro] = useState(false);
  const [minutos, setMinutos] = useState("60");
  const [totalTexto, setTotalTexto] = useState("20");
  // Parte do simulado feita de questões inéditas geradas por IA (0 a 100%).
  const [ineditasPct, setIneditasPct] = useState(0);
  const [infoIneditas, setInfoIneditas] = useState<{ total: number; temas: number }>({ total: 0, temas: 0 });

  useEffect(() => {
    void repo.obterProvasAlvo(db).then(setAlvos);
    void repo.listarProvas(db).then(setTodasProvas);
    void repo.obterAjustes(db).then((a) => setPriorizar(a.priorizarBancasNoTema));
    void bq.contarPorEspecialidade(banco).then(setContagem);
    void bq.resumoIneditas(banco).then(setInfoIneditas);
  }, [db, banco]);

  // Áreas marcadas nas matérias do semestre: a especialidade de cada matéria e as dos temas escolhidos.
  useEffect(() => {
    if (!semestreId) { setAreasDoSemestre([]); return; }
    void (async () => {
      const nomes = new Set<string>();
      for (const m of await repo.listarMaterias(db, semestreId)) {
        if (m.especialidade_nome) nomes.add(m.especialidade_nome);
        for (const t of await repo.listarTopicosDaMateria(db, m.id)) if (t.caminho.includes(" › ")) nomes.add(t.caminho.split(" › ")[0]);
      }
      setAreasDoSemestre([...nomes]);
    })();
  }, [db, semestreId]);

  useEffect(() => {
    if (materia) void mt.questoesDasMaterias(db, banco, materia.materiaIds ?? [materia.materiaId]).then((l) => setNaMateria(l.length));
  }, [db, banco, materia]);

  const perfis = alvos.map((a) => a.perfil);
  const totalBanco = Object.values(contagem).reduce((s, n) => s + n, 0);

  const comecar = () => rodar(async () => {
    const n = Math.max(1, Math.min(500, Number(totalTexto) || total));
    const feitas = await bq.questoesFeitas(db);
    if (materia) {
      // Questões da matéria: os temas dela, menos as que o usuário tirou, mais as que adicionou.
      const cands = (await mt.soAsDoEstudo(db, await mt.questoesDasMaterias(db, banco, materia.materiaIds ?? [materia.materiaId]), escopo)).map((c) => ({ ...c, jaFeita: feitas.has(c.ref) }));
      if (cands.length === 0) { setErro("Essa matéria ainda não tem questões. Escolha os temas dela em Matérias."); return; }
      const r = escolherQuestoes(priorizar ? perfis : [], cands, n);
      setSessao({ modo: "tema", questoes: r.questoes as Cand[], porOrigem: r.porOrigem, segundos: null });
      return;
    }
    const filtro = modo === "tema" ? { topicos } : modo === "area" ? { especialidades }
      : modo === "simulado" && tipoSim === "tema" ? { topicos: temasSim } : {};
    // Valem só as questões que o usuário deixou marcadas em cada tema (em Tópicos).
    // No treino, os simulados usam todas; no modo semestre, as listas e os simulados seguem a escolha do semestre.
    const todas = await bq.listarCandidatas(banco, filtro);
    const cands = (modo === "simulado" && modoApp === "treino" ? todas : await mt.soAsDoEstudo(db, todas, escopo)).map((c) => ({ ...c, jaFeita: feitas.has(c.ref) }));
    if (cands.length === 0) { setErro("Nenhuma questão com esse filtro."); return; }
    const segundos = modo === "simulado" && cronometro ? Math.max(1, Number(minutos) || 0) * 60 : null;
    if (modo === "simulado") {
      // Questões com erro reportado ficam fora dos simulados.
      const reportadas = await bq.questoesReportadas(db);
      const reais = cands.filter((c) => !reportadas.has(c.ref));
      let r;
      if (tipoSim !== "tema") {
        const prova = todasProvas.find((p) => p.id === provaSim);
        const perfil = tipoSim === "prova" && prova ? prova.perfil : perfilCombinado(perfis) ?? NACIONAL;
        r = montarSimulado(perfil, reais, { total: n });
      } else r = escolherQuestoes(perfis, reais, n);
      let questoes = r.questoes as Cand[];
      let ineditas = { trocadas: 0, pedidas: 0 };
      if (ineditasPct > 0) {
        const pool = (await bq.listarCandidatas(banco, { ...filtro, ineditas: "so" })).filter((c) => !reportadas.has(c.ref));
        const m = misturarIneditas(questoes, pool, ineditasPct / 100, { livre: tipoSim === "tema" });
        questoes = m.questoes; ineditas = { trocadas: m.trocadas, pedidas: m.pedidas };
      }
      setSessao({ modo, questoes, porOrigem: { ...r.porOrigem, ineditas }, segundos });
    } else {
      // Por tema/área/tudo: bancas-alvo primeiro, a menos que o usuário tenha escolhido "só pelo tema" nos Ajustes.
      const usar = priorizar ? perfis : [];
      const r = escolherQuestoes(usar, cands, n);
      setSessao({ modo, questoes: r.questoes as Cand[], porOrigem: r.porOrigem, segundos });
    }
  });

  // Questão aberta pela busca geral: sessão de uma questão só.
  useEffect(() => {
    if (!questaoInicial) return;
    void bq.obterQuestao(banco, questaoInicial).then((q) => {
      if (!q) return;
      const caminho = q.topicos[0] ?? q.area ?? "";
      setSessao({ modo: "tema", segundos: null, porOrigem: { propria: 0, irmas: 0, outras: 1 },
        questoes: [{ id: q.id, ref: q.ref, banca: q.banca ?? "", ano: q.ano, especialidade: caminho.split(" › ")[0], caminho }] });
    });
  }, [banco, questaoInicial]);

  if (sessao) return <Sessao banco={banco} {...sessao} aoSair={() => setSessao(null)} />;
  if (importando) return <Importar banco={banco} aoVoltar={() => { setImportando(false); void bq.contarPorEspecialidade(banco).then(setContagem); }} />;

  const pronto = materia ? (naMateria ?? 0) > 0 : modo === "tema" ? topicos.length > 0 : modo === "area" ? especialidades.length > 0
    : modo === "simulado" ? (tipoSim === "prova" ? provaSim !== null : tipoSim === "tema" ? temasSim.length > 0 : true) : true;
  const provasOrdenadas = [...todasProvas].sort((a, b) => Number(alvos.some((x) => x.id === b.id)) - Number(alvos.some((x) => x.id === a.id)));

  return (
    <div className="mx-auto max-w-4xl p-8">
      <header className="mb-6">
        <div className="flex items-center justify-between">
          <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Questões</h1>
          <Botao variante="secundario" onClick={() => setImportando(true)}>Importar questões</Botao>
        </div>
        <p className="text-sm text-apagado">
          <span className="num">{totalBanco.toLocaleString("pt-BR")}</span> questões no banco.{" "}
          {modo !== "simulado" && !priorizar ? "Só pelo tema (bancas-alvo desligadas nos Ajustes)." : alvos.length ? <>Puxando primeiro: <span className="font-medium text-tinta">{alvos.map((a) => a.nome).join(", ")}</span> e bancas irmãs.</> : "Sem preferência de banca."}
        </p>
      </header>

      {materia && (
        <div className="mb-5 flex items-center justify-between rounded-xl border border-tinta bg-superficie p-4">
          <span><span className="lbl block">{materia.materiaIds ? "Semestre" : "Matéria"}</span><span className="font-semibold">{materia.nome}</span> <span className="num text-sm text-apagado">· {naMateria ?? "…"} questões</span></span>
          <Botao variante="fantasma" onClick={() => setMateria(null)}>Escolher outro modo</Botao>
        </div>
      )}
      <div className={`mb-5 grid grid-cols-4 gap-2 ${materia ? "hidden" : ""}`}>
        {MODOS.map((m) => (
          <button key={m.id} onClick={() => setModo(m.id)} aria-pressed={modo === m.id}
            className={`rounded-xl border p-3 text-left ${modo === m.id ? "border-tinta bg-superficie shadow-sm" : "border-linha hover:bg-realce"}`}>
            <span className="block font-semibold">{m.rotulo}</span>
            <span className="text-xs text-apagado">{m.dica}</span>
          </button>
        ))}
      </div>

      <div className="space-y-4 rounded-xl border border-linha bg-superficie p-5">
        {!materia && modo === "tema" && <BuscaTema temas={topicos} setTemas={setTopicos} />}
        {!materia && modo === "area" && (() => {
          const doSemestre = new Set(areasDoSemestre.map(repo.normalizar));
          const todas = Object.entries(contagem).sort((a, b) => a[0].localeCompare(b[0]));
          const sem = todas.filter(([e]) => doSemestre.has(repo.normalizar(e)));
          const outras = todas.filter(([e]) => !doSemestre.has(repo.normalizar(e)));
          const chip = ([e, n]: [string, number]) => {
            const ativo = especialidades.includes(e);
            return (
              <button key={e} aria-pressed={ativo} onClick={() => setEspecialidades(ativo ? especialidades.filter((x) => x !== e) : [...especialidades, e])}
                className={`h-8 rounded-full px-3.5 text-sm ${ativo ? "bg-tinta text-superficie" : "border border-borda-campo text-tinta-2 hover:bg-realce"}`}>
                {e} <span className="num opacity-60">{n}</span>
              </button>
            );
          };
          if (!sem.length) return <div className="flex flex-wrap gap-2">{todas.map(chip)}</div>;
          const todasSem = sem.every(([e]) => especialidades.includes(e));
          return (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="lbl">Áreas das matérias de {semestreNome ?? "seu semestre"}</span>
                <Botao variante="fantasma" className="h-7 text-xs" onClick={() => setEspecialidades(todasSem ? especialidades.filter((e) => !doSemestre.has(repo.normalizar(e))) : [...new Set([...especialidades, ...sem.map(([e]) => e)])])}>
                  {todasSem ? "Desmarcar todas" : "Marcar todas do semestre"}
                </Botao>
              </div>
              <div className="flex flex-wrap gap-2">{sem.map(chip)}</div>
              {(verOutras || modoApp === "treino" || outras.some(([e]) => especialidades.includes(e)))
                ? <><span className="lbl block pt-1">Outras áreas</span><div className="flex flex-wrap gap-2">{outras.map(chip)}</div></>
                : <button className="text-xs font-medium text-tinta-2 hover:underline" onClick={() => setVerOutras(true)}>Mostrar as outras {outras.length} áreas</button>}
            </div>
          );
        })()}
        {!materia && modo === "simulado" && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {([["geral", "Geral"], ["prova", "De uma prova"], ["tema", "De um tema"]] as const).map(([id, r]) => (
                <button key={id} onClick={() => setTipoSim(id)} aria-pressed={tipoSim === id}
                  className={`h-8 rounded-full px-3.5 text-sm ${tipoSim === id ? "bg-tinta text-superficie" : "border border-borda-campo hover:bg-realce"}`}>{r}</button>
              ))}
            </div>
            {tipoSim === "geral" && (
              <p className="text-sm text-apagado">
                {alvos.length > 1 ? `Média dos pesos de ${alvos.map((a) => a.nome).join(", ")}.` : alvos.length ? `Distribuição de ${alvos[0].nome}.` : "Sem prova-alvo: usa a distribuição nacional (ENAMED/Revalida)."} As provas-alvo são escolhidas em Provas-alvo.
              </p>
            )}
            {tipoSim === "prova" && (
              <div className="flex flex-wrap gap-2">
                {provasOrdenadas.map((p) => (
                  <button key={p.id} onClick={() => setProvaSim(p.id)} aria-pressed={provaSim === p.id}
                    className={`h-8 rounded-full px-3.5 text-sm ${provaSim === p.id ? "bg-tinta text-superficie" : "border border-borda-campo hover:bg-realce"}`}>
                    {p.nome}{alvos.some((a) => a.id === p.id) && <span className="ml-1 text-acento">•</span>}
                  </button>
                ))}
              </div>
            )}
            {tipoSim === "tema" && <BuscaTema temas={temasSim} setTemas={setTemasSim} />}
            <p className="text-xs text-apagado">
              Dentro de cada especialidade, o sorteio segue o guia de incidência da prova: temas com mais % da prova, acima da média nacional
              ou entre os mais cobrados saem mais vezes; os pouco cobrados, menos. Um quarto das questões de cada especialidade vem dos outros temas,
              sorteados por igual, para cobrir o que varia de um ano para outro. Nas questões, os temas mais cobrados aparecem com o marcador "Alta frequência".
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-tinta" checked={cronometro} onChange={(e) => setCronometro(e.target.checked)} />
              Cronômetro
              {cronometro && <><Campo className="w-20" inputMode="numeric" value={minutos} onChange={(e) => setMinutos(e.target.value.replace(/\D/g, ""))} /> minutos
                <span className="text-xs text-apagado">· quando acabar, a prova é encerrada e você vê os acertos e erros até ali</span></>}
            </label>
            {infoIneditas.total > 0 && (
              <div className="rounded-xl border border-acento/30 bg-acento/5 p-3">
                <label className="flex items-center gap-3 text-sm">
                  <span className="font-medium">Questões inéditas (IA)</span>
                  <input type="range" min={0} max={100} step={10} value={ineditasPct} onChange={(e) => setIneditasPct(Number(e.target.value))} className="flex-1 accent-[var(--color-acento)]" aria-label="Porcentagem de questões inéditas" />
                  <span className="num w-12 text-right font-semibold">{ineditasPct}%</span>
                </label>
                <p className="mt-1 text-xs text-apagado">
                  Questões novas, escritas por IA a partir de questões reais e conferidas por um segundo revisor. Entram só nos temas do simulado; o resto vem do banco real.
                  Há {infoIneditas.total} no banco, de {infoIneditas.temas} temas, então a troca para quando acabam as do tema.
                </p>
              </div>
            )}
          </div>
        )}
        <div className="flex items-center gap-3">
          <span className="lbl">Quantas</span>
          {[10, 20, 50, 100].map((n) => (
            <button key={n} onClick={() => { setTotal(n); setTotalTexto(String(n)); setMinutos(String(n * 3)); }} aria-pressed={totalTexto === String(n)}
              className={`num h-8 w-12 rounded-full text-sm ${totalTexto === String(n) ? "bg-tinta text-superficie" : "border border-borda-campo hover:bg-realce"}`}>{n}</button>
          ))}
          <Campo className="num w-20" inputMode="numeric" aria-label="Outro número" value={totalTexto} onChange={(e) => setTotalTexto(e.target.value.replace(/\D/g, ""))} />
          <div className="flex-1" />
          <Botao variante="acento" disabled={!pronto} onClick={comecar}>Começar</Botao>
        </div>
        <Erro mensagem={erro} />
      </div>
    </div>
  );
}

function Sessao({ banco, modo, questoes, porOrigem, segundos, aoSair }: { banco: Db; modo: Modo; questoes: Cand[]; porOrigem: Origem; segundos: number | null; aoSair: () => void }) {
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
    ({ ref: x.ref, enunciado: x.enunciado, banca: x.banca, ano: x.ano, alternativas: x.alternativas, gabarito: x.gabarito, resposta: resp, caminho: x.topicos[0] ?? caminho });

  const responder = async (letra: string | null) => {
    if (!q || escolha !== null) return;
    const acertou = !!letra && letra === q.gabarito;
    setCardCriado(null);
    await bq.registrarTentativa(db, { ref: q.ref, banca: q.banca, especialidade: atual.especialidade, resposta: letra, acertou, modo });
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
    for (const r of erradas) if (await cardDoErro(db, { ref: r.questao.ref, enunciado: r.questao.enunciado, banca: r.questao.banca, ano: r.questao.ano, alternativas: r.questao.alternativas, gabarito: r.questao.gabarito, resposta: r.resposta, caminho: r.questao.topicos[0] ?? r.especialidade })) n++;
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
            <p className="mt-1 line-clamp-2 text-apagado">{r.questao.enunciado}</p>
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
