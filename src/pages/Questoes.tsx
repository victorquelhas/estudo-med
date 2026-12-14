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
import { Botao, Campo, Erro, Selecao } from "../components/ui";
import { aplicarUsoDasBancas, escolherQuestoes, misturarIneditas, montarSimulado, perfilCombinado } from "../simulado/planejar";
import { BuscaTema } from "./Importar";
import presets from "../db/presets-provas.json";
import type { PerfilProva } from "../simulado/perfil";
import { Sessao, type Modo, type Origem } from "../questoes/Sessao";
import type { MateriaPratica, SeriePronta, Tema } from "../navegacao";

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

/** De onde vêm as questões do treino rápido. */
type Fonte = "materia" | "tema" | "area" | "tudo";
const FONTES: { id: Fonte; rotulo: string }[] = [
  { id: "materia", rotulo: "Matéria" },
  { id: "tema", rotulo: "Tema" },
  { id: "area", rotulo: "Área" },
  { id: "tudo", rotulo: "Tudo" },
];
const chipCls = (ativo: boolean) => `h-8 rounded-full px-3.5 text-sm ${ativo ? "bg-tinta text-superficie" : "border border-borda-campo text-tinta-2 hover:bg-realce"}`;
const SEMESTRE_TODO = "semestre";
const PREFIXO_DISCIPLINA = "disciplina:";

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
  // Matérias do semestre atual (modo semestre): opções da fonte "Matéria" e áreas sugeridas.
  const [materiasSem, setMateriasSem] = useState<{ id: number; nome: string; grupo?: string | null }[]>([]);
  const [areasDoSemestre, setAreasDoSemestre] = useState<string[]>([]);
  const [verOutras, setVerOutras] = useState(false);
  const [simulado, setSimulado] = useState(false);
  const [fonte, setFonte] = useState<Fonte>(materiaInicial ? "materia" : temasIniciais.length || modoApp === "treino" ? "tema" : "materia");
  const [materia, setMateria] = useState<MateriaPratica | null>(materiaInicial);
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

  // Matérias do semestre e as áreas delas (a especialidade de cada matéria e as dos temas escolhidos).
  useEffect(() => {
    if (modoApp !== "semestre" || !semestreId) { setMateriasSem([]); setAreasDoSemestre([]); return; }
    void repo.temasDoSemestre(db, semestreId).then((lista) => {
      setMateriasSem(lista.map(({ materia: m }) => ({ id: m.id, nome: m.nome, grupo: m.grupo })));
      const nomes = new Set<string>();
      for (const { materia: m, temas } of lista) {
        if (m.especialidade_nome) nomes.add(m.especialidade_nome);
        for (const c of repo.caminhosDeTemas(temas)) nomes.add(c.split(" › ")[0]);
      }
      setAreasDoSemestre([...nomes]);
      // Sem matéria escolhida ainda: começa pelo semestre inteiro.
      setMateria((atual) => atual ?? (lista.length ? { materiaId: lista[0].materia.id, nome: semestreNome ?? "Semestre", materiaIds: lista.map((x) => x.materia.id) } : null));
    });
  }, [db, modoApp, semestreId, semestreNome]);

  const usandoMateria = !simulado && fonte === "materia" && !!materia;
  useEffect(() => {
    setNaMateria(null);
    if (usandoMateria) void mt.questoesDasMaterias(db, banco, materia!.materiaIds ?? [materia!.materiaId]).then((l) => setNaMateria(l.length));
  }, [db, banco, materia, usandoMateria]);

  const perfis = alvos.map((a) => a.perfil);
  const totalBanco = Object.values(contagem).reduce((s, n) => s + n, 0);
  const modo: Modo = simulado ? "simulado" : fonte === "materia" ? "tema" : fonte;

  const comecar = () => rodar(async () => {
    const n = Math.max(1, Math.min(500, Number(totalTexto) || total));
    const feitas = await bq.questoesFeitas(db);
    if (usandoMateria) {
      // Questões da matéria: os temas dela, menos as que o usuário tirou, mais as que adicionou.
      const todas = (await bq.semOcultas(db, banco, await mt.soAsDoEstudo(db, await mt.questoesDasMaterias(db, banco, materia!.materiaIds ?? [materia!.materiaId]), escopo))).map((c) => ({ ...c, jaFeita: feitas.has(c.ref) }));
      if (todas.length === 0) { setErro("Essa matéria ainda não tem questões. Escolha os temas dela em Matérias."); return; }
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

  const pronto = usandoMateria ? (naMateria ?? 0) > 0 : modo === "tema" ? topicos.length > 0 : modo === "area" ? especialidades.length > 0
    : modo === "simulado" ? (tipoSim === "prova" ? provaSim !== null : tipoSim === "tema" ? temasSim.length > 0 : true) : true;
  const provasOrdenadas = [...todasProvas].sort((a, b) => Number(alvos.some((x) => x.id === b.id)) - Number(alvos.some((x) => x.id === a.id)));
  // A matéria vinda de outro semestre (página da matéria) também aparece na lista.
  const opcoesMateria = materia && !materia.materiaIds && !materiasSem.some((m) => m.id === materia.materiaId) ? [{ id: materia.materiaId, nome: materia.nome }, ...materiasSem] : materiasSem;
  const fontes = FONTES.filter((f) => f.id !== "materia" || opcoesMateria.length > 0);
  // Disciplinas do currículo divididas por rodízio: uma opção que junta todos os rodízios.
  const disciplinas = [...new Set(materiasSem.filter((m) => m.grupo).map((m) => m.grupo!))].filter((g) => materiasSem.filter((m) => m.grupo === g).length > 1);
  const valorMateria = materia?.materiaIds ? (disciplinas.includes(materia.nome) ? PREFIXO_DISCIPLINA + materia.nome : SEMESTRE_TODO) : String(materia?.materiaId ?? "");
  const escolherMateria = (v: string) => {
    if (v.startsWith(PREFIXO_DISCIPLINA)) {
      const g = v.slice(PREFIXO_DISCIPLINA.length);
      const ids = materiasSem.filter((m) => m.grupo === g).map((m) => m.id);
      setMateria({ materiaId: ids[0] ?? 0, nome: g, materiaIds: ids });
    } else if (v === SEMESTRE_TODO) setMateria({ materiaId: materiasSem[0]?.id ?? 0, nome: semestreNome ?? "Semestre", materiaIds: materiasSem.map((m) => m.id) });
    else { const m = opcoesMateria.find((x) => String(x.id) === v); if (m) setMateria({ materiaId: m.id, nome: m.nome }); }
  };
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
        {([[false, "Treino rápido", "Uma matéria, um tema, uma área ou tudo. Gabarito a cada questão."], [true, "Simulado", "Distribuição da prova-alvo, cronômetro opcional; gabarito só no fim."]] as const).map(([sim, rotulo, dica]) => (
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
        {usandoMateria && (
          <div className="flex items-center gap-3">
            <Selecao className="min-w-64" value={valorMateria} onChange={(e) => escolherMateria(e.target.value)} aria-label="Matéria">
              {materiasSem.length > 1 && <option value={SEMESTRE_TODO}>Todas as matérias de {semestreNome ?? "seu semestre"}</option>}
              {disciplinas.map((g) => <option key={g} value={PREFIXO_DISCIPLINA + g}>{g} (todos os rodízios)</option>)}
              {opcoesMateria.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </Selecao>
            <span className="num text-sm text-apagado">{naMateria ?? "…"} questões</span>
          </div>
        )}
        {!simulado && fonte === "tema" && <BuscaTema temas={topicos} setTemas={setTopicos} />}
        {!simulado && fonte === "area" && (() => {
          const doSemestre = new Set(areasDoSemestre.map(repo.normalizar));
          const todas = Object.entries(contagem).sort((a, b) => a[0].localeCompare(b[0]));
          const sem = todas.filter(([e]) => doSemestre.has(repo.normalizar(e)));
          const outras = todas.filter(([e]) => !doSemestre.has(repo.normalizar(e)));
          const chip = ([e, n]: [string, number]) => {
            const ativo = especialidades.includes(e);
            return (
              <button key={e} aria-pressed={ativo} onClick={() => setEspecialidades(ativo ? especialidades.filter((x) => x !== e) : [...especialidades, e])} className={chipCls(ativo)}>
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
              {(verOutras || outras.some(([e]) => especialidades.includes(e)))
                ? <><span className="lbl block pt-1">Outras áreas</span><div className="flex flex-wrap gap-2">{outras.map(chip)}</div></>
                : <button className="text-xs font-medium text-tinta-2 hover:underline" onClick={() => setVerOutras(true)}>Mostrar as outras {outras.length} áreas</button>}
            </div>
          );
        })()}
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
          <Botao variante="acento" disabled={!pronto} onClick={comecar}>Começar</Botao>
        </div>
        <Erro mensagem={erro} />
      </div>
    </div>
  );
}
