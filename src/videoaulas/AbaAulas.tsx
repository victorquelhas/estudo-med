import { useEffect, useState } from "react";
import { useBanco } from "../contexto";
import * as repo from "../db/repo";
import * as va from "../db/videoaulas";
import { abrirAulas } from "./JanelaAula";
import { IconePlay } from "./BotaoVerAula";
import { doTema, duracaoTexto, ordenarAulas, useCatalogo } from "./catalogo";

/** Aba "Aulas" da matéria: os temas dela que têm videoaula, com quanto você já viu. */
export function AbaAulas({ materiaId }: { materiaId: number }) {
  const db = useBanco();
  const catalogo = useCatalogo();
  const [caminhos, setCaminhos] = useState<string[] | null>(null);
  const [dados, setDados] = useState<{ ocultas: Set<string>; vistas: Map<string, va.Vista> } | null>(null);
  useEffect(() => {
    void repo.listarTopicosDaMateria(db, materiaId).then((ts) => setCaminhos(ts.map((t) => t.caminho).filter((c) => c.includes(" › "))));
    void Promise.all([va.ocultas(db), va.vistas(db)]).then(([o, v]) => setDados({ ocultas: new Set(o.map((x) => x.video_id)), vistas: v }));
  }, [db, materiaId]);
  if (!caminhos || !dados) return <p className="lbl">Carregando…</p>;

  const linhas = caminhos.map((c) => ({ caminho: c, aulas: ordenarAulas(doTema(c, catalogo).aulas, { ocultas: dados.ocultas }) })).filter((l) => l.aulas.length);
  const sem = caminhos.length - linhas.length;

  return (
    <div className="space-y-2">
      <p className="lbl">{linhas.length ? `${linhas.length} ${linhas.length === 1 ? "tema com aula" : "temas com aula"}` : "Nenhum tema com aula"}</p>
      {!linhas.length && <p className="text-sm text-apagado">{caminhos.length ? "Os temas desta matéria ainda não têm videoaula. O catálogo cresce a cada revisão mensal." : "Adicione temas à matéria para ver as aulas deles."}</p>}
      <ul className="divide-y divide-linha-suave">
        {linhas.map(({ caminho, aulas }) => {
          const vistas = aulas.filter((a) => (dados.vistas.get(a.id)?.fracao ?? 0) >= 0.8).length;
          const total = aulas.reduce((s, a) => s + (a.duracaoMin ?? 0), 0);
          const [, topico] = caminho.split(" › ");
          return (
            <li key={caminho} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{topico}</p>
                <p className="text-xs text-apagado">{aulas.length} {aulas.length === 1 ? "aula" : "aulas"}{total ? ` · ${duracaoTexto(total)} no total` : ""}{vistas ? ` · ${vistas} vista${vistas > 1 ? "s" : ""}` : ""}</p>
              </div>
              <button onClick={() => abrirAulas({ caminho })} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-contorno px-3.5 text-sm font-medium hover:bg-realce">
                <IconePlay className="i !h-4 !w-4" /> {vistas === aulas.length ? "Rever" : vistas || aulas.some((a) => dados.vistas.has(a.id)) ? "Continuar" : "Assistir"}
              </button>
            </li>
          );
        })}
      </ul>
      {linhas.length > 0 && sem > 0 && <p className="pt-1 text-xs text-apagado">{sem} {sem === 1 ? "tema ainda sem aula" : "temas ainda sem aula"}. O catálogo cresce a cada revisão mensal.</p>}
    </div>
  );
}
