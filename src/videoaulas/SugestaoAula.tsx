import { useEffect, useState } from "react";
import { useBanco } from "../contexto";
import * as va from "../db/videoaulas";
import type { TemaDesempenho } from "../db/desempenho";
import { abrirAulas } from "./JanelaAula";
import { IconePlay } from "./BotaoVerAula";
import { doTema, duracaoTexto, ordenarAulas, useCatalogo, type Aula } from "./catalogo";

/**
 * Sugestão de aula no Desempenho: o tema mais fraco que tem aula que você ainda não terminou.
 * Some quando não há nenhum.
 */
export function SugestaoAula({ temas }: { temas: TemaDesempenho[] }) {
  const db = useBanco();
  const catalogo = useCatalogo();
  const [dados, setDados] = useState<{ ocultas: Set<string>; vistas: Map<string, va.Vista>; notas: Map<string, number> } | null>(null);
  useEffect(() => {
    let vivo = true;
    void Promise.all([va.ocultas(db), va.vistas(db), va.opinioes(db)]).then(([o, v, ops]) => {
      if (vivo) setDados({ ocultas: new Set(o.map((x) => x.video_id)), vistas: v, notas: va.notasPonderadas(ops) });
    });
    return () => { vivo = false; };
  }, [db]);
  if (!dados) return null;

  let achado: { tema: TemaDesempenho; aula: Aula } | null = null;
  for (const t of temas) {
    const aulas = ordenarAulas(doTema(t.caminho, catalogo).aulas, { ocultas: dados.ocultas, nota: dados.notas });
    const aula = aulas.find((a) => (dados.vistas.get(a.id)?.fracao ?? 0) < 0.8);
    if (aula) { achado = { tema: t, aula }; break; }
  }
  if (!achado) return null;
  const { tema, aula } = achado;
  const p = tema.taxa === null ? null : Math.round(tema.taxa * 100);
  const comecou = (dados.vistas.get(aula.id)?.fracao ?? 0) > 0;

  return (
    <button onClick={() => abrirAulas({ caminho: tema.caminho, videoId: aula.id })}
      className="group mt-4 flex w-full items-center gap-4 rounded-xl border border-linha bg-superficie px-5 py-4 text-left hover:border-contorno">
      <span className="grid h-11 w-11 flex-none place-items-center rounded-full bg-acento/10 text-acento-texto"><IconePlay className="i !h-6 !w-6" /></span>
      <span className="min-w-0 flex-1">
        <span className="lbl block">Aula sugerida · {tema.topico || tema.especialidade}{p !== null ? ` · você acerta ${p}%` : ""}</span>
        <span className="mt-0.5 block truncate font-medium">{aula.titulo}</span>
        <span className="block text-xs text-apagado">{[aula.canal, duracaoTexto(aula.duracaoMin)].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="flex-none rounded-full border border-contorno px-4 py-1.5 text-sm font-medium group-hover:bg-realce">{comecou ? "Continuar" : "Assistir"}</span>
    </button>
  );
}
