/** Markdown simples para os resumos: títulos, negrito, itálico, destaque, listas, citações, código e tabelas. Escapa todo HTML. */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/==([^=]+)==/g, "<mark>$1</mark>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
}

export function markdownParaHtml(md: string): string {
  const linhas = md.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) { i++; continue; }
    const h = /^(#{1,3})\s+(.*)$/.exec(l);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*([-*]|\d+[.)])\s+/.test(l)) {
      const ordenada = /^\s*\d/.test(l);
      const itens: string[] = [];
      while (i < linhas.length && /^\s*([-*]|\d+[.)])\s+/.test(linhas[i])) { itens.push(`<li>${inline(linhas[i].replace(/^\s*([-*]|\d+[.)])\s+/, ""))}</li>`); i++; }
      out.push(ordenada ? `<ol>${itens.join("")}</ol>` : `<ul>${itens.join("")}</ul>`);
      continue;
    }
    if (/^>\s?/.test(l)) {
      const q: string[] = [];
      while (i < linhas.length && /^>\s?/.test(linhas[i])) { q.push(inline(linhas[i].replace(/^>\s?/, ""))); i++; }
      out.push(`<blockquote>${q.join("<br>")}</blockquote>`);
      continue;
    }
    if (/^\|.*\|\s*$/.test(l)) {
      const rows: string[][] = [];
      while (i < linhas.length && /^\|.*\|\s*$/.test(linhas[i])) { rows.push(linhas[i].trim().slice(1, -1).split("|").map((c) => c.trim())); i++; }
      const corpo = rows.filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c)));
      const [cab, ...resto] = corpo;
      out.push(`<table><thead><tr>${cab.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${resto.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    // Parágrafo: a linha atual sempre entra (evita laço infinito com linhas pela metade, como "| Tipo").
    const p: string[] = [inline(l)];
    i++;
    while (i < linhas.length && linhas[i].trim() && !/^(#{1,3}\s|>|\s*([-*]|\d+[.)])\s+|\|)/.test(linhas[i])) { p.push(inline(linhas[i])); i++; }
    out.push(`<p>${p.join("<br>")}</p>`);
  }
  return out.join("\n");
}
