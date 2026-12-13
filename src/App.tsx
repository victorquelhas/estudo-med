import { useCallback, useEffect, useState, type ReactNode } from "react";
import { BancoContexto, ModoContexto } from "./contexto";
import { abrirBanco } from "./db/tauri";
import { listarMaterias, obterProvasAlvo, obterSemestreAtual, salvarAjustes, semearProvas, semearTopicosSeVazio, type Modo } from "./db/repo";
import type { Db } from "./db/tipos";
import { PaginaSemestres } from "./pages/Semestres";
import { PaginaTopicos } from "./pages/Topicos";
import { PaginaProvas } from "./pages/Provas";
import { PaginaQuestoes, type MateriaPratica, type SeriePronta } from "./pages/Questoes";
import { PaginaBiblioteca } from "./pages/Biblioteca";
import { PaginaAjustes } from "./pages/Ajustes";
import { PaginaFlashcards, type FocoRevisao } from "./pages/Flashcards";
import { PaginaDesempenho } from "./pages/Desempenho";
import { escuroAgora, salvarTema } from "./tema";
import { Entrada } from "./pages/Entrada";
import { InicioSemestre, InicioTreino } from "./pages/Inicio";
import { PaginaMateria } from "./pages/Materia";
import { BuscaGeral } from "./components/BuscaGeral";
import { AvisoBancoNovo, ReaplicarApendices } from "./components/AtualizarBanco";

type Pagina = "inicio" | "semestres" | "topicos" | "provas" | "questoes" | "flashcards" | "desempenho" | "materiais" | "ajustes";

const ICONES: Record<Pagina, ReactNode> = {
  inicio: <path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />,
  semestres: <path d="M12 4l8 4-8 4-8-4z M4 12l8 4 8-4 M4 16l8 4 8-4" />,
  topicos: <path d="M5 6h14M5 12h14M5 18h9" />,
  provas: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.5" /></>,
  questoes: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 12l3 3 5-6" /></>,
  flashcards: <><rect x="3" y="8" width="14" height="12" rx="2" /><path d="M7 5h12a2 2 0 0 1 2 2v10" /></>,
  desempenho: <path d="M4 20h16M7 16v-4M12 16V8M17 16v-7" />,
  ajustes: <><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>,
  materiais: <><path d="M6 4h11a1 1 0 0 1 1 1v15H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z" /><path d="M5 18a2 2 0 0 1 2-2h11" /></>,
};

/** Cada modo tem o seu menu. Ajustes fica embaixo, nos dois. */
const MENUS: Record<Modo, { id: Pagina; rotulo: string }[]> = {
  semestre: [
    { id: "inicio", rotulo: "Início" },
    { id: "semestres", rotulo: "Matérias" },
    { id: "materiais", rotulo: "Biblioteca" },
    { id: "questoes", rotulo: "Questões" },
    { id: "flashcards", rotulo: "Flashcards" },
    { id: "desempenho", rotulo: "Desempenho" },
    { id: "provas", rotulo: "Provas-alvo" },
    { id: "topicos", rotulo: "Tópicos" },
  ],
  treino: [
    { id: "inicio", rotulo: "Início" },
    { id: "questoes", rotulo: "Questões" },
    { id: "flashcards", rotulo: "Flashcards" },
    { id: "desempenho", rotulo: "Desempenho" },
    { id: "provas", rotulo: "Provas-alvo" },
    { id: "topicos", rotulo: "Tópicos" },
  ],
};
const NOME_DO_MODO: Record<Modo, string> = { semestre: "Semestre", treino: "Treino" };

/** Rodapé no modo treino: as provas-alvo escolhidas. */
function ProvasAtuais({ db, pagina }: { db: Db; pagina: Pagina }) {
  const [nomes, setNomes] = useState<string[] | null>(null);
  useEffect(() => { void obterProvasAlvo(db).then((p) => setNomes(p.map((x) => x.nome))); }, [db, pagina]);
  if (!nomes) return null;
  return (
    <div className="flex flex-col gap-0.5 border-t border-linha px-3 pt-4">
      <span className="lbl">Provas-alvo</span>
      {nomes.length ? <span className="line-clamp-2 font-semibold">{nomes.slice(0, 3).join(", ")}{nomes.length > 3 ? ` e mais ${nomes.length - 3}` : ""}</span>
        : <span className="text-xs text-apagado">Nenhuma escolhida</span>}
    </div>
  );
}


/** Rodapé da barra lateral: o semestre mais recente e quantas matérias e tópicos ele tem. */
function SemestreAtual({ db, pagina }: { db: Db; pagina: Pagina }) {
  const [resumo, setResumo] = useState<{ nome: string; materias: number; topicos: number } | null>(null);
  useEffect(() => {
    const atualizar = async () => {
      const s = await obterSemestreAtual(db);
      if (!s) return setResumo(null);
      const ms = await listarMaterias(db, s.id);
      setResumo({ nome: s.nome, materias: ms.length, topicos: ms.reduce((n, m) => n + m.total_topicos, 0) });
    };
    void atualizar();
    window.addEventListener("semestre-mudou", atualizar);
    return () => window.removeEventListener("semestre-mudou", atualizar);
  }, [db, pagina]);
  if (!resumo) return null;
  return (
    <div className="flex flex-col gap-0.5 border-t border-linha px-3 pt-4">
      <span className="lbl">Semestre atual</span>
      <span className="font-semibold">{resumo.nome}</span>
      <span className="num text-xs text-apagado">
        {resumo.materias} {resumo.materias === 1 ? "matéria" : "matérias"} · {resumo.topicos} {resumo.topicos === 1 ? "tópico" : "tópicos"}
      </span>
    </div>
  );
}

export default function App() {
  const [db, setDb] = useState<Db | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [pagina, setPagina] = useState<Pagina>("inicio");
  const [modo, setModo] = useState<Modo | null>(null);
  const [materiaAberta, setMateriaAberta] = useState<number | null>(null);
  const [revisarTudo, setRevisarTudo] = useState(false);
  const [questaoAberta, setQuestaoAberta] = useState<number | null>(null);
  const [cardAberto, setCardAberto] = useState<{ baralho: number; guid: string } | null>(null);
  const [buscaAberta, setBuscaAberta] = useState(false);
  // Clicar de novo no item do menu volta a página ao começo (ex.: sair de "Novo card").
  const [nav, setNav] = useState(0);
  const [semestre, setSemestre] = useState<{ id: number; nome: string } | null>(null);
  const entrar = useCallback((m: Modo) => {
    setModo(m); setPagina("inicio");
    if (db) void salvarAjustes(db, { modo: m });
  }, [db]);
  const [temasIniciais, setTemasIniciais] = useState<{ especialidade: string; topico: string }[]>([]);

  const [materiaPratica, setMateriaPratica] = useState<MateriaPratica | null>(null);
  const [materiaRevisao, setMateriaRevisao] = useState<MateriaPratica | null>(null);
  const [materialAberto, setMaterialAberto] = useState<number | null>(null);
  // Vindos do monitor de desempenho: série de questões pronta e revisão dos cards de alguns temas.
  const [serie, setSerie] = useState<SeriePronta | null>(null);
  const [foco, setFoco] = useState<FocoRevisao | null>(null);

  useEffect(() => {
    const ir = (e: Event) => { setMateriaPratica(null); setQuestaoAberta(null); setTemasIniciais((e as CustomEvent).detail); setPagina("questoes"); };
    const irMateria = (e: Event) => { setQuestaoAberta(null); setMateriaPratica((e as CustomEvent).detail); setPagina("questoes"); };
    const revisar = (e: Event) => { setMateriaRevisao((e as CustomEvent).detail); setPagina("flashcards"); };
    const abrirMat = (e: Event) => { setMaterialAberto((e as CustomEvent).detail); setPagina("materiais"); };
    const revisarTodos = () => { setMateriaRevisao(null); setRevisarTudo(true); setPagina("flashcards"); };
    const abrirMateria = (e: Event) => { setMateriaAberta((e as CustomEvent).detail); setPagina("semestres"); };
    window.addEventListener("abrir-materia", abrirMateria);
    const abrirQuestao = (e: Event) => { setTemasIniciais([]); setMateriaPratica(null); setQuestaoAberta((e as CustomEvent).detail); setPagina("questoes"); };
    const abrirCard = (e: Event) => { setMateriaRevisao(null); setRevisarTudo(false); setCardAberto((e as CustomEvent).detail); setPagina("flashcards"); };
    window.addEventListener("abrir-questao", abrirQuestao);
    const praticarSerie = (e: Event) => { setTemasIniciais([]); setMateriaPratica(null); setQuestaoAberta(null); setSerie((e as CustomEvent).detail); setPagina("questoes"); };
    const revisarFoco = (e: Event) => { setMateriaRevisao(null); setRevisarTudo(false); setCardAberto(null); setFoco((e as CustomEvent).detail); setPagina("flashcards"); };
    window.addEventListener("praticar-serie", praticarSerie);
    window.addEventListener("revisar-foco", revisarFoco);
    window.addEventListener("abrir-card", abrirCard);
    // Cmd+K (Ctrl+K fora do Mac) abre a busca geral de qualquer tela.
    const atalho = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setBuscaAberta((a) => !a); } };
    window.addEventListener("keydown", atalho);
    window.addEventListener("revisar-tudo", revisarTodos);
    window.addEventListener("abrir-material", abrirMat);
    window.addEventListener("praticar", ir);
    window.addEventListener("praticar-materia", irMateria);
    window.addEventListener("revisar-materia", revisar);
    return () => { window.removeEventListener("praticar", ir); window.removeEventListener("praticar-materia", irMateria); window.removeEventListener("revisar-materia", revisar); window.removeEventListener("abrir-material", abrirMat); window.removeEventListener("revisar-tudo", revisarTodos); window.removeEventListener("abrir-materia", abrirMateria); window.removeEventListener("abrir-questao", abrirQuestao); window.removeEventListener("abrir-card", abrirCard); window.removeEventListener("keydown", atalho); window.removeEventListener("praticar-serie", praticarSerie); window.removeEventListener("revisar-foco", revisarFoco); };
  }, []);

  useEffect(() => {
    if (!db) return;
    const atualizar = () => void obterSemestreAtual(db).then((s) => setSemestre(s ? { id: s.id, nome: s.nome } : null));
    atualizar();
    window.addEventListener("semestre-mudou", atualizar);
    return () => window.removeEventListener("semestre-mudou", atualizar);
  }, [db]);

  useEffect(() => {
    abrirBanco()
      .then(async (d) => {
        await semearTopicosSeVazio(d);
        await semearProvas(d);
        setDb(d);
      })
      .catch((e) => setFalha(String(e)));
  }, []);

  if (falha) {
    return (
      <div className="mx-auto mt-24 max-w-lg text-center">
        <p className="text-lg font-medium">Não foi possível abrir o banco local.</p>
        <p className="mt-2 text-sm text-apagado">Abra pelo app (npm run tauri dev), não pelo navegador.</p>
        <pre className="mt-4 whitespace-pre-wrap text-left text-xs text-apagado">{falha}</pre>
      </div>
    );
  }
  if (!db) return <p className="mt-24 text-center text-apagado">Abrindo…</p>;

  if (!modo) return <BancoContexto.Provider value={db}><Entrada aoEntrar={entrar} /></BancoContexto.Provider>;

  const limpar = () => { setMateriaPratica(null); setMateriaRevisao(null); setTemasIniciais([]); setMaterialAberto(null); setMateriaAberta(null); setRevisarTudo(false); setQuestaoAberta(null); setCardAberto(null); setSerie(null); setFoco(null); };
  const ir = (p: Pagina, materia?: number) => { limpar(); setPagina(p); setNav((n) => n + 1); if (materia) setMateriaAberta(materia); };
  const itemMenu = (m: { id: Pagina; rotulo: string }) => (
    <button key={m.id} onClick={() => ir(m.id)} aria-current={pagina === m.id ? "page" : undefined}
      className={`flex h-10 items-center gap-3 rounded-lg px-3 text-left ${pagina === m.id ? "bg-tinta text-superficie" : "text-tinta-2 hover:bg-realce hover:text-tinta"}`}>
      <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{ICONES[m.id]}</svg>
      {m.rotulo}
    </button>
  );

  return (
    <BancoContexto.Provider value={db}>
      <ModoContexto.Provider value={{ modo, semestreId: semestre?.id ?? null, semestreNome: semestre?.nome ?? null }}>
      <div className="flex h-full">
        <nav aria-label="Principal" className="flex w-56 shrink-0 flex-col gap-1 border-r border-linha bg-lateral px-4 py-6">
          <div className="flex items-center gap-2.5 px-3 pb-7">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-tinta"><div className="h-2 w-2 rounded-full bg-acento" /></div>
            <span className="flex-1 text-[15px] font-semibold tracking-tight">Estudo Med</span>
            <BotaoTema />
          </div>
          <div role="radiogroup" aria-label="Modo" className="mb-4 grid grid-cols-2 rounded-lg bg-realce p-0.5 text-xs font-medium">
            {(["semestre", "treino"] as Modo[]).map((m) => (
              <button key={m} role="radio" aria-checked={modo === m} onClick={() => { if (m !== modo) { entrar(m); limpar(); } }}
                className={`h-7 rounded-md ${modo === m ? "bg-superficie text-tinta shadow-sm" : "text-apagado hover:text-tinta"}`}>{NOME_DO_MODO[m]}</button>
            ))}
          </div>
          <button onClick={() => setBuscaAberta(true)} className="mb-2 flex h-9 items-center gap-2.5 rounded-lg border border-linha bg-superficie px-3 text-left text-[13px] text-apagado hover:text-tinta">
            <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg>
            <span className="flex-1">Buscar</span><kbd className="font-sans text-[11px]">{/Mac/i.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
          </button>
          {MENUS[modo].map(itemMenu)}
          <div className="flex-1" />
          {itemMenu({ id: "ajustes", rotulo: "Ajustes" })}
          <div className="h-3" />
          {modo === "semestre" ? <SemestreAtual db={db} pagina={pagina} /> : <ProvasAtuais db={db} pagina={pagina} />}
        </nav>
        <main key={nav} className="flex-1 overflow-auto">
          {pagina === "inicio" && (modo === "semestre"
            ? <InicioSemestre key="s" ir={(p, m) => ir(p, m)} />
            : <InicioTreino key="t" ir={(p) => ir(p)} />)}
          {pagina === "desempenho" && <PaginaDesempenho key={modo} />}
          {pagina === "semestres" && (materiaAberta ? <PaginaMateria key={materiaAberta} materiaId={materiaAberta} aoVoltar={() => setMateriaAberta(null)} /> : <PaginaSemestres />)}
          {pagina === "topicos" && <PaginaTopicos />}
          {pagina === "provas" && <PaginaProvas />}
          {pagina === "questoes" && <PaginaQuestoes key={JSON.stringify([temasIniciais, materiaPratica, questaoAberta, serie?.questoes.length ?? 0])} temasIniciais={temasIniciais} materia={materiaPratica} questao={questaoAberta} serie={serie} />}
          {pagina === "ajustes" && <PaginaAjustes />}
          {pagina === "materiais" && <PaginaBiblioteca key={materialAberto ?? 0} inicial={materialAberto} />}
          {pagina === "flashcards" && <PaginaFlashcards key={`${materiaRevisao?.materiaId ?? 0}-${revisarTudo}-${cardAberto?.guid ?? ""}-${foco?.guids.length ?? 0}`} materia={materiaRevisao} revisarTudo={revisarTudo} card={cardAberto} foco={foco} />}
        </main>
      </div>
      <BuscaGeral aberta={buscaAberta} aoFechar={() => setBuscaAberta(false)} />
      <AvisoBancoNovo />
      <ReaplicarApendices />
      </ModoContexto.Provider>
    </BancoContexto.Provider>
  );
}

/** Alterna claro/escuro direto do menu (Ajustes tem também "igual ao sistema"). */
function BotaoTema() {
  const [escuro, setEscuro] = useState(escuroAgora());
  useEffect(() => {
    const m = () => setEscuro(escuroAgora());
    window.addEventListener("tema-mudou", m);
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener("change", m);
    return () => { window.removeEventListener("tema-mudou", m); mq?.removeEventListener("change", m); };
  }, []);
  return (
    <button onClick={() => salvarTema(escuro ? "claro" : "escuro")} title={escuro ? "Usar modo claro" : "Usar modo escuro"} aria-label={escuro ? "Usar modo claro" : "Usar modo escuro"}
      className="flex h-7 w-7 items-center justify-center rounded-md text-apagado hover:bg-realce hover:text-tinta">
      <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
        {escuro
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />}
      </svg>
    </button>
  );
}
