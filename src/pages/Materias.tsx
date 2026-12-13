import { useCallback, useEffect, useRef, useState } from "react";
import * as repo from "../db/repo";
import * as ini from "../db/inicio";
import type { Semestre, Topico } from "../db/tipos";
import { useAcao, useBanco, useBancoQuestoes } from "../contexto";
import { Barra, Botao, BotaoApagar, Campo, Erro, Selecao, dataBr } from "../components/ui";
import { ImportarPlano } from "../components/ImportarPlano";
import { PresetPeriodo, SalvarComoPreset } from "../components/PresetPeriodo";
import { abrirMateria } from "../navegacao";
import { agruparPorArea } from "../curriculo/areas";
import { avisarSemestreMudou, pct, plural } from "../util";

/**
 * Página Matérias: as matérias do semestre como cartões que abrem a página de cada uma.
 * O semestre se troca, cria e edita no seletor do topo.
 */
export function PaginaMaterias() {
  const db = useBanco();
  const [semestres, setSemestres] = useState<Semestre[] | null>(null);
  const [atualId, setAtualId] = useState<number | null>(null);
  const [selecionado, setSelecionado] = useState<number | null>(null);

  const carregar = useCallback(async (escolher?: number) => {
    const lista = await repo.listarSemestres(db);
    const atual = (await repo.obterSemestreAtual(db))?.id ?? null;
    setSemestres(lista);
    setAtualId(atual);
    setSelecionado((sel) => escolher ?? (sel && lista.some((s) => s.id === sel) ? sel : atual));
    avisarSemestreMudou();
  }, [db]);
  useEffect(() => { void carregar(); }, [carregar]);

  if (!semestres) return null;
  const semestre = semestres.find((s) => s.id === selecionado) ?? null;

  if (!semestre) {
    return (
      <div className="mx-auto mt-20 max-w-md">
        <h1 className="text-[28px] font-semibold tracking-tight">Comece criando um semestre</h1>
        <p className="mb-5 mt-1 text-sm text-apagado">Depois adicione as matérias e os temas de cada uma. Eles organizam as questões, os flashcards e os materiais.</p>
        <NovoSemestre aoCriar={(id) => void carregar(id)} />
      </div>
    );
  }
  return <MateriasDoSemestre key={semestre.id} semestre={semestre} semestres={semestres} atualId={atualId} escolher={setSelecionado} aoMudar={carregar} />;
}

function MateriasDoSemestre({ semestre, semestres, atualId, escolher, aoMudar }: {
  semestre: Semestre; semestres: Semestre[]; atualId: number | null; escolher: (id: number) => void; aoMudar: (escolher?: number) => Promise<void>;
}) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const { erro, rodar } = useAcao();
  const [lista, setLista] = useState<repo.MateriaComTemas[] | null>(null);
  const [desempenho, setDesempenho] = useState<ini.DesempenhoTema[] | null>(null);
  const [especialidades, setEspecialidades] = useState<Topico[]>([]);
  const [nova, setNova] = useState({ nome: "", especialidade: "" });
  const [plano, setPlano] = useState(false);
  const [montar, setMontar] = useState(false);

  const carregar = useCallback(async () => { setLista(await repo.temasDoSemestre(db, semestre.id)); avisarSemestreMudou(); }, [db, semestre.id]);
  useEffect(() => { void carregar(); void repo.listarEspecialidades(db).then(setEspecialidades); }, [carregar, db]);
  useEffect(() => { if (banco) void ini.desempenhoPorTema(db, banco).then(setDesempenho); }, [db, banco]);

  const criarMateria = () => rodar(async () => {
    const id = await repo.criarMateria(db, semestre.id, nova.nome, nova.especialidade ? Number(nova.especialidade) : null);
    setNova({ nome: "", especialidade: "" });
    await carregar();
    abrirMateria(id, "temas");
  });
  // Ao escolher a especialidade, sugere o nome dela para a matéria.
  const escolherEspecialidade = (valor: string) => {
    const nome = especialidades.find((e) => String(e.id) === valor)?.nome ?? "";
    setNova((n) => ({ especialidade: valor, nome: n.nome || nome }));
  };
  const hoje = repo.dataLocal(new Date());

  return (
    <div className="mx-auto max-w-5xl p-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="lbl">{semestre.id === atualId ? "Semestre atual" : "Outro semestre"}</p>
          <div className="mt-1 flex items-center gap-3">
            <SeletorSemestre semestre={semestre} semestres={semestres} atualId={atualId} escolher={escolher} aoMudar={aoMudar} aoImportarPlano={() => setPlano(true)} aoMontar={() => setMontar(true)} />
          </div>
          <p className="mt-1 text-sm text-apagado">
            {semestre.inicio ? `${dataBr(semestre.inicio)} a ${dataBr(semestre.fim)}` : "Sem datas"} · {plural(lista?.length ?? 0, "matéria", "matérias")}
          </p>
        </div>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-linha bg-superficie p-3">
        <Selecao value={nova.especialidade} onChange={(e) => escolherEspecialidade(e.target.value)}>
          <option value="">Especialidade (opcional)</option>
          {agruparPorArea(especialidades, (e) => e.nome).map((g) => (
            <optgroup key={g.area} label={g.area}>{g.itens.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</optgroup>
          ))}
        </Selecao>
        <Campo className="min-w-60 flex-1" placeholder="Nome da matéria (ex.: Clínica Médica I)" value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} onKeyDown={(e) => e.key === "Enter" && criarMateria()} />
        <Botao onClick={criarMateria} disabled={!nova.nome.trim()}>Adicionar matéria</Botao>
      </div>
      {montar && <div className="mb-5"><PresetPeriodo semestreId={semestre.id} aoTerminar={async () => { setMontar(false); await carregar(); }} /></div>}
      {plano && <div className="mb-5"><ImportarPlano semestreId={semestre.id} aoTerminar={async () => { setPlano(false); await carregar(); }} /></div>}
      <Erro mensagem={erro} />

      {lista && !lista.length && (
        <div className="rounded-xl border border-linha bg-superficie p-6 text-apagado">
          <p>Nenhuma matéria neste semestre. Monte pelo currículo do curso, adicione acima ou importe o plano de estudos pelo seletor do semestre.</p>
          {!montar && <Botao variante="acento" className="mt-3" onClick={() => setMontar(true)}>Montar pelo currículo (UFMG)…</Botao>}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
        {lista?.map(({ materia: m, temas }) => {
          const comAula = temas.filter((t) => t.data_aula && t.data_aula <= hoje).length;
          const soma = desempenho ? ini.somarTemas(desempenho, temas.map((t) => t.caminho)) : null;
          return (
            <button key={m.id} onClick={() => abrirMateria(m.id)} className="flex flex-col rounded-2xl border border-linha bg-superficie p-4 text-left hover:border-tinta hover:shadow-sm">
              <span className="truncate text-[15px] font-semibold">{m.nome}</span>
              <span className="truncate text-xs text-apagado">
                {m.especialidade_nome ?? "Sem especialidade"} · {plural(temas.length, "tema", "temas")}{soma?.feitas ? ` · ${pct(soma.acertos, soma.feitas)}% de acerto` : ""}
              </span>
              <span className="mt-4 block w-full"><Barra valor={pct(comAula, temas.length)} /></span>
              <span className="num mt-1.5 text-xs text-apagado">{temas.length ? `${comAula}/${temas.length} aulas dadas` : "Sem temas ainda"}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Botão "2026.2 ▾": trocar de semestre, criar, editar datas, importar plano, tornar atual, apagar. */
function SeletorSemestre({ semestre, semestres, atualId, escolher, aoMudar, aoImportarPlano, aoMontar }: {
  semestre: Semestre; semestres: Semestre[]; atualId: number | null; escolher: (id: number) => void;
  aoMudar: (escolher?: number) => Promise<void>; aoImportarPlano: () => void; aoMontar: () => void;
}) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [aberto, setAberto] = useState(false);
  const [tela, setTela] = useState<"lista" | "editar" | "novo" | "preset">("lista");
  const [form, setForm] = useState({ nome: semestre.nome, inicio: semestre.inicio ?? "", fim: semestre.fim ?? "" });
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    window.addEventListener("mousedown", fora); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", fora); window.removeEventListener("keydown", esc); };
  }, [aberto]);
  const fechar = () => { setAberto(false); setTela("lista"); };

  return (
    <div ref={caixa} className="relative">
      <button onClick={() => { setAberto(!aberto); setTela("lista"); }} aria-expanded={aberto} aria-haspopup="dialog"
        className="flex items-center gap-2 rounded-lg px-1 hover:bg-realce" title="Trocar, criar ou editar semestre">
        <span className="text-[32px] font-semibold leading-tight tracking-tight">{semestre.nome}</span><span className="text-base text-apagado">▾</span>
      </button>
      {aberto && (
        <div role="dialog" aria-label="Semestres" className="absolute left-0 top-full z-20 mt-2 w-80 rounded-xl border border-linha bg-superficie p-3 text-sm shadow-lg">
          {tela === "lista" && (
            <>
              <p className="lbl mb-1 px-2">Semestres</p>
              <ul className="mb-2 max-h-60 overflow-auto">
                {semestres.map((s) => (
                  <li key={s.id}>
                    <button onClick={() => { escolher(s.id); fechar(); }} className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left ${s.id === semestre.id ? "bg-realce font-medium" : "hover:bg-lateral"}`}>
                      <span>{s.nome}{s.inicio && <span className="num ml-2 text-xs text-apagado">{dataBr(s.inicio)}</span>}</span>
                      {s.id === atualId && <span className="lbl">Atual</span>}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-col gap-0.5 border-t border-linha-suave pt-2">
                {semestre.id !== atualId && <MenuItem onClick={() => rodar(async () => { await repo.definirSemestreAtual(db, semestre.id); fechar(); await aoMudar(semestre.id); })}>Tornar {semestre.nome} o semestre atual</MenuItem>}
                <MenuItem onClick={() => { aoMontar(); fechar(); }}>Montar pelo currículo (UFMG)…</MenuItem>
                <MenuItem onClick={() => setTela("preset")}>Salvar este semestre como meu preset…</MenuItem>
                <MenuItem onClick={() => { aoImportarPlano(); fechar(); }}>Importar plano de estudos…</MenuItem>
                <MenuItem onClick={() => { setForm({ nome: semestre.nome, inicio: semestre.inicio ?? "", fim: semestre.fim ?? "" }); setTela("editar"); }}>Editar nome e datas…</MenuItem>
                <MenuItem onClick={() => setTela("novo")}>Novo semestre…</MenuItem>
                <div className="px-1 pt-1"><BotaoApagar rotulo={`Apagar ${semestre.nome}`} aviso="Apaga as matérias; os temas ficam." aoConfirmar={() => rodar(async () => { await repo.apagarSemestre(db, semestre.id); fechar(); await aoMudar(); })} /></div>
              </div>
            </>
          )}
          {tela === "editar" && (
            <div className="space-y-2">
              <p className="lbl">Editar {semestre.nome}</p>
              <Campo className="w-full" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              <label className="flex items-center justify-between gap-2 text-xs text-apagado">Início <Campo type="date" className="w-40" value={form.inicio} onChange={(e) => setForm({ ...form, inicio: e.target.value })} /></label>
              <label className="flex items-center justify-between gap-2 text-xs text-apagado">Fim <Campo type="date" className="w-40" value={form.fim} onChange={(e) => setForm({ ...form, fim: e.target.value })} /></label>
              <div className="flex gap-2">
                <Botao onClick={() => rodar(async () => { await repo.editarSemestre(db, semestre.id, form.nome, form.inicio, form.fim); fechar(); await aoMudar(semestre.id); })}>Salvar</Botao>
                <Botao variante="fantasma" onClick={() => setTela("lista")}>Voltar</Botao>
              </div>
            </div>
          )}
          {tela === "preset" && <SalvarComoPreset semestreId={semestre.id} aoTerminar={() => setTela("lista")} />}
          {tela === "novo" && (
            <div className="space-y-2">
              <NovoSemestre aoCriar={(id) => { fechar(); void aoMudar(id); }} />
              <Botao variante="fantasma" onClick={() => setTela("lista")}>Voltar</Botao>
            </div>
          )}
          <Erro mensagem={erro} />
        </div>
      )}
    </div>
  );
}

const MenuItem = (p: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...p} className="rounded-lg px-2 py-1.5 text-left hover:bg-lateral" />;

/** Formulário de semestre novo (nome e datas opcionais). */
function NovoSemestre({ aoCriar }: { aoCriar: (id: number) => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [novo, setNovo] = useState({ nome: "", inicio: "", fim: "" });
  const criar = () => rodar(async () => { aoCriar(await repo.criarSemestre(db, novo.nome, novo.inicio, novo.fim)); });
  return (
    <div className="space-y-2">
      <Campo className="w-full" autoFocus placeholder="Novo semestre (ex.: 2027.1)" value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} onKeyDown={(e) => e.key === "Enter" && criar()} />
      <label className="flex items-center justify-between gap-2 text-xs text-apagado">Início <Campo type="date" className="w-40" value={novo.inicio} onChange={(e) => setNovo({ ...novo, inicio: e.target.value })} /></label>
      <label className="flex items-center justify-between gap-2 text-xs text-apagado">Fim <Campo type="date" className="w-40" value={novo.fim} onChange={(e) => setNovo({ ...novo, fim: e.target.value })} /></label>
      <Botao className="w-full" onClick={criar} disabled={!novo.nome.trim()}>Criar semestre</Botao>
      <Erro mensagem={erro} />
    </div>
  );
}
