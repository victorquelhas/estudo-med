/** Repositório de onde saem as versões do app (GitHub Releases). */
export const REPO_APP = "victorquelhas/estudo-med";
export const PAGINA_VERSOES = `https://github.com/${REPO_APP}/releases/latest`;
export const API_ULTIMA_VERSAO = `https://api.github.com/repos/${REPO_APP}/releases/latest`;

/** "v0.1.42" → [0, 1, 42]. Devolve null se não for uma versão. */
export function partesDaVersao(v: string): number[] | null {
  const m = v.trim().replace(/^v/i, "").match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  return [m[1], m[2] ?? "0", m[3] ?? "0"].map(Number);
}

/** A versão `nova` é maior que a `atual`? */
export function versaoMaior(nova: string, atual: string): boolean {
  const a = partesDaVersao(nova), b = partesDaVersao(atual);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** Lê a resposta da API do GitHub (última release). */
export function lerUltimaRelease(json: string): { versao: string; pagina: string } | null {
  try {
    const r = JSON.parse(json) as { tag_name?: string; html_url?: string; draft?: boolean; prerelease?: boolean };
    if (!r.tag_name || r.draft || r.prerelease || !partesDaVersao(r.tag_name)) return null;
    return { versao: r.tag_name.replace(/^v/i, ""), pagina: r.html_url || PAGINA_VERSOES };
  } catch { return null; }
}
