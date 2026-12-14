import { Botao } from "../components/ui";
import { abrirAulas } from "./JanelaAula";
import { doTema, useCatalogo } from "./catalogo";

export const IconePlay = ({ className = "i" }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M10.5 8.8v6.4l5-3.2z" fill="currentColor" stroke="none" /></svg>
);

/** "Ver aula": aparece só quando algum dos temas tem videoaula no catálogo. */
export function BotaoVerAula({ caminhos, pequeno = false }: { caminhos: string[]; pequeno?: boolean }) {
  const catalogo = useCatalogo();
  const caminho = caminhos.find((c) => doTema(c, catalogo).aulas.length > 0);
  if (!caminho) return null;
  if (pequeno) {
    return (
      <button onClick={() => abrirAulas({ caminho })} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-tinta-2 hover:text-tinta">
        <IconePlay className="i !h-4 !w-4" /> Ver aula do tema
      </button>
    );
  }
  return <Botao variante="secundario" onClick={() => abrirAulas({ caminho })}><IconePlay /> Ver aula</Botao>;
}
