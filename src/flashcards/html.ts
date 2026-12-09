/**
 * Os campos do Anki são HTML. Mostramos só a formatação simples e descartamos o resto
 * (scripts, estilos, eventos), para um baralho importado não rodar código no app.
 */
const PERMITIDAS = new Set(["B", "STRONG", "I", "EM", "U", "BR", "DIV", "P", "SPAN", "UL", "OL", "LI", "SUB", "SUP", "TABLE", "TR", "TD", "TH", "TBODY", "THEAD", "HR"]);

export function htmlSeguro(html: string): string {
  if (typeof DOMParser === "undefined") return html.replace(/<(?!\/?(b|i|u|br|strong|em|sub|sup)\b)[^>]*>/gi, "");
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const limpar = (no: Element) => {
    for (const filho of [...no.children]) {
      limpar(filho);
      if (!PERMITIDAS.has(filho.tagName)) {
        if (filho.tagName === "IMG") filho.replaceWith(doc.createTextNode("[imagem]"));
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
