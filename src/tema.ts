/** Aparência: claro, escuro ou igual ao sistema. Fica no computador (localStorage) para valer já na abertura. */
export type Tema = "sistema" | "claro" | "escuro";

const midia = () => window.matchMedia?.("(prefers-color-scheme: dark)");

export function temaSalvo(): Tema {
  const t = localStorage.getItem("tema");
  return t === "claro" || t === "escuro" ? t : "sistema";
}

export function escuroAgora(t: Tema = temaSalvo()): boolean {
  return t === "escuro" || (t === "sistema" && !!midia()?.matches);
}

export function aplicarTema(t: Tema = temaSalvo()): void {
  document.documentElement.classList.toggle("escuro", escuroAgora(t));
}

export function salvarTema(t: Tema): void {
  localStorage.setItem("tema", t);
  aplicarTema(t);
  window.dispatchEvent(new CustomEvent("tema-mudou", { detail: t }));
}

/** Chamar uma vez na abertura: aplica e acompanha o sistema quando o tema é "sistema". */
export function iniciarTema(): void {
  aplicarTema();
  midia()?.addEventListener("change", () => aplicarTema());
}
