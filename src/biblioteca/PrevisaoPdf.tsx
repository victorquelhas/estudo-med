import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { lerMaterial } from "../db/tauri";

/** Abre o PDF guardado na biblioteca com o pdf.js (o mesmo que lê o texto para a busca). */
async function abrirPdf(arquivo: string): Promise<PDFDocumentProxy> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  const bytes = await lerMaterial(arquivo);
  return pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
}

/** Uma página desenhada num canvas, na largura do quadro. Só desenha quando chega perto da tela. */
function Pagina({ doc, n, largura }: { doc: PDFDocumentProxy; n: number; largura: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const [visivel, setVisivel] = useState(n <= 2);
  const [proporcao, setProporcao] = useState(1.294);

  useEffect(() => {
    const el = caixa.current;
    if (!el || visivel) return;
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) setVisivel(true); }, { rootMargin: "600px" });
    obs.observe(el);
    return () => obs.disconnect();
  }, [visivel]);

  useEffect(() => {
    if (!visivel || !largura) return;
    let cancelar = false;
    let tarefa: { cancel: () => void } | null = null;
    void doc.getPage(n).then((p) => {
      if (cancelar || !ref.current) return;
      const base = p.getViewport({ scale: 1 });
      setProporcao(base.height / base.width);
      const dpr = window.devicePixelRatio || 1;
      const vp = p.getViewport({ scale: (largura / base.width) * dpr });
      const c = ref.current;
      c.width = vp.width; c.height = vp.height;
      const t = p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp });
      tarefa = t;
      t.promise.catch(() => undefined);
    });
    return () => { cancelar = true; tarefa?.cancel(); };
  }, [doc, n, largura, visivel]);

  return (
    <div ref={caixa} className="relative overflow-hidden rounded-md bg-white shadow-sm ring-1 ring-linha" style={{ width: largura, height: largura * proporcao }}>
      {visivel ? <canvas ref={ref} style={{ width: "100%", height: "100%" }} /> : null}
      <span className="num absolute bottom-1 right-2 text-[10px] text-apagado">{n}</span>
    </div>
  );
}

/** Prévia de um PDF dentro do app: as páginas uma embaixo da outra, com zoom. */
export function PrevisaoPdf({ arquivo }: { arquivo: string }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [largura, setLargura] = useState(0);
  const quadro = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    void abrirPdf(arquivo).then((d) => { if (vivo) setDoc(d); }).catch((e) => vivo && setFalha(String(e)));
    return () => { vivo = false; };
  }, [arquivo]);

  useEffect(() => {
    const el = quadro.current;
    if (!el) return;
    const medir = () => setLargura(el.clientWidth - 32);
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div className="rounded-xl border border-linha bg-realce/50">
      <div className="flex items-center justify-between border-b border-linha px-4 py-2 text-sm">
        <span className="text-apagado">{doc ? `${doc.numPages} ${doc.numPages === 1 ? "página" : "páginas"}` : falha ? "Não deu para abrir a prévia" : "Abrindo o PDF…"}</span>
        <span className="flex items-center gap-1">
          <button className="h-7 w-7 rounded-md hover:bg-realce" aria-label="Diminuir" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}>−</button>
          <span className="num w-12 text-center text-xs">{Math.round(zoom * 100)}%</span>
          <button className="h-7 w-7 rounded-md hover:bg-realce" aria-label="Aumentar" onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}>+</button>
        </span>
      </div>
      <div ref={quadro} className="max-h-[75vh] overflow-auto p-4">
        {falha && <p className="text-xs text-apagado">{falha}</p>}
        {doc && largura > 0 && (
          <div className="mx-auto flex w-max flex-col items-center gap-4">
            {Array.from({ length: doc.numPages }, (_, i) => <Pagina key={`${i}-${zoom}`} doc={doc} n={i + 1} largura={Math.round(largura * zoom)} />)}
          </div>
        )}
      </div>
    </div>
  );
}
