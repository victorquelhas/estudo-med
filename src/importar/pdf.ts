import type { Linha, Palavra } from "./estrategia";

/** Extrai as linhas de cada página de um PDF, sem a marca d'água girada (roda no app, sem internet). */
export async function linhasDoPdf(dados: ArrayBuffer): Promise<Linha[][]> {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  return linhasComPdfjs(pdfjs, dados);
}

type Pdfjs = typeof import("pdfjs-dist");

/** Mesma extração, recebendo o pdf.js (o app usa o do navegador; os testes, o do Node). */
export async function linhasComPdfjs(pdfjs: Pdfjs, dados: ArrayBuffer): Promise<Linha[][]> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(dados) }).promise;
  const paginas: Linha[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n);
    await pagina.getOperatorList();               // carrega as fontes, para saber o que é negrito
    const altura = pagina.getViewport({ scale: 1 }).height;
    const conteudo = await pagina.getTextContent();
    const itens: (Palavra & { topo: number; fim: number })[] = [];
    let espacoAntes = true;
    for (const it of conteudo.items) {
      if (!("str" in it)) continue;
      if (!it.str.trim()) { espacoAntes = true; continue; }   // item só de espaço separa palavras
      const [a, b, , , e, f] = it.transform as number[];
      const largura = (it as { width?: number }).width ?? 0;
      if (b !== 0) continue;                       // texto girado = marca d'água
      let fonte = "";
      try { fonte = (pagina.commonObjs.get(it.fontName) as { name?: string })?.name ?? ""; } catch { /* fonte não carregada */ }
      const topo = altura - f;
      if (n === 1 && topo <= 62) continue;         // cabeçalho da primeira página
      // Divide o item em palavras; a posição de cada uma é estimada pela largura do item.
      const partes = it.str.split(/(\s+)/);
      const porChar = it.str.length ? largura / it.str.length : 0;
      let pos = 0, colarPrimeira = !espacoAntes && /^\S/.test(it.str);
      espacoAntes = /\s$/.test(it.str) || !!(it as { hasEOL?: boolean }).hasEOL;
      for (const parte of partes) {
        if (parte && !/^\s+$/.test(parte)) {
          itens.push({ texto: parte, x: e + pos * porChar, fim: e + (pos + parte.length) * porChar, negrito: /bold/i.test(fonte), tamanho: Math.abs(a), topo, colada: colarPrimeira });
          colarPrimeira = false;
        }
        pos += parte.length;
      }
    }
    itens.sort((p, q) => p.topo - q.topo || p.x - q.x);
    const linhas: { topo: number; ws: Palavra[] }[] = [];
    for (const w of itens) {
      const ult = linhas[linhas.length - 1];
      if (ult && Math.abs(w.topo - ult.topo) <= 4) ult.ws.push(w); else linhas.push({ topo: w.topo, ws: [w] });
    }
    paginas.push(linhas.map((l) => {
      const ws = (l.ws as (Palavra & { fim: number })[]).sort((p, q) => p.x - q.x);
      // Pedaço "colado" só se começar onde o anterior termina (sem espaço visual entre eles).
      return ws.map((w, i) => {
        const { fim: _fim, ...resto } = w as Palavra & { fim: number; topo?: number };
        delete (resto as { topo?: number }).topo;
        return { ...resto, colada: i > 0 && !!w.colada && w.x - ws[i - 1].fim < w.tamanho * 0.3 };
      });
    }));
    pagina.cleanup();
  }
  await doc.destroy();
  return paginas;
}
