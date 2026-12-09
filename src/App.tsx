import { useCallback, useEffect, useState, type ReactNode } from "react";
import { BancoContexto } from "./contexto";
import { abrirBanco } from "./db/tauri";
import { listarMaterias, obterSemestreAtual, semearProvas, semearTopicosSeVazio } from "./db/repo";
import type { Db } from "./db/tipos";
import { PaginaSemestres } from "./pages/Semestres";
import { PaginaTopicos } from "./pages/Topicos";
import { PaginaProvas } from "./pages/Provas";
import { PaginaQuestoes, type MateriaPratica } from "./pages/Questoes";
import { PaginaBiblioteca } from "./pages/Biblioteca";
import { PaginaAjustes } from "./pages/Ajustes";
import { PaginaFlashcards } from "./pages/Flashcards";
import { Entrada } from "./pages/Entrada";

type Pagina = "semestres" | "topicos" | "provas" | "questoes" | "flashcards" | "materiais" | "ajustes";

const ICONES: Record<Pagina, ReactNode> = {
  semestres: <path d="M12 4l8 4-8 4-8-4z M4 12l8 4 8-4 M4 16l8 4 8-4" />,
  topicos: <path d="M5 6h14M5 12h14M5 18h9" />,
  provas: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.5" /></>,
  questoes: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 12l3 3 5-6" /></>,
  flashcards: <><rect x="3" y="8" width="14" height="12" rx="2" /><path d="M7 5h12a2 2 0 0 1 2 2v10" /></>,
  ajustes: <><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>,
  materiais: <><path d="M6 4h11a1 1 0 0 1 1 1v15H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z" /><path d="M5 18a2 2 0 0 1 2-2h11" /></>,
};

const MENU: { id: Pagina; rotulo: string; etapa?: number }[] = [
  { id: "semestres", rotulo: "Matérias" },
  { id: "topicos", rotulo: "Tópicos" },
  { id: "provas", rotulo: "Provas-alvo" },
  { id: "questoes", rotulo: "Questões" },
  { id: "flashcards", rotulo: "Flashcards" },
  { id: "materiais", rotulo: "Biblioteca" },
  { id: "ajustes", rotulo: "Ajustes" },
];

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
  const [pagina, setPagina] = useState<Pagina>("semestres");
  const [entrou, setEntrou] = useState(false);
  const entrar = useCallback(() => setEntrou(true), []);
  const [temasIniciais, setTemasIniciais] = useState<{ especialidade: string; topico: string }[]>([]);

  const [materiaPratica, setMateriaPratica] = useState<MateriaPratica | null>(null);
  const [materiaRevisao, setMateriaRevisao] = useState<MateriaPratica | null>(null);
  const [materialAberto, setMaterialAberto] = useState<number | null>(null);

  useEffect(() => {
    const ir = (e: Event) => { setMateriaPratica(null); setTemasIniciais((e as CustomEvent).detail); setPagina("questoes"); };
    const irMateria = (e: Event) => { setMateriaPratica((e as CustomEvent).detail); setPagina("questoes"); };
    const revisar = (e: Event) => { setMateriaRevisao((e as CustomEvent).detail); setPagina("flashcards"); };
    const abrirMat = (e: Event) => { setMaterialAberto((e as CustomEvent).detail); setPagina("materiais"); };
    window.addEventListener("abrir-material", abrirMat);
    window.addEventListener("praticar", ir);
    window.addEventListener("praticar-materia", irMateria);
    window.addEventListener("revisar-materia", revisar);
    return () => { window.removeEventListener("praticar", ir); window.removeEventListener("praticar-materia", irMateria); window.removeEventListener("revisar-materia", revisar); window.removeEventListener("abrir-material", abrirMat); };
  }, []);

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

  if (!entrou) return <BancoContexto.Provider value={db}><Entrada aoEntrar={entrar} /></BancoContexto.Provider>;

  const item = MENU.find((m) => m.id === pagina)!;

  return (
    <BancoContexto.Provider value={db}>
      <div className="flex h-full">
        <nav aria-label="Principal" className="flex w-56 shrink-0 flex-col gap-1 border-r border-linha bg-lateral px-4 py-6">
          <div className="flex items-center gap-2.5 px-3 pb-7">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-tinta"><div className="h-2 w-2 rounded-full bg-acento" /></div>
            <span className="text-[15px] font-semibold tracking-tight">Estudo Med</span>
          </div>
          {MENU.map((m) => (
            <button key={m.id} onClick={() => { setPagina(m.id); setMateriaPratica(null); setMateriaRevisao(null); setTemasIniciais([]); setMaterialAberto(null); }} aria-current={pagina === m.id ? "page" : undefined}
              className={`flex h-10 items-center gap-3 rounded-lg px-3 text-left ${pagina === m.id ? "bg-tinta text-superficie" : "text-tinta-2 hover:bg-realce hover:text-tinta"}`}>
              <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{ICONES[m.id]}</svg>
              {m.rotulo}
              {m.etapa && <span className="ml-auto text-[10px] opacity-60">em breve</span>}
            </button>
          ))}
          <div className="flex-1" />
          <SemestreAtual db={db} pagina={pagina} />
        </nav>
        <main className="flex-1 overflow-auto">
          {pagina === "semestres" && <PaginaSemestres />}
          {pagina === "topicos" && <PaginaTopicos />}
          {pagina === "provas" && <PaginaProvas />}
          {pagina === "questoes" && <PaginaQuestoes key={JSON.stringify([temasIniciais, materiaPratica])} temasIniciais={temasIniciais} materia={materiaPratica} />}
          {pagina === "ajustes" && <PaginaAjustes />}
          {pagina === "materiais" && <PaginaBiblioteca key={materialAberto ?? 0} inicial={materialAberto} />}
          {pagina === "flashcards" && <PaginaFlashcards key={materiaRevisao?.materiaId ?? 0} materia={materiaRevisao} />}
          {item.etapa && (
            <div className="mx-auto mt-24 max-w-md text-center text-apagado">
              <p className="text-lg font-medium text-tinta-2">{item.rotulo}</p>
              <p className="mt-2 text-sm">Chega na etapa {item.etapa} do plano.</p>
            </div>
          )}
        </main>
      </div>
    </BancoContexto.Provider>
  );
}
