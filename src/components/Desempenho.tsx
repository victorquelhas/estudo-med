import { useEffect, useState } from "react";
import * as repo from "../db/repo";
import * as mt from "../db/materias";
import * as dp from "../db/desempenho";
import { useBanco, useBancoQuestoes, useModo } from "../contexto";

/** Matéria do semestre com os temas dela (para o acerto por matéria). */
export interface MateriaDoEscopo { id: number; nome: string; caminhos: string[] }

export interface DadosDesempenho {
  relatorio: dp.Relatorio;
  historico: { tentativas: dp.Tentativa[]; revisoes: dp.Revisao[] };
  /** Só no modo semestre. */
  materias: MateriaDoEscopo[] | null;
  semestre: string | null;
  temBanco: boolean;
}

/**
 * Relatório do modo atual: no semestre, só os temas e cards das matérias do semestre atual;
 * no treino (residência), tudo. `versao` muda para recalcular.
 */
export function useDesempenho(versao = 0): DadosDesempenho | null {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const { modo, semestreId, semestreNome } = useModo();
  const [dados, setDados] = useState<DadosDesempenho | null>(null);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const historico = await dp.lerHistorico(db, banco);
      let materias: MateriaDoEscopo[] | null = null;
      let caminhos: string[] | null = null, guids: Set<string> | null = null;
      if (modo === "semestre") {
        materias = [];
        if (semestreId) for (const m of await repo.listarMaterias(db, semestreId)) {
          materias.push({ id: m.id, nome: m.nome, caminhos: (await repo.listarTopicosDaMateria(db, m.id)).map((t) => t.caminho).filter((c) => c.includes(" › ")) });
        }
        caminhos = [...new Set(materias.flatMap((m) => m.caminhos))];
        guids = new Set((await mt.cardsDasMaterias(db, materias.map((m) => m.id))).map((c) => c.guid));
      }
      const relatorio = dp.calcularRelatorio(historico, { caminhos, guids });
      if (vivo) setDados({ relatorio, historico, materias, semestre: modo === "semestre" ? semestreNome : null, temBanco: !!banco });
    })();
    return () => { vivo = false; };
  }, [db, banco, modo, semestreId, semestreNome, versao]);
  return dados;
}

export const pct = (a: number, f: number) => (f ? Math.round((a / f) * 100) : 0);

/** Widget do Início: dias seguidos, questões e acerto da semana, e quantos pontos fracos há. */
export function WidgetDesempenho({ aoAbrir }: { aoAbrir: () => void }) {
  const d = useDesempenho();
  const r = d?.relatorio;
  return (
    <section className="rounded-2xl border border-linha bg-superficie p-5">
      <div className="mb-3 flex items-center justify-between">
        <p className="lbl">Desempenho{d?.semestre ? " no semestre" : ""}</p>
        <button className="text-xs font-medium text-tinta-2 hover:underline" onClick={aoAbrir}>Ver monitor</button>
      </div>
      {!r ? <p className="text-sm text-apagado">Calculando…</p> : (
        <button className="grid w-full grid-cols-3 gap-3 text-left" onClick={aoAbrir} title="Abrir o monitor de desempenho">
          <span>
            <span className="num block text-[28px] font-semibold leading-none text-acento-texto">{r.sequencia}</span>
            <span className="text-xs text-apagado">{r.sequencia === 1 ? "dia seguido" : "dias seguidos"}</span>
          </span>
          <span>
            <span className="num block text-[28px] font-semibold leading-none">{r.semana.feitas}{r.semana.feitas > 0 && <span className="text-sm font-medium text-apagado"> {pct(r.semana.acertos, r.semana.feitas)}%</span>}</span>
            <span className="text-xs text-apagado">na semana</span>
          </span>
          <span>
            <span className="num block text-[28px] font-semibold leading-none">{r.fracos.length}</span>
            <span className="text-xs text-apagado">{r.fracos.length === 1 ? "ponto fraco" : "pontos fracos"}</span>
          </span>
        </button>
      )}
    </section>
  );
}
