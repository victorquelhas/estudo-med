import { useCallback, useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import * as repo from "../db/repo";
import type { ProvaAlvo } from "../db/repo";
import * as bq from "../db/questoes";
import type { Questao } from "../db/questoes";
import { abrirBancoQuestoes, bancoInstalado, instalarBanco } from "../db/tauri";
import type { Db } from "../db/tipos";
import { useAcao, useBanco } from "../contexto";
import { Botao, Campo, Erro } from "../components/ui";
import { escolherQuestoes, montarSimulado, perfilCombinado, type Candidata } from "../simulado/planejar";
import presets from "../db/presets-provas.json";
import type { PerfilProva } from "../simulado/perfil";

type Modo = "tema" | "area" | "tudo" | "simulado";
type Cand = Candidata & { ref: string };
type Resposta = { questao: Questao; especialidade: string; resposta: string | null; acertou: boolean };

const MODOS: { id: Modo; rotulo: string; dica: string }[] = [
  { id: "tema", rotulo: "Por tema", dica: "Um ou mais tópicos, misturados." },
  { id: "area", rotulo: "Por área", dica: "Uma ou mais especialidades." },
  { id: "tudo", rotulo: "De tudo", dica: "Todas as especialidades." },
  { id: "simulado", rotulo: "Simulado", dica: "Distribuição da prova-alvo; gabarito só no fim." },
];
const NACIONAL = (presets.presets as unknown as PerfilProva[]).find((p) => p.id === "enamed")!;

export function PaginaQuestoes({ temasIniciais = [] }: { temasIniciais?: { especialidade: string; topico: string }[] }) {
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
          Escolha o arquivo <span className="font-medium text-tinta">questoes.sqlite</span> (pasta banco-questoes do projeto). O app copia o arquivo para a pasta dele no Mac e funciona sem internet. Isso é feito uma vez só.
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
  return <Treino banco={estado} temasIniciais={temasIniciais} />;
}

function Treino({ banco, temasIniciais }: { banco: Db; temasIniciais: { especialidade: string; topico: string }[] }) {
  const db = useBanco();
  const { erro, setErro, rodar } = useAcao();
  const [modo, setModo] = useState<Modo>("tema");
  const [total, setTotal] = useState(20);
  const [alvos, setAlvos] = useState<ProvaAlvo[]>([]);
  const [priorizar, setPriorizar] = useState(true);
  const [contagem, setContagem] = useState<Record<string, number>>({});
  const [especialidades, setEspecialidades] = useState<string[]>([]);
  const [topicos, setTopicos] = useState<{ especialidade: string; topico: string }[]>(temasIniciais);
  const [sessao, setSessao] = useState<{ modo: Modo; questoes: Cand[]; porOrigem: { propria: number; irmas: number; outras: number } } | null>(null);

  useEffect(() => {
    void repo.obterProvasAlvo(db).then(setAlvos);
    void repo.obterAjustes(db).then((a) => setPriorizar(a.priorizarBancasNoTema));
    void bq.contarPorEspecialidade(banco).then(setContagem);
  }, [db, banco]);

  const perfis = alvos.map((a) => a.perfil);
  const totalBanco = Object.values(contagem).reduce((s, n) => s + n, 0);

  const comecar = () => rodar(async () => {
    const feitas = await bq.questoesFeitas(db);
    const filtro = modo === "tema" ? { topicos } : modo === "area" ? { especialidades } : {};
    const cands = (await bq.listarCandidatas(banco, filtro)).map((c) => ({ ...c, jaFeita: feitas.has(c.ref) }));
    if (cands.length === 0) { setErro("Nenhuma questão com esse filtro."); return; }
    if (modo === "simulado") {
      const perfil = perfilCombinado(perfis) ?? NACIONAL;
      const r = montarSimulado(perfil, cands, { total });
      setSessao({ modo, questoes: r.questoes as Cand[], porOrigem: r.porOrigem });
    } else {
      // Por tema/área/tudo: bancas-alvo primeiro, a menos que o usuário tenha escolhido "só pelo tema" nos Ajustes.
      const r = escolherQuestoes(priorizar ? perfis : [], cands, total);
      setSessao({ modo, questoes: r.questoes as Cand[], porOrigem: r.porOrigem });
    }
  });

  if (sessao) return <Sessao banco={banco} {...sessao} aoSair={() => setSessao(null)} />;

  const pronto = modo === "tema" ? topicos.length > 0 : modo === "area" ? especialidades.length > 0 : true;

  return (
    <div className="mx-auto max-w-4xl p-8">
      <header className="mb-6">
        <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Questões</h1>
        <p className="text-sm text-apagado">
          <span className="num">{totalBanco.toLocaleString("pt-BR")}</span> questões no banco.{" "}
          {modo !== "simulado" && !priorizar ? "Só pelo tema (bancas-alvo desligadas nos Ajustes)." : alvos.length ? <>Puxando primeiro: <span className="font-medium text-tinta">{alvos.map((a) => a.nome).join(", ")}</span> e bancas irmãs.</> : "Sem preferência de banca."}
        </p>
      </header>

      <div className="mb-5 grid grid-cols-4 gap-2">
        {MODOS.map((m) => (
          <button key={m.id} onClick={() => setModo(m.id)} aria-pressed={modo === m.id}
            className={`rounded-xl border p-3 text-left ${modo === m.id ? "border-tinta bg-superficie shadow-sm" : "border-linha hover:bg-realce"}`}>
            <span className="block font-semibold">{m.rotulo}</span>
            <span className="text-xs text-apagado">{m.dica}</span>
          </button>
        ))}
      </div>

      <div className="space-y-4 rounded-xl border border-linha bg-superficie p-5">
        {modo === "tema" && <EscolhaTemas topicos={topicos} setTopicos={setTopicos} />}
        {modo === "area" && (
          <div className="flex flex-wrap gap-2">
            {Object.entries(contagem).sort((a, b) => a[0].localeCompare(b[0])).map(([e, n]) => {
              const ativo = especialidades.includes(e);
              return (
                <button key={e} aria-pressed={ativo} onClick={() => setEspecialidades(ativo ? especialidades.filter((x) => x !== e) : [...especialidades, e])}
                  className={`h-8 rounded-full px-3.5 text-sm ${ativo ? "bg-tinta text-superficie" : "border border-borda-campo text-tinta-2 hover:bg-realce"}`}>
                  {e} <span className="num opacity-60">{n}</span>
                </button>
              );
            })}
          </div>
        )}
        {modo === "simulado" && (
          <p className="text-sm text-apagado">
            {alvos.length ? `Distribuição de ${alvos.map((a) => a.nome).join(" + ")}.` : "Sem prova-alvo: usa a distribuição nacional (ENAMED/Revalida)."} Escolha as provas em Provas-alvo.
          </p>
        )}
        <div className="flex items-center gap-3">
          <span className="lbl">Quantas</span>
          {[10, 20, 50, 100].map((n) => (
            <button key={n} onClick={() => setTotal(n)} aria-pressed={total === n}
              className={`num h-8 w-12 rounded-full text-sm ${total === n ? "bg-tinta text-superficie" : "border border-borda-campo hover:bg-realce"}`}>{n}</button>
          ))}
          <div className="flex-1" />
          <Botao variante="acento" disabled={!pronto} onClick={comecar}>Começar</Botao>
        </div>
        <Erro mensagem={erro} />
      </div>
    </div>
  );
}

function EscolhaTemas({ topicos, setTopicos }: { topicos: { especialidade: string; topico: string }[]; setTopicos: (t: { especialidade: string; topico: string }[]) => void }) {
  const db = useBanco();
  const [termo, setTermo] = useState("");
  const [res, setRes] = useState<{ id: number; nome: string; caminho: string; pai_id: number | null }[]>([]);
  useEffect(() => {
    let vivo = true;
    if (termo.trim().length < 2) { setRes([]); return; }
    void repo.buscarTopicos(db, termo, 10).then((r) => vivo && setRes(r.filter((t) => t.pai_id !== null)));
    return () => { vivo = false; };
  }, [db, termo]);
  return (
    <div>
      <Campo className="w-full" placeholder="Buscar tema (ex.: síncope, pré-natal)" value={termo} onChange={(e) => setTermo(e.target.value)} />
      {res.length > 0 && (
        <ul className="mt-1 rounded-lg border border-linha bg-superficie p-1 text-sm">
          {res.map((t) => (
            <li key={t.id}>
              <button className="w-full rounded-md px-2 py-1.5 text-left hover:bg-realce" onClick={() => {
                const especialidade = t.caminho.split(" › ")[0];
                if (!topicos.some((x) => x.especialidade === especialidade && x.topico === t.nome)) setTopicos([...topicos, { especialidade, topico: t.nome }]);
                setTermo("");
              }}>{t.caminho}</button>
            </li>
          ))}
        </ul>
      )}
      {topicos.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {topicos.map((t) => (
            <span key={t.especialidade + t.topico} className="inline-flex h-8 items-center gap-2 rounded-full bg-tinta pl-3.5 pr-2 text-sm text-superficie">
              {t.topico} <span className="opacity-60">{t.especialidade}</span>
              <button aria-label="Tirar" className="h-5 w-5 rounded-full hover:bg-tinta-2" onClick={() => setTopicos(topicos.filter((x) => x !== t))}>×</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Sessao({ banco, modo, questoes, porOrigem, aoSair }: { banco: Db; modo: Modo; questoes: Cand[]; porOrigem: { propria: number; irmas: number; outras: number }; aoSair: () => void }) {
  const db = useBanco();
  const [i, setI] = useState(0);
  const [q, setQ] = useState<Questao | null>(null);
  const [escolha, setEscolha] = useState<string | null>(null);
  const [respostas, setRespostas] = useState<Resposta[]>([]);
  const simulado = modo === "simulado";
  const fim = i >= questoes.length;
  const atual = questoes[i];

  useEffect(() => {
    if (fim) return;
    setQ(null); setEscolha(null);
    void bq.obterQuestao(banco, atual.id).then(setQ);
  }, [banco, atual, fim]);

  const responder = async (letra: string | null) => {
    if (!q || escolha !== null) return;
    const acertou = !!letra && letra === q.gabarito;
    await bq.registrarTentativa(db, { ref: q.ref, banca: q.banca, especialidade: atual.especialidade, resposta: letra, acertou, modo });
    setRespostas((r) => [...r, { questao: q, especialidade: atual.especialidade, resposta: letra, acertou }]);
    setEscolha(letra ?? "");
    if (simulado) setI(i + 1);
  };

  if (fim) return <Resultado respostas={respostas} porOrigem={porOrigem} aoSair={aoSair} />;
  const revelar = !simulado && escolha !== null;

  return (
    <div className="mx-auto max-w-3xl p-8">
      <div className="mb-4 flex items-center gap-3">
        <Botao variante="fantasma" onClick={aoSair}>← Sair</Botao>
        <span className="num text-sm text-apagado">{i + 1} de {questoes.length}</span>
        <span className="h-1.5 flex-1 rounded-full bg-linha-suave"><span className="block h-1.5 rounded-full bg-grafite" style={{ width: `${(i / questoes.length) * 100}%` }} /></span>
        {simulado && <Botao variante="secundario" onClick={() => setI(questoes.length)}>Encerrar</Botao>}
      </div>
      {!q ? <p className="text-apagado">Carregando…</p> : (
        <article className="rounded-xl border border-linha bg-superficie p-6">
          <header className="mb-4 flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-sm font-semibold ${q.banca ? "bg-tinta text-superficie" : "bg-linha-suave text-apagado"}`}>
              {q.banca ?? "Banca não informada"}{q.ano ? ` · ${q.ano}` : ""}
            </span>
            {(q.topicos.length ? q.topicos : [atual.caminho]).map((t) => <span key={t} className="text-xs text-apagado">{t}</span>)}
          </header>
          <p className="whitespace-pre-line leading-relaxed">{q.enunciado}</p>
          {q.tem_imagem === 1 && <p className="mt-3 rounded-lg bg-linha-suave px-3 py-2 text-xs text-apagado">Esta questão tem imagem, que ainda não foi extraída do PDF.</p>}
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
                      <span className="font-semibold">{a.letra}</span><span>{a.texto}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          {revelar && (
            <div className="mt-5 flex items-center justify-between">
              <p className={`text-sm font-semibold ${q.gabarito && escolha === q.gabarito ? "text-acerto" : "text-acento-texto"}`}>
                {q.gabarito ? (escolha === q.gabarito ? "Acertou." : `Gabarito: ${q.gabarito}.`) : "Sem gabarito no banco (anulada ou discursiva)."}
              </p>
              <Botao onClick={() => setI(i + 1)}>{i + 1 < questoes.length ? "Próxima" : "Ver resultado"}</Botao>
            </div>
          )}
        </article>
      )}
    </div>
  );
}

function Resultado({ respostas, porOrigem, aoSair }: { respostas: Resposta[]; porOrigem: { propria: number; irmas: number; outras: number }; aoSair: () => void }) {
  const acertos = respostas.filter((r) => r.acertou).length;
  const porEsp = useMemo(() => {
    const m = new Map<string, { feitas: number; acertos: number }>();
    for (const r of respostas) { const x = m.get(r.especialidade) ?? { feitas: 0, acertos: 0 }; x.feitas++; if (r.acertou) x.acertos++; m.set(r.especialidade, x); }
    return [...m.entries()].sort((a, b) => b[1].feitas - a[1].feitas);
  }, [respostas]);
  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="text-[32px] font-semibold tracking-tight">Resultado</h1>
      <p className="num mt-1 text-lg">{acertos} de {respostas.length} ({respostas.length ? Math.round((acertos / respostas.length) * 100) : 0}%)</p>
      <p className="mt-1 text-xs text-apagado">Origem das questões: {porOrigem.propria} das provas-alvo, {porOrigem.irmas} de bancas irmãs, {porOrigem.outras} de outras bancas.</p>
      {porEsp.length > 0 && <ul className="mt-5 space-y-1 rounded-xl border border-linha bg-superficie p-5 text-sm">
        {porEsp.map(([e, x]) => <li key={e} className="flex justify-between"><span>{e || "Sem especialidade"}</span><span className="num">{x.acertos}/{x.feitas}</span></li>)}
      </ul>}
      <ol className="mt-5 space-y-2">
        {respostas.map((r, k) => (
          <li key={k} className="rounded-lg border border-linha bg-superficie px-4 py-3 text-sm">
            <span className={`mr-2 font-semibold ${r.acertou ? "text-acerto" : "text-acento-texto"}`}>{r.acertou ? "✓" : "✗"}</span>
            <span className="font-medium">{r.questao.banca ?? "Banca não informada"}{r.questao.ano ? ` · ${r.questao.ano}` : ""}</span>
            <span className="text-apagado"> · sua resposta {r.resposta ?? "—"}, gabarito {r.questao.gabarito ?? "—"}</span>
            <p className="mt-1 line-clamp-2 text-apagado">{r.questao.enunciado}</p>
          </li>
        ))}
      </ol>
      <Botao className="mt-6" onClick={aoSair}>Voltar</Botao>
    </div>
  );
}
