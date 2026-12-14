/**
 * Os campos do Anki são HTML. Mostramos só a formatação simples e descartamos o resto
 * (scripts, estilos, eventos), para um baralho importado não rodar código no app.
 */
const PERMITIDAS = new Set(["B", "STRONG", "I", "EM", "U", "BR", "DIV", "P", "SPAN", "UL", "OL", "LI", "SUB", "SUP", "MARK", "TABLE", "TR", "TD", "TH", "TBODY", "THEAD", "HR"]);

/** Nome de arquivo simples (sem endereço nem pasta): "paste-1a2b.jpg", "img-9f.png". */
export const ehNomeDeMidia = (src: string) => !!src && !/[:/\\]/.test(src) && !src.startsWith(".");

/** Nomes das imagens usadas num campo (para exportar o .apkg com a mídia). */
export function imagensDoHtml(html: string): string[] {
  const nomes = new Set<string>();
  for (const m of html.matchAll(/<img[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)) {
    let n = m[1] ?? m[2] ?? m[3];
    try { n = decodeURIComponent(n); } catch { /* fica como está */ }
    if (ehNomeDeMidia(n)) nomes.add(n);
  }
  return [...nomes];
}

const decodificar = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export function htmlSeguro(html: string): string {
  if (typeof DOMParser === "undefined") return html.replace(/<(?!\/?(b|i|u|br|strong|em|sub|sup|mark)\b)[^>]*>/gi, "");
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const limpar = (no: Element) => {
    for (const filho of [...no.children]) {
      limpar(filho);
      if (!PERMITIDAS.has(filho.tagName)) {
        if (filho.tagName === "IMG") {
          // Imagem da pasta de mídia (só nome de arquivo, como no Anki): vira <img data-midia> e o app carrega.
          const src = filho.getAttribute("src") ?? "";
          if (ehNomeDeMidia(src)) { const img = doc.createElement("img"); img.setAttribute("data-midia", decodificar(src)); filho.replaceWith(img); }
          else filho.replaceWith(doc.createTextNode("[imagem]"));
        }
        else if (["SCRIPT", "STYLE", "IFRAME", "OBJECT"].includes(filho.tagName)) filho.remove();
        else filho.replaceWith(...filho.childNodes);
        continue;
      }
      for (const a of [...filho.attributes]) if (!(a.name === "class" && a.value === "lacuna")) filho.removeAttribute(a.name);
    }
  };
  const raiz = doc.body.firstElementChild!;
  limpar(raiz);
  return raiz.innerHTML;
}

/** Texto puro (para busca, campo de ordenação do Anki e checksum). */
export const textoPuro = (html: string) => html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

/**
 * HTML do editor de cards (contentEditable) de volta ao formato guardado: imagens voltam a ser
 * <img src="nome"> (no editor elas ficam com data-midia e um endereço temporário), parágrafos do
 * navegador viram quebras de linha e &nbsp; vira espaço.
 */
export function htmlDoEditor(html: string): string {
  const s = html
    .replace(/<img\b[^>]*?\bdata-midia="([^"]*)"[^>]*>/gi, (_, n: string) => `<img src="${n}">`)
    .replace(/<div><br\s*\/?><\/div>/gi, "<br>")
    .replace(/<div>/gi, "<br>").replace(/<\/div>/gi, "")
    .replace(/&nbsp;/g, " ");
  return limparHtmlDoEditor(s).replace(/^(?:<br>)+/, "").replace(/(?:<br>)+$/, "").trim();
}

/** Só a formatação que o card aceita (negrito, itálico, grifo...), sem estilos colados de outros apps. */
function limparHtmlDoEditor(html: string): string {
  if (typeof DOMParser === "undefined") return html;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const limpar = (no: Element) => {
    for (const filho of [...no.children]) {
      limpar(filho);
      if (filho.tagName === "IMG") { const src = filho.getAttribute("src") ?? ""; for (const a of [...filho.attributes]) if (a.name !== "src") filho.removeAttribute(a.name); if (!ehNomeDeMidia(src)) filho.remove(); continue; }
      if (!PERMITIDAS.has(filho.tagName) || filho.tagName === "SPAN") { filho.replaceWith(...filho.childNodes); continue; }
      for (const a of [...filho.attributes]) filho.removeAttribute(a.name);
    }
  };
  const raiz = doc.body.firstElementChild!;
  limpar(raiz);
  return raiz.innerHTML;
}

/** HTML guardado → editor: imagens viram <img data-midia> (o editor carrega o arquivo). */
export const htmlParaEditor = (html: string) => htmlSeguro(html);
