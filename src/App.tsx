import { useCallback, useEffect, useState, type ReactNode } from "react";
import { BancoContexto, ModoContexto } from "./contexto";
import { abrirBanco, lerTextoUrl } from "./db/tauri";
import { JanelaAula } from "./videoaulas/JanelaAula";
import { carregarCatalogo } from "./videoaulas/catalogo";
import { listarMaterias, obterProvasAlvo, obterSemestreAtual, salvarAjustes, semearProvas, semearTopicosSeVazio, type Modo } from "./db/repo";
import type { Db } from "./db/tipos";
import { navegar, ouvirNavegacao, type Pagina, type Rota } from "./navegacao";
import { PaginaMaterias } from "./pages/Materias";
import { PaginaTopicos } from "./pages/Topicos";
import { PaginaProvas } from "./pages/Provas";
import { PaginaQuestoes } from "./pages/Questoes";
import { PaginaBiblioteca } from "./pages/Biblioteca";
import { PaginaAjustes } from "./pages/Ajustes";
import { PaginaFlashcards } from "./pages/Flashcards";
import { PaginaDesempenho } from "./pages/Desempenho";
import { escuroAgora, salvarTema } from "./tema";
import { Entrada } from "./pages/Entrada";
import { InicioSemestre, InicioTreino } from "./pages/Inicio";
import { PaginaMateria } from "./pages/Materia";
import { BuscaGeral } from "./components/BuscaGeral";
import { AvisoBancoNovo, ReaplicarApendices } from "./components/AtualizarBanco";
import { AvisoAppNovo } from "./components/AtualizarApp";
import { TutorialPrimeiroUso } from "./tutoriais/PrimeiroUso";
import { Marca } from "./components/Marca";

const ICONES: Record<Pagina, ReactNode> = {
  inicio: <path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />,
  materias: <path d="M12 4l8 4-8 4-8-4z M4 12l8 4 8-4 M4 16l8 4 8-4" />,
  topicos: <path d="M5 6h14M5 12h14M5 18h9" />,
  provas: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.5" /></>,
  questoes: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 12l3 3 5-6" /></>,
  flashcards: <><rect x="3" y="8" width="14" height="12" rx="2" /><path d="M7 5h12a2 2 0 0 1 2 2v10" /></>,
  desempenho: <path d="M4 20h16M7 16v-4M12 16V8M17 16v-7" />,
  ajustes: <><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>,
  materiais: <><path d="M6 4h11a1 1 0 0 1 1 1v15H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z" /><path d="M5 18a2 2 0 0 1 2-2h11" /></>,
};

/**
 * Cada modo tem o seu menu. Ajustes fica embaixo, nos dois. No semestre, os temas de cada
 * matéria ficam na página da matéria; a árvore completa de Tópicos fica só no treino.
 */
const MENUS: Record<Modo, { id: Pagina; rotulo: string }[]> = {
  semestre: [
    { id: "inicio", rotulo: "Início" },
    { id: "materias", rotulo: "Matérias" },
    { id: "questoes", rotulo: "Questões" },
    { id: "flashcards", rotulo: "Flashcards" },
    { id: "materiais", rotulo: "Biblioteca" },
    { id: "desempenho", rotulo: "Desempenho" },
    { id: "provas", rotulo: "Provas-alvo" },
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
function ProvasAtuais({ db, pagina, modo }: { db: Db; pagina: Pagina; modo: Modo }) {
  const [nomes, setNomes] = useState<string[] | null>(null);
  useEffect(() => { void obterProvasAlvo(db, modo).then((p) => setNomes(p.map((x) => x.nome))); }, [db, pagina, modo]);
  if (!nomes) return null;
  return (
    <div data-tour="provas-atuais" className="flex flex-col gap-0.5 border-t border-linha px-3 pt-4">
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
    <div data-tour="semestre-atual" className="flex flex-col gap-0.5 border-t border-linha px-3 pt-4">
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
  const [modo, setModo] = useState<Modo | null>(null);
  // A tela atual e o que ela recebeu. `nav` muda a cada navegação e recria a página
  // (clicar de novo no item do menu volta a página ao começo).
  const [rota, setRota] = useState<Rota>({ pagina: "inicio" });
  const [nav, setNav] = useState(0);
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [semestre, setSemestre] = useState<{ id: number; nome: string } | null>(null);
  const ir = useCallback((r: Rota) => { setRota(r); setNav((n) => n + 1); }, []);
  const entrar = useCallback((m: Modo) => {
    setModo(m); ir({ pagina: "inicio" });
    if (db) void salvarAjustes(db, { modo: m });
  }, [db, ir]);

  useEffect(() => {
    const parar = ouvirNavegacao(ir);
    // Cmd+K (Ctrl+K fora do Mac) abre a busca geral de qualquer tela.
    const atalho = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setBuscaAberta((a) => !a); } };
    window.addEventListener("keydown", atalho);
    return () => { parar(); window.removeEventListener("keydown", atalho); };
  }, [ir]);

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
        // Catálogo de videoaulas: o guardado agora; o da internet, no máximo uma vez por dia, sem atrasar a abertura.
        setTimeout(() => void carregarCatalogo(d, lerTextoUrl).catch(() => {}), 3000);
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

  const pagina = rota.pagina;
  const itemMenu = (m: { id: Pagina; rotulo: string }) => (
    <button key={m.id} data-tour={`menu-${m.id}`} onClick={() => navegar({ pagina: m.id } as Rota)} aria-current={pagina === m.id ? "page" : undefined}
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
            <Marca />
            <span className="flex-1 text-[15px] font-semibold tracking-tight">Estudo Med</span>
            <BotaoTema />
          </div>
          <div role="radiogroup" aria-label="Modo" className="mb-4 grid grid-cols-2 rounded-lg bg-realce p-0.5 text-xs font-medium">
            {(["semestre", "treino"] as Modo[]).map((m) => (
              <button key={m} role="radio" aria-checked={modo === m} onClick={() => { if (m !== modo) entrar(m); }}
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
          {modo === "semestre" ? <SemestreAtual db={db} pagina={pagina} /> : <ProvasAtuais db={db} pagina={pagina} modo={modo} />}
        </nav>
        <main key={nav} className="flex-1 overflow-auto">
          <Tela rota={rota} modo={modo} />
        </main>
      </div>
      <BuscaGeral aberta={buscaAberta} aoFechar={() => setBuscaAberta(false)} />
      <AvisoBancoNovo />
      <AvisoAppNovo />
      <ReaplicarApendices />
      <JanelaAula />
      <TutorialPrimeiroUso key={modo} tipo={modo} />
      </ModoContexto.Provider>
    </BancoContexto.Provider>
  );
}

/** A página de cada rota. */
function Tela({ rota, modo }: { rota: Rota; modo: Modo }) {
  switch (rota.pagina) {
    case "inicio": return modo === "semestre" ? <InicioSemestre /> : <InicioTreino />;
    case "materias": return rota.materia ? <PaginaMateria materiaId={rota.materia} abaInicial={rota.aba} /> : <PaginaMaterias />;
    case "topicos": return <PaginaTopicos />;
    case "provas": return <PaginaProvas />;
    case "desempenho": return <PaginaDesempenho key={modo} />;
    case "ajustes": return <PaginaAjustes importar={rota.importar} />;
    case "materiais": return <PaginaBiblioteca inicial={rota.material ?? null} />;
    case "questoes": return <PaginaQuestoes temasIniciais={rota.temas ?? []} materia={rota.materia ?? null} questao={rota.questao ?? null} serie={rota.serie ?? null} rever={!!rota.rever} />;
    case "flashcards": return <PaginaFlashcards materia={rota.materia ?? null} revisarTudo={!!rota.revisarTudo} card={rota.card ?? null} foco={rota.foco ?? null} />;
  }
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
