import { useEffect, useState } from "react";
import { buscarTopicos, normalizar } from "../db/repo";
import type { Topico } from "../db/tipos";
import { useBanco } from "../contexto";
import { Botao, Campo } from "./ui";

type Resultado = Topico & { caminho: string };

/** Busca na árvore de tópicos; se não achar, oferece criar um tópico novo com o texto digitado. */
export function SeletorTopico({ aoEscolher, aoCriar, jaLigados }: { aoEscolher: (t: Resultado) => void; aoCriar?: (nome: string) => void; jaLigados: Set<number> }) {
  const db = useBanco();
  const [termo, setTermo] = useState("");
  const [resultados, setResultados] = useState<Resultado[]>([]);

  useEffect(() => {
    let vivo = true;
    if (termo.trim().length < 2) {
      setResultados([]);
      return;
    }
    buscarTopicos(db, termo, 12).then((r) => vivo && setResultados(r));
    return () => {
      vivo = false;
    };
  }, [db, termo]);

  const exato = resultados.some((r) => normalizar(r.nome) === normalizar(termo));

  return (
    <div className="relative">
      <Campo className="w-full" placeholder="Adicionar tópico: digite para buscar (ex.: síncope)" value={termo} onChange={(e) => setTermo(e.target.value)} />
      {termo.trim().length >= 2 && (
        <div className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-md border border-linha bg-superficie shadow-lg">
          {resultados.map((r) => (
            <button
              key={r.id}
              disabled={jaLigados.has(r.id)}
              onClick={() => { aoEscolher(r); setTermo(""); }}
              className="block w-full px-3 py-1.5 text-left text-sm hover:bg-realce disabled:text-apagado/60 disabled:hover:bg-superficie"
            >
              {r.caminho}
              {jaLigados.has(r.id) && <span className="ml-2 text-xs">(já ligado)</span>}
            </button>
          ))}
          {!exato && aoCriar && (
            <div className="border-t border-linha-suave p-2">
              <Botao variante="secundario" className="w-full" onClick={() => { aoCriar(termo); setTermo(""); }}>
                Criar tópico novo “{termo.trim()}”
              </Botao>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
