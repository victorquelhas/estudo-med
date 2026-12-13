import { useEffect, useState, type ReactNode } from "react";
import * as repo from "../db/repo";
import type { Modo } from "../db/repo";
import { useBanco } from "../contexto";
import { TutorialPrimeiroUso } from "../tutoriais/PrimeiroUso";

const MODOS: { id: Modo; tecla: string; titulo: string; texto: string; icone: ReactNode }[] = [
  {
    id: "semestre", tecla: "1", titulo: "Estudo do semestre",
    texto: "Matérias, aulas, resumos e materiais da faculdade. Questões e cards só dos temas do semestre.",
    icone: <path d="M12 4l8 4-8 4-8-4z M4 12l8 4 8-4 M4 16l8 4 8-4" />,
  },
  {
    id: "treino", tecla: "2", titulo: "Flashcards e questões",
    texto: "Revisão dos cards, questões por tema e simulados das provas-alvo, para a residência.",
    icone: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 12l3 3 5-6" /></>,
  },
];

/** Tela de entrada: saudação, dias seguidos de uso e a escolha do modo. Teclas 1 e 2 escolhem; Enter repete o último. */
export function Entrada({ aoEntrar }: { aoEntrar: (modo: Modo) => void }) {
  const db = useBanco();
  const [dias, setDias] = useState<number | null>(null);
  const [nome, setNome] = useState("");
  const [ultimo, setUltimo] = useState<Modo | null>(null);

  useEffect(() => {
    void repo.registrarUso(db).then(setDias);
    void repo.obterAjustes(db).then((a) => { setNome(a.nome.trim()); setUltimo(a.modo); });
  }, [db]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const m = MODOS.find((x) => x.tecla === e.key)?.id ?? (e.key === "Enter" && ultimo ? ultimo : null);
      if (m) aoEntrar(m);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [aoEntrar, ultimo]);

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-fundo px-8 text-center">
      <div className="mb-8 flex h-10 w-10 items-center justify-center rounded-xl bg-tinta"><div className="h-3 w-3 rounded-full bg-acento" /></div>
      <h1 className="text-[44px] font-semibold leading-tight tracking-tight">{repo.saudacao()}{nome ? `, ${nome}` : ""}.</h1>
      <p className="mt-4 h-7 text-lg text-tinta-2">
        {dias !== null && (dias === 1 ? "Primeiro dia da sequência. Bora começar." : <><span className="num font-semibold text-acento-texto">{dias}</span> dias seguidos de estudo.</>)}
      </p>
      <p className="lbl mb-4 mt-12">O que vamos fazer hoje?</p>
      <div data-tour="entrada-modos" className="grid w-full max-w-3xl grid-cols-2 gap-4">
        {MODOS.map((m) => (
          <button key={m.id} onClick={() => aoEntrar(m.id)}
            className={`group flex flex-col items-start gap-3 rounded-2xl border bg-superficie p-6 text-left transition hover:border-tinta hover:shadow-sm ${ultimo === m.id ? "border-tinta" : "border-linha"}`}>
            <span className="flex w-full items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-realce group-hover:bg-tinta group-hover:text-superficie">
                <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{m.icone}</svg>
              </span>
              <kbd className="num rounded-md border border-linha px-2 py-0.5 text-xs text-apagado">{m.tecla}</kbd>
            </span>
            <span className="text-xl font-semibold tracking-tight">{m.titulo}</span>
            <span className="text-sm leading-relaxed text-apagado">{m.texto}</span>
            {ultimo === m.id && <span className="text-xs font-medium text-acento-texto">Último usado · Enter</span>}
          </button>
        ))}
      </div>
      <TutorialPrimeiroUso tipo="geral" />
    </div>
  );
}
