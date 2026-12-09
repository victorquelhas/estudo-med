import { useEffect, useMemo, useRef, useState } from "react";
import { useBanco, useBancoQuestoes } from "../contexto";
import { buscarTudo, type ResultadoBusca } from "../db/busca";

const disparar = (nome: string, detalhe?: unknown) => window.dispatchEvent(new CustomEvent(nome, { detail: detalhe }));

interface Item { chave: string; grupo: string; titulo: string; detalhe?: string; acao: () => void }

const GRUPOS = ["Matérias", "Temas", "Questões", "Flashcards", "Biblioteca"];

function itensDe(r: ResultadoBusca): Item[] {
  return [
    ...r.materias.map((m) => ({ chave: `m${m.id}`, grupo: "Matérias", titulo: m.nome, detalhe: `Semestre ${m.semestre}`, acao: () => disparar("abrir-materia", m.id) })),
    ...r.temas.map((t) => ({ chave: `t${t.id}`, grupo: "Temas", titulo: t.topico || t.especialidade, detalhe: t.topico ? `${t.especialidade} · praticar questões` : "Especialidade inteira · praticar questões", acao: () => disparar("praticar", [{ especialidade: t.especialidade, topico: t.topico }]) })),
    ...r.questoes.map((q) => ({ chave: `q${q.id}`, grupo: "Questões", titulo: q.trecho, detalhe: [q.banca ?? "Banca não informada", q.ano, q.tema].filter(Boolean).join(" · "), acao: () => disparar("abrir-questao", q.id) })),
    ...r.cards.map((c) => ({ chave: `c${c.guid}`, grupo: "Flashcards", titulo: c.frente, detalhe: `${c.baralho.split("::").join(" › ")}${c.verso ? ` · ${c.verso}` : ""}`, acao: () => disparar("abrir-card", { baralho: c.baralhoId, guid: c.guid }) })),
    ...r.materiais.map((m) => ({ chave: `b${m.id}`, grupo: "Biblioteca", titulo: m.titulo, detalhe: m.tipo === "arquivo" ? "Arquivo" : m.tipo === "resumo" ? "Resumo" : "Link", acao: () => disparar("abrir-material", m.id) })),
  ];
}

/** Busca em tudo (Cmd+K): matérias, temas, questões, flashcards e biblioteca. */
export function BuscaGeral({ aberta, aoFechar }: { aberta: boolean; aoFechar: () => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const [termo, setTermo] = useState("");
  const [r, setR] = useState<ResultadoBusca | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [sel, setSel] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLDivElement>(null);

  useEffect(() => { if (aberta) { setSel(0); setTimeout(() => campo.current?.select(), 0); } }, [aberta]);

  useEffect(() => {
    if (!aberta) return;
    let vivo = true;
    setBuscando(true);
    const t = setTimeout(() => {
      void buscarTudo(db, banco, termo).then((x) => { if (vivo) { setR(x); setSel(0); setBuscando(false); } })
        .catch((e) => { console.error(e); if (vivo) setBuscando(false); });
    }, 220);
    return () => { vivo = false; clearTimeout(t); };
  }, [db, banco, termo, aberta]);

  const itens = useMemo(() => (r ? itensDe(r) : []), [r]);
  useEffect(() => { lista.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" }); }, [sel]);

  if (!aberta) return null;
  const escolher = (it: Item) => { aoFechar(); it.acao(); };
  const teclas = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); aoFechar(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(itens.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter" && itens[sel]) { e.preventDefault(); escolher(itens[sel]); }
  };
  const curto = termo.trim().length < 2;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-tinta/30 pt-[12vh]" onMouseDown={aoFechar}>
      <div role="dialog" aria-modal="true" aria-label="Buscar em tudo" className="flex max-h-[70vh] w-[min(680px,92vw)] flex-col overflow-hidden rounded-2xl border border-linha bg-superficie shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-linha px-5">
          <svg className="i text-apagado" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg>
          <input ref={campo} value={termo} onChange={(e) => setTermo(e.target.value)} onKeyDown={teclas}
            role="combobox" aria-expanded={itens.length > 0} aria-controls="busca-resultados" aria-activedescendant={itens[sel] ? `busca-${itens[sel].chave}` : undefined}
            placeholder="Buscar matérias, temas, questões, cards e materiais…" className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-apagado" />
          {buscando && !curto && <span className="text-xs text-apagado">buscando…</span>}
          <kbd className="rounded border border-linha px-1.5 text-[11px] text-apagado">esc</kbd>
        </div>
        <div ref={lista} id="busca-resultados" role="listbox" className="overflow-y-auto py-2">
          {curto && <p className="px-5 py-6 text-sm text-apagado">Digite ao menos duas letras. Acentos e maiúsculas não importam.</p>}
          {!curto && !buscando && itens.length === 0 && <p className="px-5 py-6 text-sm text-apagado">Nada encontrado para "{termo.trim()}".</p>}
          {!curto && GRUPOS.map((g) => {
            const doGrupo = itens.map((it, i) => ({ it, i })).filter((x) => x.it.grupo === g);
            if (!doGrupo.length) return null;
            return (
              <div key={g} role="group" aria-label={g} className="mb-1">
                <p className="lbl px-5 pb-1 pt-2">{g}</p>
                {doGrupo.map(({ it, i }) => (
                  <div key={it.chave} id={`busca-${it.chave}`} data-i={i} role="option" aria-selected={i === sel}
                    onMouseMove={() => setSel(i)} onClick={() => escolher(it)}
                    className={`mx-2 cursor-pointer rounded-lg px-3 py-2 ${i === sel ? "bg-realce" : ""}`}>
                    <p className="line-clamp-2 text-sm">{it.titulo}</p>
                    {it.detalhe && <p className="line-clamp-1 text-xs text-apagado">{it.detalhe}</p>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <div className="flex gap-4 border-t border-linha px-5 py-2 text-[11px] text-apagado">
          <span>↑ ↓ para escolher</span><span>Enter abre</span>{!banco && <span className="ml-auto">Banco de questões não instalado: questões ficam de fora</span>}
        </div>
      </div>
    </div>
  );
}
