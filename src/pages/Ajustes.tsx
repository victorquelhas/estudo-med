import { useEffect, useState } from "react";
import * as repo from "../db/repo";
import type { Ajustes } from "../db/repo";
import { useBanco } from "../contexto";

export function PaginaAjustes() {
  const db = useBanco();
  const [a, setA] = useState<Ajustes | null>(null);
  useEffect(() => { void repo.obterAjustes(db).then(setA); }, [db]);
  if (!a) return null;
  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="mb-6 text-[32px] font-semibold leading-tight tracking-tight">Ajustes</h1>
      <section className="rounded-xl border border-linha bg-superficie p-5">
        <p className="lbl mb-3">Questões por tema e por área</p>
        <Opcao marcada={a.priorizarBancasNoTema} aoMudar={async () => setA(await repo.salvarAjustes(db, { priorizarBancasNoTema: true }))}
          titulo="Priorizar minhas bancas-alvo" texto="Mostra mais questões das provas-alvo e das bancas irmãs mais parecidas, sem sair do tema escolhido." />
        <Opcao marcada={!a.priorizarBancasNoTema} aoMudar={async () => setA(await repo.salvarAjustes(db, { priorizarBancasNoTema: false }))}
          titulo="Só pelo tema" texto="Todas as bancas valem o mesmo. Os simulados continuam seguindo as provas-alvo." />
      </section>
    </div>
  );
}

function Opcao({ marcada, aoMudar, titulo, texto }: { marcada: boolean; aoMudar: () => void; titulo: string; texto: string }) {
  return (
    <label className="flex cursor-pointer gap-3 rounded-lg px-2 py-2.5 hover:bg-realce">
      <input type="radio" className="mt-1 accent-tinta" checked={marcada} onChange={aoMudar} />
      <span><span className="block font-medium">{titulo}</span><span className="text-sm text-apagado">{texto}</span></span>
    </label>
  );
}
