import { useCallback, useEffect, useState } from "react";
import * as repo from "../db/repo";
import type { Db, Materia, NoTopico, Semestre, Topico, TopicoDaMateria } from "../db/tipos";
import * as mt from "../db/materias";
import type { Card } from "../db/flashcards";
import { textoPuro } from "../flashcards/html";
import { EditorQuestao } from "../components/QuestoesDoTema";
import { ImportarPlano } from "../components/ImportarPlano";
import * as bb from "../db/biblioteca";
import { LinhaMaterial, adicionarArquivos, escolherArquivos } from "./Biblioteca";
import { useAcao, useBanco, useBancoQuestoes } from "../contexto";
import { Botao, BotaoApagar, Campo, Erro, Selecao, dataBr } from "../components/ui";
import { SeletorTopico } from "../components/SeletorTopico";

/** Avisa a barra lateral para atualizar o resumo do semestre atual. */
const avisarMudanca = () => window.dispatchEvent(new Event("semestre-mudou"));

export function PaginaSemestres({ materiaInicial = null }: { materiaInicial?: number | null } = {}) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [semestres, setSemestres] = useState<Semestre[]>([]);
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const [atualId, setAtualId] = useState<number | null>(null);
  const [novo, setNovo] = useState({ nome: "", inicio: "", fim: "" });

  const carregar = useCallback(async () => {
    const lista = await repo.listarSemestres(db);
    const atualDoBanco = (await repo.obterSemestreAtual(db))?.id ?? null;
    setSemestres(lista);
    setAtualId(atualDoBanco);
    setSelecionado((sel) => (sel && lista.some((s) => s.id === sel) ? sel : atualDoBanco));
    avisarMudanca();
  }, [db]);

  useEffect(() => { void carregar(); }, [carregar]);

  const criar = () =>
    rodar(async () => {
      const id = await repo.criarSemestre(db, novo.nome, novo.inicio, novo.fim);
      setNovo({ nome: "", inicio: "", fim: "" });
      await carregar();
      setSelecionado(id);
    });

  const atual = semestres.find((s) => s.id === selecionado) ?? null;

  return (
    <div className="flex h-full">
      <aside className="w-72 shrink-0 border-r border-linha bg-fundo p-5">
        <h2 className="lbl mb-3 block">Semestres</h2>
        <ul className="mb-4 space-y-1">
          {semestres.map((s) => (
            <li key={s.id}>
              <button onClick={() => setSelecionado(s.id)} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${s.id === selecionado ? "bg-tinta font-medium text-superficie [&_.num]:text-superficie/70" : "hover:bg-realce"}`}>
                <span className="flex items-center justify-between">{s.nome}{s.id === atualId && <span className="lbl !text-inherit opacity-70">Atual</span>}</span>
                {s.inicio && <span className="num block text-xs text-apagado">{dataBr(s.inicio)} – {dataBr(s.fim)}</span>}
              </button>
            </li>
          ))}
          {semestres.length === 0 && <li className="text-sm text-apagado">Nenhum semestre ainda.</li>}
        </ul>
        <div className="space-y-2 border-t border-linha pt-4">
          <Campo className="w-full" placeholder="Novo semestre (ex.: 2027.1)" value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} onKeyDown={(e) => e.key === "Enter" && criar()} />
          <label className="flex items-center justify-between gap-2 text-xs text-apagado">Início
            <Campo type="date" className="w-40" value={novo.inicio} onChange={(e) => setNovo({ ...novo, inicio: e.target.value })} />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-apagado">Fim
            <Campo type="date" className="w-40" value={novo.fim} onChange={(e) => setNovo({ ...novo, fim: e.target.value })} />
          </label>
          <Botao className="w-full" onClick={criar} disabled={!novo.nome.trim()}>Criar semestre</Botao>
          <Erro mensagem={erro} />
        </div>
      </aside>
      <section className="flex-1 overflow-auto p-8">
        {atual ? <DetalheSemestre key={atual.id} semestre={atual} ehAtual={atual.id === atualId} aoMudar={carregar} materiaInicial={materiaInicial} /> : (
          <div className="mx-auto mt-24 max-w-md text-center text-apagado">
            <p className="text-lg font-medium text-tinta-2">Comece criando um semestre</p>
            <p className="mt-2 text-sm">Depois adicione as matérias e os tópicos de cada uma. Eles vão organizar as questões, os flashcards e os materiais.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function DetalheSemestre({ semestre, ehAtual, aoMudar, materiaInicial }: { semestre: Semestre; ehAtual: boolean; aoMudar: () => Promise<void>; materiaInicial: number | null }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [materias, setMaterias] = useState<Materia[]>([]);
  const [especialidades, setEspecialidades] = useState<Topico[]>([]);
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState({ nome: semestre.nome, inicio: semestre.inicio ?? "", fim: semestre.fim ?? "" });
  const [nova, setNova] = useState({ nome: "", especialidade: "" });
  const [aberta, setAberta] = useState<number | null>(materiaInicial);
  const [plano, setPlano] = useState(false);

  const carregar = useCallback(async () => {
    setMaterias(await repo.listarMaterias(db, semestre.id));
    avisarMudanca();
  }, [db, semestre.id]);

  useEffect(() => {
    void carregar();
    void repo.listarEspecialidades(db).then(setEspecialidades);
  }, [carregar, db]);

  const criarMateria = () =>
    rodar(async () => {
      const id = await repo.criarMateria(db, semestre.id, nova.nome, nova.especialidade ? Number(nova.especialidade) : null);
      setNova({ nome: "", especialidade: "" });
      await carregar();
      setAberta(id);
    });

  // Ao escolher a especialidade, sugere o nome dela para a matéria.
  const escolherEspecialidade = (valor: string) => {
    const nome = especialidades.find((e) => String(e.id) === valor)?.nome ?? "";
    setNova((n) => ({ especialidade: valor, nome: n.nome || nome }));
  };

  return (
    <div className="mx-auto max-w-4xl">
      <header className="mb-6 flex items-start justify-between gap-4">
        {editando ? (
          <div className="flex flex-wrap items-center gap-2">
            <Campo value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            <Campo type="date" value={form.inicio} onChange={(e) => setForm({ ...form, inicio: e.target.value })} />
            <Campo type="date" value={form.fim} onChange={(e) => setForm({ ...form, fim: e.target.value })} />
            <Botao onClick={() => rodar(async () => { await repo.editarSemestre(db, semestre.id, form.nome, form.inicio, form.fim); setEditando(false); await aoMudar(); })}>Salvar</Botao>
            <Botao variante="fantasma" onClick={() => setEditando(false)}>Cancelar</Botao>
          </div>
        ) : (
          <div>
            <span className="lbl">{ehAtual ? "Semestre atual" : "Outro semestre"}</span>
            <h1 className="text-[32px] font-semibold leading-tight tracking-tight">{semestre.nome}</h1>
            <p className="text-sm text-apagado">
              {semestre.inicio ? `${dataBr(semestre.inicio)} a ${dataBr(semestre.fim)}` : "Sem datas"} · {materias.length} {materias.length === 1 ? "matéria" : "matérias"}
            </p>
          </div>
        )}
        {!editando && (
          <div className="flex gap-1">
            {!ehAtual && <Botao variante="secundario" onClick={() => rodar(async () => { await repo.definirSemestreAtual(db, semestre.id); await aoMudar(); })}>Tornar o semestre atual</Botao>}
            <Botao variante="fantasma" onClick={() => setEditando(true)}>Editar</Botao>
            <BotaoApagar rotulo="Apagar semestre" aviso="Apaga as matérias deste semestre; os tópicos ficam." aoConfirmar={() => rodar(async () => { await repo.apagarSemestre(db, semestre.id); await aoMudar(); })} />
          </div>
        )}
      </header>

      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-linha bg-superficie p-4">
        <Selecao value={nova.especialidade} onChange={(e) => escolherEspecialidade(e.target.value)}>
          <option value="">Especialidade (opcional)</option>
          {especialidades.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </Selecao>
        <Campo className="min-w-60 flex-1" placeholder="Nome da matéria (ex.: Clínica Médica I)" value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} onKeyDown={(e) => e.key === "Enter" && criarMateria()} />
        <Botao onClick={criarMateria} disabled={!nova.nome.trim()}>Adicionar matéria</Botao>
        <Botao variante="secundario" onClick={() => setPlano(!plano)}>{plano ? "Fechar plano" : "Importar plano de estudos"}</Botao>
      </div>
      {plano && <ImportarPlano semestreId={semestre.id} aoTerminar={async () => { setPlano(false); await carregar(); }} />}
      <Erro mensagem={erro} />

      <div className="space-y-3">
        {materias.map((m) => (
          <CartaoMateria key={m.id} materia={m} especialidades={especialidades} aberta={aberta === m.id} aoAlternar={() => setAberta(aberta === m.id ? null : m.id)} aoMudar={carregar} />
        ))}
      </div>
    </div>
  );
}

type Aba = "temas" | "questoes" | "cards" | "materiais";

function CartaoMateria({ materia, especialidades, aberta, aoAlternar, aoMudar }: { materia: Materia; especialidades: Topico[]; aberta: boolean; aoAlternar: () => void; aoMudar: () => Promise<void> }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const { erro, rodar } = useAcao();
  const [aba, setAba] = useState<Aba>("temas");
  const [topicos, setTopicos] = useState<TopicoDaMateria[]>([]);
  const [escolhendo, setEscolhendo] = useState(false);
  const [dataNova, setDataNova] = useState("");
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState({ nome: materia.nome, especialidade: materia.especialidade_id ? String(materia.especialidade_id) : "" });

  const carregar = useCallback(async () => {
    setTopicos(await repo.listarTopicosDaMateria(db, materia.id));
  }, [db, materia.id]);

  useEffect(() => { if (aberta) void carregar(); }, [aberta, carregar]);

  const mudou = async () => { await carregar(); await aoMudar(); };

  return (
    <article className="rounded-xl border border-linha bg-superficie">
      <button onClick={aoAlternar} className="flex w-full items-center justify-between px-5 py-4 text-left">
        <span>
          <span className="text-[15px] font-semibold">{materia.nome}</span>
          {materia.especialidade_nome && <span className="ml-2 rounded-full border border-contorno px-2 py-0.5 text-xs text-tinta-2">{materia.especialidade_nome}</span>}
        </span>
        <span className="num text-xs text-apagado">{materia.total_topicos} {materia.total_topicos === 1 ? "tema" : "temas"} {aberta ? "▴" : "▾"}</span>
      </button>
      {aberta && (
        <div className="space-y-3 border-t border-linha-suave px-5 py-4">
          <div className="flex gap-1">
            {([["temas", "Temas"], ["questoes", "Questões"], ["cards", "Cards"], ["materiais", "Materiais"]] as [Aba, string][]).map(([id, r]) => (
              <button key={id} onClick={() => setAba(id)} aria-pressed={aba === id}
                className={`h-8 rounded-full px-3.5 text-sm ${aba === id ? "bg-tinta text-superficie" : "text-tinta-2 hover:bg-realce"}`}>{r}</button>
            ))}
            <div className="flex-1" />
            <Botao variante="secundario" className="whitespace-nowrap" onClick={() => praticarMateria(materia.id, materia.nome)}title="Fazer questões só desta matéria">Praticar</Botao>
            <Botao variante="secundario" className="whitespace-nowrap" onClick={() => revisarMateria(materia.id, materia.nome)}title="Revisar os flashcards desta matéria">Revisar cards</Botao>
          </div>
          <Erro mensagem={erro} />

          {aba === "temas" && (
            <>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <SeletorTopico
                    jaLigados={new Set(topicos.map((t) => t.topico_id))}
                    aoEscolher={(t) => rodar(async () => { await repo.ligarTopico(db, materia.id, t.id, dataNova); await mudou(); })}
                    aoCriar={(nome) => rodar(async () => { await repo.criarTopicoNaMateria(db, materia.id, nome, dataNova); await mudou(); })}
                  />
                </div>
                <Campo type="date" title="Data da aula (opcional)" value={dataNova} onChange={(e) => setDataNova(e.target.value)} />
                <Botao variante={escolhendo ? "primario" : "secundario"} onClick={() => setEscolhendo(!escolhendo)}>{escolhendo ? "Pronto" : "Escolher na árvore"}</Botao>
              </div>
              {escolhendo && <ArvoreTemas materiaId={materia.id} especialidadeId={materia.especialidade_id} ligados={new Set(topicos.map((t) => t.topico_id))} banco={banco} aoMudar={mudou} />}
              {topicos.length === 0 ? (
                <p className="text-sm text-apagado">Nenhum tema ainda. Busque acima, escolha na árvore do banco ou importe o plano de estudos.</p>
              ) : (
                <ul className="divide-y divide-linha-suave">
                  {topicos.map((t) => (
                    <li key={t.topico_id} className="flex items-center gap-3 py-1.5 text-sm">
                      <span className="flex-1">{t.caminho}</span>
                      <Campo type="date" className="text-xs" title="Data da aula" value={t.data_aula ?? ""} onChange={(e) => rodar(async () => { await repo.definirDataAula(db, materia.id, t.topico_id, e.target.value); await carregar(); })} />
                      <Botao variante="secundario" title="Fazer questões deste tema" onClick={() => praticar([t.caminho])}>Questões</Botao>
                      <Botao variante="fantasma" title="Tirar da matéria" onClick={() => rodar(async () => { await repo.desligarTopico(db, materia.id, t.topico_id); await mudou(); })}>Remover</Botao>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {aba === "questoes" && (banco ? <QuestoesDaMateria materiaId={materia.id} banco={banco} /> : <p className="text-sm text-apagado">Instale o banco de questões na tela Questões.</p>)}
          {aba === "cards" && <CardsDaMateria materiaId={materia.id} />}
          {aba === "materiais" && <MateriaisDaMateria materiaId={materia.id} />}

          <div className="flex items-center justify-end gap-1 border-t border-linha-suave pt-2">
            {editando ? (
              <>
                <Selecao value={form.especialidade} onChange={(e) => setForm({ ...form, especialidade: e.target.value })}>
                  <option value="">Sem especialidade</option>
                  {especialidades.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                </Selecao>
                <Campo value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
                <Botao onClick={() => rodar(async () => { await repo.editarMateria(db, materia.id, form.nome, form.especialidade ? Number(form.especialidade) : null); setEditando(false); await aoMudar(); })}>Salvar</Botao>
                <Botao variante="fantasma" onClick={() => setEditando(false)}>Cancelar</Botao>
              </>
            ) : (
              <>
                <Botao variante="fantasma" onClick={() => setEditando(true)}>Editar matéria</Botao>
                <BotaoApagar rotulo="Apagar matéria" aoConfirmar={() => rodar(async () => { await repo.apagarMateria(db, materia.id); await aoMudar(); })} />
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

/** Árvore de especialidades e temas do banco, com caixas para ligar/desligar e quantas questões e cards cada tema tem. */
function ArvoreTemas({ materiaId, especialidadeId, ligados, banco, aoMudar }: { materiaId: number; especialidadeId: number | null; ligados: Set<number>; banco: Db | null; aoMudar: () => Promise<void> }) {
  const db = useBanco();
  const [arvore, setArvore] = useState<NoTopico[]>([]);
  const [abertas, setAbertas] = useState<Set<number>>(new Set(especialidadeId ? [especialidadeId] : []));
  const [nq, setNq] = useState<Map<string, number>>(new Map());
  const [nc, setNc] = useState<Map<number, number>>(new Map());
  useEffect(() => {
    void repo.listarTopicos(db).then((t) => setArvore(repo.montarArvore(t)));
    void mt.cardsPorTopico(db).then(setNc);
    if (banco) void mt.questoesPorTema(banco).then(setNq);
  }, [db, banco]);
  const contar = (esp: string, t: NoTopico) => (nq.size ? String(nq.get(`${esp} › ${t.nome}`.normalize("NFC")) ?? 0) : "…");
  const alternar = async (t: NoTopico) => {
    if (ligados.has(t.id)) await repo.desligarTopico(db, materiaId, t.id); else await repo.ligarTopico(db, materiaId, t.id);
    await aoMudar();
  };
  const ligarTodos = async (e: NoTopico, ligar: boolean) => {
    for (const t of e.filhos) { if (ligar && !ligados.has(t.id)) await repo.ligarTopico(db, materiaId, t.id); if (!ligar && ligados.has(t.id)) await repo.desligarTopico(db, materiaId, t.id); }
    await aoMudar();
  };
  return (
    <ul className="max-h-96 overflow-auto rounded-lg border border-linha-suave p-1 text-sm">
      {arvore.map((e) => {
        const marcados = e.filhos.filter((t) => ligados.has(t.id)).length;
        const aberta = abertas.has(e.id);
        return (
          <li key={e.id}>
            <div className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-realce">
              <button className="w-4 text-apagado" onClick={() => setAbertas((s) => { const n = new Set(s); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); return n; })}>{aberta ? "▾" : "▸"}</button>
              <span className="flex-1 font-medium">{e.nome}</span>
              {marcados > 0 && <span className="num text-xs text-acento-texto">{marcados} marcados</span>}
              {aberta && <Botao variante="fantasma" className="h-7 text-xs" onClick={() => void ligarTodos(e, marcados < e.filhos.length)}>{marcados < e.filhos.length ? "Marcar todos" : "Desmarcar todos"}</Botao>}
            </div>
            {aberta && (
              <ul className="pb-1">
                {e.filhos.map((t) => (
                  <li key={t.id}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-md py-1 pl-9 pr-2 hover:bg-realce">
                      <input type="checkbox" className="accent-tinta" checked={ligados.has(t.id)} onChange={() => void alternar(t)} />
                      <span className="flex-1">{t.nome}</span>
                      <span className="num text-xs text-apagado">{banco ? `${contar(e.nome, t)} questões` : ""}{nc.get(t.id) ? ` · ${nc.get(t.id)} cards` : ""}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function QuestoesDaMateria({ materiaId, banco }: { materiaId: number; banco: Db }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [lista, setLista] = useState<mt.Cand[] | null>(null);
  const [removidas, setRemovidas] = useState<mt.Cand[]>([]);
  const [verRemovidas, setVerRemovidas] = useState(false);
  const [textos, setTextos] = useState<Map<number, string>>(new Map());
  const [termo, setTermo] = useState("");
  const [achadas, setAchadas] = useState<Awaited<ReturnType<typeof mt.buscarQuestoes>>>([]);
  const [limite, setLimite] = useState(30);
  const [aberta, setAberta] = useState<number | null>(null);
  // Busca só depois de uma pausa na digitação, e ignora respostas atrasadas.
  useEffect(() => {
    if (termo.trim().length < 3) { setAchadas([]); return; }
    let vivo = true;
    const t = setTimeout(() => void mt.buscarQuestoes(banco, termo).then((r) => vivo && setAchadas(r)), 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [termo, banco]);

  const carregar = useCallback(async () => {
    const [l, r] = await Promise.all([mt.questoesDaMateria(db, banco, materiaId), mt.questoesRemovidas(db, banco, materiaId)]);
    setLista(l); setRemovidas(r);
  }, [db, banco, materiaId]);
  useEffect(() => { void carregar(); }, [carregar]);
  // Enunciado só das que aparecem na tela.
  const visiveis = verRemovidas ? removidas : (lista ?? []).slice(0, limite);
  useEffect(() => {
    const faltam = visiveis.filter((c) => !textos.has(c.id));
    if (!faltam.length) return;
    void banco.select<{ id: number; enunciado: string }>(`SELECT id, substr(enunciado, 1, 220) AS enunciado FROM questoes WHERE id IN (${faltam.map(() => "?").join(",")})`, faltam.map((c) => c.id))
      .then((r) => setTextos((m) => { const n = new Map(m); for (const x of r) n.set(x.id, x.enunciado); return n; }));
  }, [visiveis, textos, banco]);

  if (!lista) return <p className="text-sm text-apagado">Carregando…</p>;
  const linha = (c: mt.Cand, acao: React.ReactNode) => (
    <li key={c.id} className="py-1.5">
      {aberta === c.id ? <EditorQuestao banco={banco} id={c.id} aoFechar={async () => { setAberta(null); setTextos(new Map()); await carregar(); }} /> : (
        <div className="flex items-center gap-3 text-sm">
          <span className="w-24 shrink-0 text-xs font-semibold">{c.banca || "—"}{c.ano ? ` ${c.ano}` : ""}</span>
          <button className="min-w-0 flex-1 truncate text-left text-tinta-2 hover:text-tinta" onClick={() => setAberta(c.id)}>{textos.get(c.id) ?? "…"}</button>
          {acao}
        </div>
      )}
    </li>
  );
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Campo className="flex-1" placeholder="Adicionar questões: busque por palavras do enunciado" value={termo}
          onChange={(e) => setTermo(e.target.value)} />
        <button onClick={() => setVerRemovidas(!verRemovidas)} className={`text-sm ${verRemovidas ? "font-semibold" : "text-apagado"} hover:text-tinta`}>Removidas ({removidas.length})</button>
      </div>
      {achadas.length > 0 && (
        <ul className="divide-y divide-linha-suave rounded-lg border border-linha p-2">
          {achadas.map((q) => {
            const ja = lista.some((c) => c.ref === q.ref);
            return (
              <li key={q.id} className="flex items-center gap-3 py-1.5 text-sm">
                <span className="w-24 shrink-0 text-xs font-semibold">{q.banca ?? "—"}{q.ano ? ` ${q.ano}` : ""}</span>
                <span className="min-w-0 flex-1 truncate">{q.enunciado}</span>
                {ja ? <span className="text-xs text-apagado">já está</span> : <Botao variante="secundario" onClick={() => rodar(async () => { await mt.ajustarQuestao(db, materiaId, q.ref, true); await carregar(); })}>Adicionar</Botao>}
              </li>
            );
          })}
        </ul>
      )}
      <Erro mensagem={erro} />
      <p className="lbl">{verRemovidas ? `${removidas.length} ${removidas.length === 1 ? "removida" : "removidas"} desta matéria` : `${lista.length} ${lista.length === 1 ? "questão" : "questões"} nesta matéria`}</p>
      <ul className="divide-y divide-linha-suave">
        {verRemovidas
          ? removidas.map((c) => linha(c, <Botao variante="secundario" onClick={() => rodar(async () => { await mt.desfazerAjusteQuestao(db, materiaId, c.ref); await carregar(); })}>Devolver</Botao>))
          : visiveis.map((c) => linha(c, <Botao variante="fantasma" onClick={() => rodar(async () => { await mt.ajustarQuestao(db, materiaId, c.ref, false); await carregar(); })}>Tirar</Botao>))}
      </ul>
      {!verRemovidas && lista.length > limite && <Botao variante="fantasma" onClick={() => setLimite(limite + 50)}>Mostrar mais</Botao>}
    </div>
  );
}

function CardsDaMateria({ materiaId }: { materiaId: number }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [lista, setLista] = useState<Card[] | null>(null);
  const [removidos, setRemovidos] = useState<Card[]>([]);
  const [verRemovidos, setVerRemovidos] = useState(false);
  const [termo, setTermo] = useState("");
  const [achados, setAchados] = useState<Card[]>([]);
  const carregar = useCallback(async () => {
    setLista(await mt.cardsDaMateria(db, materiaId));
    setRemovidos(await mt.cardsRemovidos(db, materiaId));
  }, [db, materiaId]);
  useEffect(() => { void carregar(); }, [carregar]);
  if (!lista) return <p className="text-sm text-apagado">Carregando…</p>;
  const notas = (cs: Card[]) => [...new Map(cs.map((c) => [c.guid, c])).values()];
  const linha = (c: Card, acao: React.ReactNode) => (
    <li key={c.guid} className="flex items-center gap-3 py-1.5 text-sm">
      <span className="min-w-0 flex-1 truncate">{textoPuro(c.frente)}</span>
      <span className="text-xs text-apagado">{c.tipo === "lacuna" ? "lacuna" : textoPuro(c.verso).slice(0, 40)}</span>
      {acao}
    </li>
  );
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Campo className="flex-1" placeholder="Adicionar cards: busque pelo texto em todos os baralhos" value={termo}
          onChange={async (e) => { setTermo(e.target.value); setAchados(await mt.buscarCards(db, e.target.value)); }} />
        <button onClick={() => setVerRemovidos(!verRemovidos)} className={`text-sm ${verRemovidos ? "font-semibold" : "text-apagado"} hover:text-tinta`}>Removidos ({notas(removidos).length})</button>
      </div>
      {achados.length > 0 && (
        <ul className="divide-y divide-linha-suave rounded-lg border border-linha p-2">
          {achados.map((c) => linha(c, lista.some((x) => x.guid === c.guid)
            ? <span className="text-xs text-apagado">já está</span>
            : <Botao variante="secundario" onClick={() => rodar(async () => { await mt.ajustarCard(db, materiaId, c.guid, true); await carregar(); })}>Adicionar</Botao>))}
        </ul>
      )}
      <Erro mensagem={erro} />
      <p className="lbl">{verRemovidos ? `${notas(removidos).length} ${notas(removidos).length === 1 ? "removido" : "removidos"} desta matéria` : `${notas(lista).length} ${notas(lista).length === 1 ? "card" : "cards"} nesta matéria`}</p>
      {!verRemovidos && !lista.length && <p className="text-sm text-apagado">Os cards entram pelos temas da matéria (os cards dos seus erros já vêm com o tema). Também dá para buscar e adicionar acima.</p>}
      <ul className="divide-y divide-linha-suave">
        {verRemovidos
          ? notas(removidos).map((c) => linha(c, <Botao variante="secundario" onClick={() => rodar(async () => { await mt.desfazerAjusteCard(db, materiaId, c.guid); await carregar(); })}>Devolver</Botao>))
          : notas(lista).map((c) => linha(c, <Botao variante="fantasma" onClick={() => rodar(async () => { await mt.ajustarCard(db, materiaId, c.guid, false); await carregar(); })}>Tirar</Botao>))}
      </ul>
    </div>
  );
}

/** Materiais da Biblioteca ligados à matéria ou a algum tema dela. */
function MateriaisDaMateria({ materiaId }: { materiaId: number }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [lista, setLista] = useState<bb.Material[] | null>(null);
  const carregar = useCallback(async () => setLista(await bb.listarMateriais(db, { materiaId })), [db, materiaId]);
  useEffect(() => { void carregar(); }, [carregar]);
  const abrir = (id: number) => window.dispatchEvent(new CustomEvent("abrir-material", { detail: id }));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="lbl">{lista ? `${lista.length} ${lista.length === 1 ? "material" : "materiais"}` : "Carregando…"}</p>
        <div className="flex gap-2">
          <Botao variante="secundario" onClick={() => rodar(async () => { const id = await bb.criarMaterial(db, { titulo: "Resumo sem título", tipo: "resumo", conteudo: "" }); await bb.ligarMateria(db, id, materiaId); abrir(id); })}>Novo resumo</Botao>
          <Botao variante="secundario" onClick={() => rodar(async () => { const cs = await escolherArquivos(); if (cs.length) { await adicionarArquivos(db, cs, { materiaId }); await carregar(); } })}>Adicionar arquivos</Botao>
        </div>
      </div>
      <Erro mensagem={erro} />
      {lista && !lista.length && <p className="text-sm text-apagado">Nenhum material ainda. Materiais ligados à matéria ou a um dos temas dela aparecem aqui.</p>}
      <ul className="divide-y divide-linha-suave">{lista?.map((m) => <LinhaMaterial key={m.id} m={m} abrir={() => abrir(m.id)} />)}</ul>
    </div>
  );
}

/** Abre a tela de Questões com as questões da matéria. */
function praticarMateria(materiaId: number, nome: string) {
  window.dispatchEvent(new CustomEvent("praticar-materia", { detail: { materiaId, nome } }));
}

/** Abre a revisão de flashcards só com os cards da matéria. */
function revisarMateria(materiaId: number, nome: string) {
  window.dispatchEvent(new CustomEvent("revisar-materia", { detail: { materiaId, nome } }));
}

/** Abre a tela de Questões já com estes temas ("Especialidade › Tópico"). */
function praticar(caminhos: string[]) {
  const topicos = caminhos.filter((c) => c.includes(" › ")).map((c) => { const [especialidade, topico] = c.split(" › "); return { especialidade, topico }; });
  window.dispatchEvent(new CustomEvent("praticar", { detail: topicos }));
}
