import { useEffect, useState } from "react";
import * as repo from "../db/repo";
import type { Ajustes } from "../db/repo";
import { useBanco, useBancoQuestoes } from "../contexto";
import { Importar } from "./Importar";
import { SecaoApendices, SecaoBanco } from "../components/AtualizarBanco";
import { salvarTema, temaSalvo, type Tema } from "../tema";
import { SecaoAtualizacaoApp } from "../components/AtualizarApp";
import { Botao } from "../components/ui";
import { Tour } from "../tutoriais/Tour";
import { PASSOS } from "../tutoriais/PrimeiroUso";

/** Ajustes do app. `importar` abre direto a tela de importar questões (parte do banco de questões). */
export function PaginaAjustes({ importar = false }: { importar?: boolean }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const [a, setA] = useState<Ajustes | null>(null);
  const [importando, setImportando] = useState(importar);
  useEffect(() => { void repo.obterAjustes(db).then(setA); }, [db]);
  if (importando && banco) return <Importar banco={banco} aoVoltar={() => setImportando(false)} />;
  if (!a) return null;
  return (
    <div className="mx-auto max-w-4xl p-8">
      <h1 className="mb-6 text-[32px] font-semibold leading-tight tracking-tight">Ajustes</h1>
      <Aparencia />
      <section className="mb-5 rounded-xl border border-linha bg-superficie p-5">
        <p className="lbl mb-3">Tela de entrada</p>
        <label className="flex items-center gap-3 px-2 text-sm">
          <span className="font-medium">Como te chamar</span>
          <input className="h-9 w-56 rounded-lg border border-borda-campo bg-superficie px-3" placeholder="Seu nome" defaultValue={a.nome}
            onBlur={async (e) => setA(await repo.salvarAjustes(db, { nome: e.target.value.trim() }))} />
        </label>
      </section>
      <section className="mb-5 rounded-xl border border-linha bg-superficie p-5">
        <p className="lbl mb-3">Meta do dia</p>
        <label className="flex items-center gap-3 px-2 text-sm">
          <span className="font-medium">Questões por dia</span>
          <input type="number" min={0} max={500} className="h-9 w-24 rounded-lg border border-borda-campo bg-superficie px-3" value={a.metaQuestoes}
            onChange={async (e) => setA(await repo.salvarAjustes(db, { metaQuestoes: Math.max(0, Math.min(500, Number(e.target.value) || 0)) }))} />
          <span className="text-apagado">O anel do Início soma essa meta aos cards que vencem no dia.</span>
        </label>
      </section>
      <section className="mt-5 rounded-xl border border-linha bg-superficie p-5">
        <p className="lbl mb-3">Flashcards</p>
        <label className="flex cursor-pointer gap-3 rounded-lg px-2 py-2.5 hover:bg-realce">
          <input type="checkbox" className="mt-1 accent-tinta" checked={a.cardsDosErros} onChange={async (e) => setA(await repo.salvarAjustes(db, { cardsDosErros: e.target.checked }))} />
          <span><span className="block font-medium">Criar flashcard das questões que eu errar</span>
            <span className="text-sm text-apagado">Vai para o baralho "Erros de questões". Desligado, você ainda pode criar o card de um erro pelo botão na própria questão. Nos simulados, os cards são criados no fim.</span></span>
        </label>
        <label className="mt-2 flex items-center gap-3 px-2 py-2.5 text-sm">
          <span className="font-medium">Cards novos por dia</span>
          <input type="number" min={0} max={500} className="h-9 w-24 rounded-lg border border-borda-campo bg-superficie px-3" value={a.novosPorDia}
            onChange={async (e) => setA(await repo.salvarAjustes(db, { novosPorDia: Math.max(0, Math.min(500, Number(e.target.value) || 0)) }))} />
        </label>
      </section>
      <SecaoBanco aoImportar={banco ? () => setImportando(true) : undefined} />
      <SecaoApendices />
      <SecaoAtualizacaoApp />
      <Tutoriais />
    </div>
  );
}

function Aparencia() {
  const [tema, setTema] = useState<Tema>(temaSalvo());
  const opcoes: [Tema, string, string][] = [["claro", "Claro", "Fundo cinza claro"], ["escuro", "Escuro", "Melhor à noite"], ["sistema", "Igual ao sistema", "Segue o Mac ou o Windows"]];
  return (
    <section className="mb-5 rounded-xl border border-linha bg-superficie p-5">
      <p className="lbl mb-3">Aparência</p>
      <div role="radiogroup" aria-label="Aparência" className="grid grid-cols-3 gap-3">
        {opcoes.map(([id, nome, dica]) => (
          <button key={id} role="radio" aria-checked={tema === id} onClick={() => { salvarTema(id); setTema(id); }}
            className={`rounded-xl border p-3 text-left ${tema === id ? "border-tinta ring-1 ring-tinta" : "border-linha hover:bg-lateral"}`}>
            <span className={`mb-2 flex h-14 overflow-hidden rounded-lg border border-linha`}>
              {id !== "escuro" && <span className="flex flex-1 items-end gap-1 bg-[#E9E8E3] p-2"><span className="h-6 w-3 rounded bg-[#FAFAF8]" /><span className="h-3 flex-1 rounded bg-[#1D1D1B]" /></span>}
              {id !== "claro" && <span className="flex flex-1 items-end gap-1 bg-[#191917] p-2"><span className="h-6 w-3 rounded bg-[#252523]" /><span className="h-3 flex-1 rounded bg-[#ECEAE4]" /></span>}
            </span>
            <span className="block text-sm font-medium">{nome}</span>
            <span className="block text-xs text-apagado">{dica}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Rever os tutoriais de primeiro uso (eles só aparecem sozinhos uma vez). */
function Tutoriais() {
  const [aberto, setAberto] = useState<repo.Tutorial | null>(null);
  const opcoes: [repo.Tutorial, string][] = [["geral", "Visão geral do app"], ["semestre", "Estudo do semestre"], ["treino", "Flashcards e questões"]];
  return (
    <section className="mt-5 rounded-xl border border-linha bg-superficie p-5">
      <h2 className="lbl">Tutoriais</h2>
      <p className="mt-2 text-sm text-apagado">Os tutoriais aparecem sozinhos só na primeira vez. Aqui dá para ver de novo quando quiser.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {opcoes.map(([id, nome]) => <Botao key={id} variante="secundario" onClick={() => setAberto(id)}>{nome}</Botao>)}
      </div>
      {aberto && <Tour passos={PASSOS[aberto]} aoFechar={() => setAberto(null)} />}
    </section>
  );
}
