import { useCallback, useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import * as repo from "../db/repo";
import type { ProvaAlvo } from "../db/repo";
import * as bq from "../db/questoes";
import * as mt from "../db/materias";
import * as rq from "../db/revisao-questoes";
import type { Cand } from "../db/materias";
import { abrirBancoQuestoes, bancoInstalado, instalarBanco } from "../db/tauri";
import type { Db } from "../db/tipos";
import { useAcao, useBanco, useEscopo, useModo } from "../contexto";
import { Botao, Campo, Erro } from "../components/ui";
import { aplicarUsoDasBancas, escolherQuestoes, misturarIneditas, montarSimulado, perfilCombinado } from "../simulado/planejar";
import { BuscaTema } from "./Importar";
import presets from "../db/presets-provas.json";
import type { PerfilProva } from "../simulado/perfil";
import { Sessao, type Modo, type Origem } from "../questoes/Sessao";
import type { MateriaPratica, SeriePronta, Tema } from "../navegacao";
import type { Materia, TopicoDaMateria } from "../db/tipos";
import { EscolhaDeTemas, escolhaParaLista, type Escolha, type MateriaEscolhivel } from "../questoes/EscolhaDeTemas";

const NACIONAL = (presets.presets as unknown as PerfilProva[]).find((p) => p.id === "enamed")!;

export function PaginaQuestoes({ temasIniciais = [], materia = null, questao = null, serie = null, rever = false }: { temasIniciais?: { especialidade: string; topico: string }[]; materia?: MateriaPratica | null; questao?: number | null; serie?: SeriePronta | null; rever?: boolean }) {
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
  return <Treino banco={estado} temasIniciais={temasIniciais} materiaInicial={materia} questaoInicial={questao} serie={serie} reverInicial={rever} />;
}

/**
 * De onde vêm as questões do treino rápido. Com matérias (modo semestre), "Matérias" escolhe matérias
 * inteiras ou temas soltos delas, e "Área" sai: estudar uma especialidade inteira não serve para a prova da faculdade.
 */
type Fonte = "materia" | "tema" | "area" | "tudo";
const FONTES: { id: Fonte; rotulo: string }[] = [
  { id: "materia", rotulo: "Matérias" },
  { id: "tema", rotulo: "Tema" },
  { id: "area", rotulo: "Área" },
  { id: "tudo", rotulo: "Tudo" },
];
const chipCls = (ativo: boolean) => `h-8 rounded-full px-3.5 text-sm ${ativo ? "bg-tinta text-superficie" : "border border-borda-campo text-tinta-2 hover:bg-realce"}`;

/** Matéria com os temas dela que existem no banco, e quantas questões cada tema tem. */
function paraEscolha(m: Pick<Materia, "id" | "nome" | "especialidade_nome">, temas: TopicoDaMateria[], noBanco: Map<string, number>): MateriaEscolhivel {
  return {
    id: m.id, nome: m.nome, especialidade: m.especialidade_nome,
    temas: temas.filter((t) => t.caminho.includes(" › ")).map((t) => {
      const [especialidade, nome] = t.caminho.split(" › ");
      return { id: t.topico_id, nome, especialidade, noBanco: noBanco.get(t.caminho.normalize("NFC")) ?? 0 };
    }),
  };
}
const escolhaInicial = (m: MateriaPratica | null): Escolha =>
  m ? Object.fromEntries((m.materiaIds ?? [m.materiaId]).map((id) => [id, "toda" as const])) : {};

/**
 * Montar uma lista de questões em dois caminhos: Treino rápido (de uma matéria, tema, área ou tudo)
 * ou Simulado (geral, de uma prova ou de um tema, com cronômetro e inéditas). Cada caminho mostra só
 * as opções dele.
 */
function Treino({ banco, temasIniciais, materiaInicial, questaoInicial = null, serie = null, reverInicial = false }: { banco: Db; temasIniciais: Tema[]; materiaInicial: MateriaPratica | null; questaoInicial?: number | null; serie?: SeriePronta | null; reverInicial?: boolean }) {
  const db = useBanco();
  const escopo = useEscopo();
  const { modo: modoApp, semestreId, semestreNome } = useModo();
  const { erro, setErro, rodar } = useAcao();
  // Matérias do semestre atual (modo semestre), com os temas: opções da fonte "Matérias".
  const [materiasSem, setMateriasSem] = useState<MateriaEscolhivel[] | null>(null);
  const [simulado, setSimulado] = useState(false);
  const [fonte, setFonte] = useState<Fonte>(materiaInicial ? "materia" : temasIniciais.length || modoApp === "treino" ? "tema" : "materia");
  const [escolha, setEscolha] = useState<Escolha>(() => escolhaInicial(materiaInicial));
  const [naMateria, setNaMateria] = useState<number | null>(null);
  const [total, setTotal] = useState(20);
  const [alvos, setAlvos] = useState<ProvaAlvo[]>([]);
  const [uso, setUso] = useState<repo.UsoBancasAlvo>("priorizar");
  const [contagem, setContagem] = useState<Record<string, number>>({});
  const [especialidades, setEspecialidades] = useState<string[]>([]);
  const [topicos, setTopicos] = useState<Tema[]>(temasIniciais);
  const [sessao, setSessao] = useState<{ modo: Modo; questoes: Cand[]; porOrigem: Origem; segundos: number | null } | null>(
    serie?.questoes.length ? { modo: "tema", questoes: serie.questoes, porOrigem: { propria: 0, irmas: 0, outras: serie.questoes.length }, segundos: null } : null);
  const [todasProvas, setTodasProvas] = useState<ProvaAlvo[]>([]);
  // Questões erradas que já podem ser revistas (1, 7 e 30 dias depois do erro).
  const [paraRever, setParaRever] = useState<number | null>(null);
  const iniciarRevisao = () => rodar(async () => {
    const lista = await rq.questoesParaRever(db);
    const cands = (await bq.semOcultas(db, banco, await mt.candidatasPorRefs(banco, lista.map((x) => x.ref)))).map((c) => ({ ...c, jaFeita: true }));
    if (!cands.length) { setErro("Nenhuma questão para rever agora."); return; }
    setSessao({ modo: "tema", questoes: cands, porOrigem: { propria: 0, irmas: 0, outras: cands.length }, segundos: null });
  });
  useEffect(() => { void rq.questoesParaRever(db).then((l) => setParaRever(l.length)); }, [db, banco]);
  useEffect(() => { if (reverInicial) void iniciarRevisao(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Simulado: geral (média das provas-alvo), de uma prova, ou de um tema.
  const [tipoSim, setTipoSim] = useState<"geral" | "prova" | "tema">("geral");
  const [provaSim, setProvaSim] = useState<number | null>(null);
  const [temasSim, setTemasSim] = useState<Tema[]>([]);
  const [cronometro, setCronometro] = useState(false);
  const [minutos, setMinutos] = useState("60");
  const [totalTexto, setTotalTexto] = useState("20");
  // Parte do simulado feita de questões inéditas geradas por IA (0 a 100%).
  const [ineditasPct, setIneditasPct] = useState(0);
  const [infoIneditas, setInfoIneditas] = useState<{ total: number; temas: number }>({ total: 0, temas: 0 });

  useEffect(() => {
    void repo.obterProvasAlvo(db, modoApp).then(setAlvos);
    void repo.listarProvas(db).then(setTodasProvas);
    void repo.obterAjustes(db).then((a) => setUso(a.usoBancasAlvo));
    void bq.contarPorEspecialidade(banco).then(setContagem);
    void bq.resumoIneditas(banco).then(setInfoIneditas);
  }, [db, banco, modoApp]);

  // Matérias do semestre com os temas de cada uma. A matéria vinda de outro semestre (página da matéria) também entra.
  useEffect(() => {
    void (async () => {
      const noBanco = await mt.questoesPorTema(banco);
      const lista = modoApp === "semestre" && semestreId ? await repo.temasDoSemestre(db, semestreId) : [];
      const materias = lista.map(({ materia: m, temas }) => paraEscolha(m, temas, noBanco));
      for (const id of materiaInicial ? materiaInicial.materiaIds ?? [materiaInicial.materiaId] : []) {
        if (materias.some((m) => m.id === id)) continue;
        const m = await repo.obterMateria(db, id);
        if (m) materias.unshift(paraEscolha(m, await repo.listarTopicosDaMateria(db, id), noBanco));
      }
      setMateriasSem(materias);
      // Nada escolhido ainda: começa pelo semestre inteiro.
      setEscolha((atual) => (Object.keys(atual).length ? atual : Object.fromEntries(materias.map((m) => [m.id, "toda" as const]))));
    })();
  }, [db, banco, modoApp, semestreId, materiaInicial]);

  // Semestre sem matérias: a fonte "Matérias" some, então começa por um tema.
  useEffect(() => { if (materiasSem && !materiasSem.length) setFonte((f) => (f === "materia" ? "tema" : f)); }, [materiasSem]);

  const escolhidas = escolhaParaLista(escolha);
  const comMaterias = !!materiasSem?.length;
  const usandoMateria = !simulado && fonte === "materia" && comMaterias;
  const chaveEscolha = JSON.stringify(escolhidas);
  useEffect(() => {
    setNaMateria(null);
    if (usandoMateria) void mt.questoesDaEscolha(db, banco, JSON.parse(chaveEscolha)).then((l) => setNaMateria(l.length));
  }, [db, banco, chaveEscolha, usandoMateria]);

  const perfis = alvos.map((a) => a.perfil);
  const totalBanco = Object.values(contagem).reduce((s, n) => s + n, 0);
  const modo: Modo = simulado ? "simulado" : fonte === "materia" ? "tema" : fonte;

  const comecar = () => rodar(async () => {
    const n = Math.max(1, Math.min(500, Number(totalTexto) || total));
    const feitas = await bq.questoesFeitas(db);
    if (usandoMateria) {
      // Questões das matérias e temas escolhidos: os temas, menos as que o usuário tirou, mais as que adicionou.
      const todas = (await bq.semOcultas(db, banco, await mt.soAsDoEstudo(db, await mt.questoesDaEscolha(db, banco, escolhidas), escopo))).map((c) => ({ ...c, jaFeita: feitas.has(c.ref) }));
      if (todas.length === 0) { setErro("Nenhuma questão nos temas escolhidos. Escolha os temas das matérias em Matérias."); return; }
      const u = aplicarUsoDasBancas(uso, perfis, todas);
      const r = escolherQuestoes(u.perfis, u.cands, n);
      setSessao({ modo: "tema", questoes: r.questoes as Cand[], porOrigem: r.porOrigem, segundos: null });
      return;
    }
    const filtro = modo === "tema" ? { topicos } : modo === "area" ? { especialidades }
      : modo === "simulado" && tipoSim === "tema" ? { topicos: temasSim } : {};
    // Valem só as questões que o usuário deixou marcadas em cada tema (na aba Temas da matéria).
    // No treino, os simulados usam todas; no modo semestre, as listas e os simulados seguem a escolha do semestre.
    const todas = await bq.semOcultas(db, banco, await bq.listarCandidatas(banco, filtro));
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
        const pool = (await bq.semOcultas(db, banco, await bq.listarCandidatas(banco, { ...filtro, ineditas: "so" }))).filter((c) => !reportadas.has(c.ref));
        const m = misturarIneditas(questoes, pool, ineditasPct / 100, { livre: tipoSim === "tema" });
        questoes = m.questoes; ineditas = { trocadas: m.trocadas, pedidas: m.pedidas };
      }
      setSessao({ modo, questoes, porOrigem: { ...r.porOrigem, ineditas }, segundos });
    } else {
      // Tema, área ou tudo: segue a opção de bancas-alvo da página Provas-alvo.
      const u = aplicarUsoDasBancas(uso, perfis, cands);
      const r = escolherQuestoes(u.perfis, u.cands, n);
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

  const pronto = usandoMateria ? escolhidas.length > 0 && (naMateria ?? 0) > 0 : modo === "tema" ? topicos.length > 0 : modo === "area" ? especialidades.length > 0
    : modo === "simulado" ? (tipoSim === "prova" ? provaSim !== null : tipoSim === "tema" ? temasSim.length > 0 : true) : true;
  const provasOrdenadas = [...todasProvas].sort((a, b) => Number(alvos.some((x) => x.id === b.id)) - Number(alvos.some((x) => x.id === a.id)));
  // Com matérias, "Matérias" substitui "Área"; sem matérias (modo treino), fica "Área".
  const fontes = FONTES.filter((f) => (f.id === "materia" ? comMaterias : f.id === "area" ? !comMaterias : true));
  const textoBancas = simulado ? (alvos.length ? <>Simulados seguem <span className="font-medium text-tinta">{alvos.map((a) => a.nome).join(", ")}</span>.</> : "Sem prova-alvo: distribuição nacional.")
    : uso === "ignorar" || !alvos.length ? "Sem preferência de banca."
    : <>{uso === "so" ? "Só" : "Puxando primeiro"} <span className="font-medium text-tinta">{alvos.map((a) => a.nome).join(", ")}</span> e bancas irmãs.</>;

  return (
    <div className="mx-auto max-w-4xl p-8">
      <header className="mb-6">
        <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Questões</h1>
        <p className="text-sm text-apagado"><span className="num">{totalBanco.toLocaleString("pt-BR")}</span> questões no banco. {textoBancas}</p>
      </header>

      {!!paraRever && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-linha bg-superficie p-4">
          <p className="text-sm"><span className="num font-semibold">{paraRever}</span> {paraRever === 1 ? "questão que você errou está" : "questões que você errou estão"} na hora de ser {paraRever === 1 ? "revista" : "revistas"}.
            <span className="block text-xs text-apagado">Elas voltam 1, 7 e 30 dias depois do erro; acertar nos três encerra.</span></p>
          <Botao variante="acento" onClick={() => void iniciarRevisao()}>Rever agora</Botao>
        </div>
      )}
      <div className="mb-5 grid grid-cols-2 gap-2">
        {([[false, "Treino rápido", comMaterias ? "Matérias ou temas do semestre, um tema do banco ou tudo. Gabarito a cada questão." : "Um tema, uma área ou tudo. Gabarito a cada questão."], [true, "Simulado", "Distribuição da prova-alvo, cronômetro opcional; gabarito só no fim."]] as const).map(([sim, rotulo, dica]) => (
          <button key={rotulo} onClick={() => setSimulado(sim)} aria-pressed={simulado === sim}
            className={`rounded-xl border p-4 text-left ${simulado === sim ? "border-tinta bg-superficie shadow-sm ring-1 ring-tinta" : "border-linha hover:bg-realce"}`}>
            <span className="block text-[15px] font-semibold">{rotulo}</span>
            <span className="text-xs text-apagado">{dica}</span>
          </button>
        ))}
      </div>

      <div className="space-y-4 rounded-xl border border-linha bg-superficie p-5">
        {!simulado && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="lbl mr-1">De onde</span>
            {fontes.map((f) => <button key={f.id} aria-pressed={fonte === f.id} onClick={() => setFonte(f.id)} className={chipCls(fonte === f.id)}>{f.rotulo}</button>)}
          </div>
        )}
        {usandoMateria && <EscolhaDeTemas materias={materiasSem!} escolha={escolha} setEscolha={setEscolha} semestreNome={semestreNome} />}
        {!simulado && fonte === "tema" && <BuscaTema temas={topicos} setTemas={setTopicos} />}
        {!simulado && fonte === "area" && (
          <div className="flex flex-wrap gap-2">
            {Object.entries(contagem).sort((a, b) => a[0].localeCompare(b[0])).map(([e, n]) => {
              const ativo = especialidades.includes(e);
              return (
                <button key={e} aria-pressed={ativo} onClick={() => setEspecialidades(ativo ? especialidades.filter((x) => x !== e) : [...especialidades, e])} className={chipCls(ativo)}>
                  {e} <span className="num opacity-60">{n}</span>
                </button>
              );
            })}
          </div>
        )}
        {!simulado && fonte === "tudo" && <p className="text-sm text-apagado">Questões de todas as especialidades.</p>}
        {simulado && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {([["geral", "Geral"], ["prova", "De uma prova"], ["tema", "De um tema"]] as const).map(([id, r]) => (
                <button key={id} onClick={() => setTipoSim(id)} aria-pressed={tipoSim === id} className={chipCls(tipoSim === id)}>{r}</button>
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
                  <button key={p.id} onClick={() => setProvaSim(p.id)} aria-pressed={provaSim === p.id} className={chipCls(provaSim === p.id)}>
                    {p.nome}{alvos.some((a) => a.id === p.id) && <span className="ml-1 text-acento">•</span>}
                  </button>
                ))}
              </div>
            )}
            {tipoSim === "tema" && <BuscaTema temas={temasSim} setTemas={setTemasSim} />}
            <details className="text-xs text-apagado">
              <summary className="cursor-pointer font-medium text-tinta-2">Como o sorteio funciona</summary>
              <p className="mt-1">
                Dentro de cada especialidade, o sorteio segue o guia de incidência da prova: temas com mais % da prova, acima da média nacional
                ou entre os mais cobrados saem mais vezes; os pouco cobrados, menos. Um quarto das questões de cada especialidade vem dos outros temas,
                sorteados por igual, para cobrir o que varia de um ano para outro. Nas questões, os temas mais cobrados aparecem com o marcador "Alta frequência".
              </p>
            </details>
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
        <div className="flex items-center gap-3 border-t border-linha-suave pt-4">
          <span className="lbl">Quantas</span>
          {[10, 20, 50, 100].map((n) => (
            <button key={n} onClick={() => { setTotal(n); setTotalTexto(String(n)); setMinutos(String(n * 3)); }} aria-pressed={totalTexto === String(n)}
              className={`num h-8 w-12 rounded-full text-sm ${totalTexto === String(n) ? "bg-tinta text-superficie" : "border border-borda-campo hover:bg-realce"}`}>{n}</button>
          ))}
          <Campo className="num w-20" inputMode="numeric" aria-label="Outro número" value={totalTexto} onChange={(e) => setTotalTexto(e.target.value.replace(/\D/g, ""))} />
          <div className="flex-1" />
          {usandoMateria && <span className="num text-sm text-apagado">{escolhidas.length ? `${naMateria ?? "…"} questões` : "Nada escolhido"}</span>}
          <Botao variante="acento" disabled={!pronto} onClick={comecar}>Começar</Botao>
        </div>
        <Erro mensagem={erro} />
      </div>
    </div>
  );
}
