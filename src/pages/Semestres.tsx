import { useCallback, useEffect, useState } from "react";
import * as repo from "../db/repo";
import type { Materia, Semestre, Topico, TopicoDaMateria } from "../db/tipos";
import { useAcao, useBanco } from "../contexto";
import { Botao, BotaoApagar, Campo, Erro, Selecao, dataBr } from "../components/ui";
import { SeletorTopico } from "../components/SeletorTopico";

/** Avisa a barra lateral para atualizar o resumo do semestre atual. */
const avisarMudanca = () => window.dispatchEvent(new Event("semestre-mudou"));

export function PaginaSemestres() {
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
        {atual ? <DetalheSemestre key={atual.id} semestre={atual} ehAtual={atual.id === atualId} aoMudar={carregar} /> : (
          <div className="mx-auto mt-24 max-w-md text-center text-apagado">
            <p className="text-lg font-medium text-tinta-2">Comece criando um semestre</p>
            <p className="mt-2 text-sm">Depois adicione as matérias e os tópicos de cada uma. Eles vão organizar as questões, os flashcards e os materiais.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function DetalheSemestre({ semestre, ehAtual, aoMudar }: { semestre: Semestre; ehAtual: boolean; aoMudar: () => Promise<void> }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [materias, setMaterias] = useState<Materia[]>([]);
  const [especialidades, setEspecialidades] = useState<Topico[]>([]);
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState({ nome: semestre.nome, inicio: semestre.inicio ?? "", fim: semestre.fim ?? "" });
  const [nova, setNova] = useState({ nome: "", especialidade: "" });
  const [aberta, setAberta] = useState<number | null>(null);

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
      </div>
      <Erro mensagem={erro} />

      <div className="space-y-3">
        {materias.map((m) => (
          <CartaoMateria key={m.id} materia={m} especialidades={especialidades} aberta={aberta === m.id} aoAlternar={() => setAberta(aberta === m.id ? null : m.id)} aoMudar={carregar} />
        ))}
      </div>
    </div>
  );
}

function CartaoMateria({ materia, especialidades, aberta, aoAlternar, aoMudar }: { materia: Materia; especialidades: Topico[]; aberta: boolean; aoAlternar: () => void; aoMudar: () => Promise<void> }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [topicos, setTopicos] = useState<TopicoDaMateria[]>([]);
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
        <span className="num text-xs text-apagado">{materia.total_topicos} {materia.total_topicos === 1 ? "tópico" : "tópicos"} {aberta ? "▴" : "▾"}</span>
      </button>
      {aberta && (
        <div className="space-y-3 border-t border-linha-suave px-5 py-4">
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <SeletorTopico
                jaLigados={new Set(topicos.map((t) => t.topico_id))}
                aoEscolher={(t) => rodar(async () => { await repo.ligarTopico(db, materia.id, t.id, dataNova); await mudou(); })}
                aoCriar={(nome) => rodar(async () => { await repo.criarTopicoNaMateria(db, materia.id, nome, dataNova); await mudou(); })}
              />
            </div>
            <Campo type="date" title="Data da aula (opcional)" value={dataNova} onChange={(e) => setDataNova(e.target.value)} />
          </div>
          <Erro mensagem={erro} />
          {topicos.length === 0 ? (
            <p className="text-sm text-apagado">Nenhum tópico ainda. Busque acima entre os temas da Estratégia ou crie um novo.</p>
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
          <div className="flex items-center justify-end gap-1 border-t border-linha-suave pt-2">
            {topicos.length > 0 && !editando && <Botao variante="secundario" className="mr-auto" onClick={() => praticar(topicos.map((t) => t.caminho))}>Questões da matéria</Botao>}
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

/** Abre a tela de Questões já com estes temas ("Especialidade › Tópico"). */
function praticar(caminhos: string[]) {
  const topicos = caminhos.filter((c) => c.includes(" › ")).map((c) => { const [especialidade, topico] = c.split(" › "); return { especialidade, topico }; });
  window.dispatchEvent(new CustomEvent("praticar", { detail: topicos }));
}
