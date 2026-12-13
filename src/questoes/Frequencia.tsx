import { useEffect, useState } from "react";
import { useBanco, useModo } from "../contexto";
import { obterProvasAlvo } from "../db/repo";
import { temasDoBanco } from "../db/questoes";
import type { Db } from "../db/tipos";
import { frequenciaNoMapa, mapaDeFrequencia, type Frequencia } from "../simulado/planejar";

let cache: { chave: string; mapa: Map<string, Frequencia> } | null = null;

/**
 * Marcadores de frequência dos temas para as provas-alvo atuais.
 * Devolve uma função caminho → marcador (ou null). Sem provas-alvo, nada é marcado.
 */
export function useFrequencia(banco: Db | null): (caminho: string) => Frequencia | null {
  const db = useBanco();
  const { modo } = useModo();
  const [mapa, setMapa] = useState<Map<string, Frequencia>>(cache?.mapa ?? new Map());
  useEffect(() => {
    if (!banco) return;
    let vivo = true;
    void (async () => {
      const alvos = await obterProvasAlvo(db, modo);
      const chave = alvos.map((a) => `${a.id}:${JSON.stringify(a.perfil).length}`).join(",");
      if (cache?.chave !== chave) cache = { chave, mapa: mapaDeFrequencia(alvos.map((a) => a.perfil), await temasDoBanco(banco)) };
      if (vivo) setMapa(cache.mapa);
    })();
    return () => { vivo = false; };
  }, [db, banco, modo]);
  return (caminho) => frequenciaNoMapa(mapa, caminho);
}

const ESTILO = {
  alta: "bg-acento/15 text-acento-texto",
  acima: "bg-acento/10 text-acento-texto",
  baixa: "bg-linha-suave text-apagado",
} as const;
const ROTULO = { alta: "Alta frequência", acima: "Acima da média", baixa: "Pouco cobrado" } as const;

/** Marcador do tema: "Alta frequência", "Acima da média" ou "Pouco cobrado", com o motivo ao passar o mouse. */
export function MarcadorFrequencia({ f, compacto = false }: { f: Frequencia | null; compacto?: boolean }) {
  if (!f) return null;
  return (
    <span title={f.motivo} className={`inline-flex shrink-0 items-center gap-1 rounded-full font-semibold ${compacto ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"} ${ESTILO[f.nivel]}`}>
      {f.nivel !== "baixa" && <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden="true"><path d="M6 1l1.5 3.2 3.5.4-2.6 2.4.7 3.5L6 8.8 2.9 10.5l.7-3.5L1 4.6l3.5-.4z" fill="currentColor" /></svg>}
      {ROTULO[f.nivel]}
      <span className="sr-only">: {f.motivo}</span>
    </span>
  );
}
