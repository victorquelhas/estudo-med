import { useEffect, useRef, useState } from "react";
import type { EscolhaMateria } from "../db/materias";

/** Um tema de uma matéria, com quantas questões o banco tem nele. */
export type TemaEscolhivel = { id: number; nome: string; especialidade: string; noBanco: number };
export type MateriaEscolhivel = { id: number; nome: string; especialidade: string | null; temas: TemaEscolhivel[] };

/** Por matéria: "toda" (a matéria inteira) ou os ids dos temas marcados. Matéria fora da lista = não entra. */
export type Escolha = Record<number, "toda" | number[]>;

export const escolhaParaLista = (e: Escolha): EscolhaMateria[] =>
  Object.entries(e).map(([id, v]) => (v === "toda" ? { materiaId: Number(id) } : { materiaId: Number(id), topicoIds: v }));

/** Marca ou desmarca a matéria inteira. */
export function alternarMateria(e: Escolha, m: number): Escolha {
  const { [m]: atual, ...resto } = e;
  return atual ? resto : { ...resto, [m]: "toda" };
}

/** Marca ou desmarca um tema; todos os temas marcados voltam a ser a matéria inteira. */
export function alternarTema(e: Escolha, m: number, tema: number, todos: number[]): Escolha {
  const { [m]: atual, ...resto } = e;
  const marcados = atual === "toda" ? todos : atual ?? [];
  const novos = marcados.includes(tema) ? marcados.filter((t) => t !== tema) : [...marcados, tema];
  if (!novos.length) return resto;
  return { ...resto, [m]: novos.length === todos.length && todos.every((t) => novos.includes(t)) ? "toda" : novos };
}

function Marca({ marcado, parcial, ...p }: { marcado: boolean; parcial?: boolean; onChange: () => void; "aria-label": string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!parcial; }, [parcial]);
  return <input ref={ref} type="checkbox" className="h-4 w-4 shrink-0 accent-tinta" checked={marcado} {...p} />;
}

/**
 * Matérias do semestre com os temas de cada uma, como na Visão geral da matéria.
 * Dá para marcar a matéria inteira ou só alguns temas, de uma ou de várias matérias.
 */
export function EscolhaDeTemas({ materias, escolha, setEscolha, semestreNome }: {
  materias: MateriaEscolhivel[]; escolha: Escolha; setEscolha: (e: Escolha) => void; semestreNome: string | null;
}) {
  // Abre sozinha a matéria que já tem só alguns temas marcados.
  const [abertas, setAbertas] = useState<Set<number>>(() => new Set(materias.filter((m) => Array.isArray(escolha[m.id])).map((m) => m.id)));
  const tudo = materias.length > 0 && materias.every((m) => escolha[m.id] === "toda");
  const alternarAberta = (id: number) => setAbertas((a) => { const n = new Set(a); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="lbl">Matérias e temas de {semestreNome ?? "seu semestre"}</span>
        <button className="text-xs font-medium text-tinta-2 hover:underline"
          onClick={() => setEscolha(tudo ? {} : Object.fromEntries(materias.map((m) => [m.id, "toda" as const])))}>
          {tudo ? "Desmarcar tudo" : "Marcar o semestre todo"}
        </button>
      </div>
      <div className="overflow-hidden rounded-xl border border-linha">
        {materias.map((m) => {
          const v = escolha[m.id];
          const aberta = abertas.has(m.id);
          const ids = m.temas.map((t) => t.id);
          const nTemas = v === "toda" ? m.temas.length : v?.length ?? 0;
          return (
            <div key={m.id} className="border-b border-linha-suave last:border-0">
              <div className="flex items-center gap-3 px-4 py-2.5">
                <Marca marcado={!!v} parcial={Array.isArray(v)} onChange={() => setEscolha(alternarMateria(escolha, m.id))} aria-label={`Matéria ${m.nome} inteira`} />
                <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => alternarAberta(m.id)} aria-expanded={aberta}>
                  <span className="truncate text-sm font-medium">{m.nome}</span>
                  <span className="num shrink-0 text-xs text-apagado">
                    {Array.isArray(v) ? `${nTemas} de ${m.temas.length} temas` : `${m.temas.length} ${m.temas.length === 1 ? "tema" : "temas"}`}
                  </span>
                  <span className="flex-1" />
                  <svg viewBox="0 0 16 16" className={`h-3.5 w-3.5 shrink-0 text-apagado transition-transform ${aberta ? "rotate-180" : ""}`} aria-hidden>
                    <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </button>
              </div>
              {aberta && (
                <ul className="pb-2">
                  {m.temas.length === 0 && <li className="px-11 py-1.5 text-xs text-apagado">Nenhum tema ligado ao banco. Escolha os temas na página da matéria.</li>}
                  {m.temas.map((t) => {
                    const marcado = v === "toda" || (Array.isArray(v) && v.includes(t.id));
                    return (
                      <li key={t.id}>
                        <label className="flex cursor-pointer items-center gap-3 py-1.5 pl-11 pr-4 hover:bg-realce">
                          <Marca marcado={marcado} onChange={() => setEscolha(alternarTema(escolha, m.id, t.id, ids))} aria-label={t.nome} />
                          <span className="min-w-0 flex-1 text-sm">
                            {t.nome}
                            {t.especialidade !== m.especialidade && <span className="text-xs text-apagado"> · {t.especialidade}</span>}
                          </span>
                          <span className="num text-xs text-apagado">{t.noBanco}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
