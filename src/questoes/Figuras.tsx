import { useEffect, useState } from "react";
import type { Db } from "../db/tipos";
import { lerImagemBanco } from "../db/tauri";
import { imagensDaQuestao } from "./imagens";

export interface Figura { id: number; local: string; url: string }

/** Carrega as figuras de uma questão como URLs (liberadas ao trocar de questão). null enquanto carrega. */
export function useFiguras(banco: Db, questaoId: number | null): Figura[] | null {
  const [figs, setFigs] = useState<Figura[] | null>(null);
  useEffect(() => {
    if (questaoId === null) { setFigs([]); return; }
    let vivo = true;
    let urls: string[] = [];
    setFigs(null);
    void imagensDaQuestao(banco, questaoId, lerImagemBanco).then((l) => {
      const fs = l.map((x) => ({ id: x.id, local: x.local, url: URL.createObjectURL(new Blob([x.bytes as BlobPart], { type: x.mime })) }));
      urls = fs.map((f) => f.url);
      if (vivo) setFigs(fs); else urls.forEach((u) => URL.revokeObjectURL(u));
    }).catch(() => vivo && setFigs([]));
    return () => { vivo = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [banco, questaoId]);
  return figs;
}

/** Figuras de um lugar da questão (enunciado, alternativa ou comentário). Clique abre em tela cheia. */
export function Figuras({ figuras, local = "enunciado", compacto = false }: { figuras: Figura[] | null; local?: string; compacto?: boolean }) {
  const [grande, setGrande] = useState<string | null>(null);
  const daqui = (figuras ?? []).filter((f) => f.local.toUpperCase() === local.toUpperCase());
  if (!daqui.length) return null;
  return (
    <>
      <span className={`flex flex-wrap gap-3 ${compacto ? "mt-2" : "mt-4"}`}>
        {daqui.map((f, i) => (
          // span (e não button): a figura pode ficar dentro do botão de uma alternativa.
          <span key={f.id} role="button" tabIndex={0} title="Ampliar"
            onClick={(e) => { e.stopPropagation(); e.preventDefault(); setGrande(f.url); }}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); e.preventDefault(); setGrande(f.url); } }}
            className="block cursor-zoom-in overflow-hidden rounded-lg border border-linha bg-white hover:border-tinta">
            <img src={f.url} alt={`Figura ${i + 1} da questão`} className={compacto ? "max-h-40" : "max-h-[420px] max-w-full"} />
          </span>
        ))}
      </span>
      {grande && (
        <div role="dialog" aria-label="Figura ampliada" onClick={() => setGrande(null)}
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/75 p-8">
          <img src={grande} alt="Figura ampliada" className="rounded-lg bg-white object-contain" style={{ width: "min(1200px, 94vw)", maxHeight: "92vh" }} />
          <span className="absolute right-6 top-4 text-sm text-white/80">Clique para fechar</span>
        </div>
      )}
    </>
  );
}
