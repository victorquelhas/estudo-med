import { useEffect, useState } from "react";
import * as repo from "../db/repo";
import { useBanco } from "../contexto";

/** Tela de entrada: saudação e dias seguidos de uso. Um clique (ou qualquer tecla) entra no app. */
export function Entrada({ aoEntrar }: { aoEntrar: () => void }) {
  const db = useBanco();
  const [dias, setDias] = useState<number | null>(null);
  const [nome, setNome] = useState("");
  useEffect(() => {
    void repo.registrarUso(db).then(setDias);
    void repo.obterAjustes(db).then((a) => setNome(a.nome.trim()));
    const tecla = () => aoEntrar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [db, aoEntrar]);

  return (
    <button onClick={aoEntrar} aria-label="Entrar no app"
      className="flex h-full w-full cursor-default flex-col items-center justify-center bg-fundo text-center">
      <div className="mb-10 flex h-10 w-10 items-center justify-center rounded-xl bg-tinta"><div className="h-3 w-3 rounded-full bg-acento" /></div>
      <h1 className="text-[44px] font-semibold leading-tight tracking-tight">{repo.saudacao()}{nome ? `, ${nome}` : ""}.</h1>
      {dias !== null && (
        <p className="mt-5 text-lg text-tinta-2">
          {dias === 1 ? "Primeiro dia da sequência. Bora começar." : <><span className="num font-semibold text-acento-texto">{dias}</span> dias seguidos de estudo.</>}
        </p>
      )}
      <span className="mt-16 text-xs tracking-wide text-apagado">clique para entrar</span>
    </button>
  );
}
