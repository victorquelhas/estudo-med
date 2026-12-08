import { useEffect, useState } from "react";
import { BancoContexto } from "./contexto";
import { abrirBanco } from "./db/tauri";
import { semearTopicosSeVazio } from "./db/repo";
import type { Db } from "./db/tipos";
import { PaginaSemestres } from "./pages/Semestres";
import { PaginaTopicos } from "./pages/Topicos";

type Pagina = "semestres" | "topicos" | "questoes" | "flashcards" | "materiais";

const MENU: { id: Pagina; rotulo: string; etapa?: number }[] = [
  { id: "semestres", rotulo: "Semestres" },
  { id: "topicos", rotulo: "Tópicos" },
  { id: "questoes", rotulo: "Questões", etapa: 2 },
  { id: "flashcards", rotulo: "Flashcards", etapa: 3 },
  { id: "materiais", rotulo: "Materiais", etapa: 4 },
];

export default function App() {
  const [db, setDb] = useState<Db | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [pagina, setPagina] = useState<Pagina>("semestres");

  useEffect(() => {
    abrirBanco()
      .then(async (d) => {
        await semearTopicosSeVazio(d);
        setDb(d);
      })
      .catch((e) => setFalha(String(e)));
  }, []);

  if (falha) {
    return (
      <div className="mx-auto mt-24 max-w-lg text-center">
        <p className="text-lg font-medium">Não foi possível abrir o banco local.</p>
        <p className="mt-2 text-sm text-stone-500">Abra pelo app (npm run tauri dev), não pelo navegador.</p>
        <pre className="mt-4 whitespace-pre-wrap text-left text-xs text-stone-400">{falha}</pre>
      </div>
    );
  }
  if (!db) return <p className="mt-24 text-center text-stone-500">Abrindo…</p>;

  const item = MENU.find((m) => m.id === pagina)!;

  return (
    <BancoContexto.Provider value={db}>
      <div className="flex h-full">
        <nav className="w-48 shrink-0 border-r border-stone-200 bg-stone-100 p-3">
          <p className="mb-4 px-2 text-sm font-semibold text-marca">Estudo Med</p>
          {MENU.map((m) => (
            <button key={m.id} onClick={() => setPagina(m.id)} className={`mb-0.5 flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm ${pagina === m.id ? "bg-white font-medium shadow-sm" : "text-stone-700 hover:bg-stone-200/70"}`}>
              {m.rotulo}
              {m.etapa && <span className="text-[10px] text-stone-400">em breve</span>}
            </button>
          ))}
        </nav>
        <main className="flex-1 overflow-auto">
          {pagina === "semestres" && <PaginaSemestres />}
          {pagina === "topicos" && <PaginaTopicos />}
          {item.etapa && (
            <div className="mx-auto mt-24 max-w-md text-center text-stone-500">
              <p className="text-lg font-medium text-stone-700">{item.rotulo}</p>
              <p className="mt-2 text-sm">Chega na etapa {item.etapa} do plano.</p>
            </div>
          )}
        </main>
      </div>
    </BancoContexto.Provider>
  );
}
