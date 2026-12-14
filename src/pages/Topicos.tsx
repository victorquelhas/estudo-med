import { useCallback, useEffect, useState } from "react";
import { abrirAulas } from "../videoaulas/JanelaAula";
import { IconePlay } from "../videoaulas/BotaoVerAula";
import { temAula, useCatalogo } from "../videoaulas/catalogo";
import * as repo from "../db/repo";
import type { NoTopico } from "../db/tipos";
import { useAcao, useBanco, useBancoQuestoes } from "../contexto";
import { QuestoesDoTema } from "../components/QuestoesDoTema";
import type { Db } from "../db/tipos";
import { Botao, BotaoApagar, Campo, Erro } from "../components/ui";

/**
 * A árvore completa de temas (modo treino). No modo semestre, os temas de cada matéria e a escolha
 * das questões ficam na aba Temas da página da matéria.
 */
export function PaginaTopicos() {
  return <ArvoreCompleta />;
}

function ArvoreCompleta() {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [arvore, setArvore] = useState<NoTopico[]>([]);
  const [filtro, setFiltro] = useState("");
  const [novaEsp, setNovaEsp] = useState("");
  const banco = useBancoQuestoes();

  const carregar = useCallback(async () => setArvore(repo.montarArvore(await repo.listarTopicos(db))), [db]);
  useEffect(() => { void carregar(); }, [carregar]);

  const alvo = repo.normalizar(filtro);
  const combina = (n: NoTopico): boolean => !alvo || repo.normalizar(n.nome).includes(alvo) || n.filhos.some(combina);
  const total = (ns: NoTopico[]): number => ns.reduce((s, n) => s + 1 + total(n.filhos), 0);

  return (
    <div className="mx-auto max-w-4xl p-8">
      <header className="mb-6">
        <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Tópicos</h1>
        <p className="text-sm text-apagado">
          Uma árvore única de temas, começando pelas especialidades da Estratégia MED ({arvore.length} especialidades, {total(arvore) - arvore.length} tópicos). As matérias de cada semestre apontam para ela.
        </p>
      </header>
      <div className="mb-4 flex gap-2">
        <Campo className="flex-1" placeholder="Filtrar (ex.: anemia)" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
        <Campo placeholder="Nova especialidade" value={novaEsp} onChange={(e) => setNovaEsp(e.target.value)} />
        <Botao disabled={!novaEsp.trim()} onClick={() => rodar(async () => { await repo.criarTopico(db, novaEsp, null); setNovaEsp(""); await carregar(); })}>Adicionar</Botao>
      </div>
      <Erro mensagem={erro} />
      <ul className="mt-2 space-y-0.5 rounded-xl border border-linha bg-superficie p-2">
        {arvore.filter(combina).map((n) => (
          <No key={n.id} no={n} nivel={0} raiz={n.nome} banco={banco} filtrando={!!alvo} combina={combina} aoMudar={carregar} />
        ))}
      </ul>
    </div>
  );
}

function No({ no, nivel, raiz, banco, filtrando, combina, aoMudar }: { no: NoTopico; nivel: number; raiz: string; banco: Db | null; filtrando: boolean; combina: (n: NoTopico) => boolean; aoMudar: () => Promise<void> }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState(no.nome);
  const [novoFilho, setNovoFilho] = useState("");
  const [uso, setUso] = useState<number | null>(null);
  const expandido = aberto || filtrando;
  const catalogo = useCatalogo();

  return (
    <li>
      <div className={`group flex items-center gap-2 rounded-md px-2 py-1 hover:bg-lateral ${nivel === 0 ? "font-medium" : "text-sm"}`} style={{ paddingLeft: 8 + nivel * 20 }}>
        <button className="w-4 text-apagado" onClick={() => setAberto(!aberto)}>{no.filhos.length > 0 || nivel === 0 || banco ? (aberto || (filtrando && no.filhos.length > 0) ? "▾" : "▸") : "·"}</button>
        {editando ? (
          <>
            <Campo autoFocus value={nome} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => e.key === "Enter" && rodar(async () => { await repo.renomearTopico(db, no.id, nome); setEditando(false); await aoMudar(); })} />
            <Botao variante="fantasma" onClick={() => { setNome(no.nome); setEditando(false); }}>Cancelar</Botao>
          </>
        ) : (
          <span className="flex-1 cursor-pointer" onClick={() => setAberto(!aberto)}>
            {no.nome}
            {no.filhos.length > 0 && <span className="ml-2 text-xs font-normal text-apagado">{no.filhos.length}</span>}
          </span>
        )}
        {!editando && nivel === 1 && temAula(`${raiz} › ${no.nome}`, catalogo) && (
          <button onClick={() => abrirAulas({ caminho: `${raiz} › ${no.nome}` })} title="Ver videoaula do tema"
            className="inline-flex h-6 items-center gap-1 rounded-full border border-linha px-2 text-xs font-medium text-tinta-2 hover:border-contorno hover:text-tinta">
            <IconePlay className="i !h-3.5 !w-3.5" /> Aula
          </button>
        )}
        {!editando && (
          <span className="invisible flex items-center gap-1 group-hover:visible" onMouseEnter={() => uso === null && repo.usoDoTopico(db, no.id).then(setUso)}>
            <Botao variante="fantasma" onClick={() => setEditando(true)}>Renomear</Botao>
            <BotaoApagar aviso={uso ? `Usado em ${uso} ${uso === 1 ? "matéria" : "matérias"}; os subtópicos também saem.` : no.filhos.length ? "Os subtópicos também saem." : undefined} aoConfirmar={() => rodar(async () => { await repo.apagarTopico(db, no.id); await aoMudar(); })} />
          </span>
        )}
      </div>
      <Erro mensagem={erro} />
      {/* No fim da árvore (tema sem subtópicos), mostra as questões do tema. */}
      {aberto && nivel > 0 && no.filhos.length === 0 && banco && <QuestoesDoTema banco={banco} especialidade={raiz} topico={no.nome} recuo={28 + nivel * 20} />}
      {expandido && (nivel === 0 || no.filhos.length > 0 || !banco) && (
        <ul>
          {no.filhos.filter(combina).map((f) => <No key={f.id} no={f} nivel={nivel + 1} raiz={raiz} banco={banco} filtrando={filtrando} combina={combina} aoMudar={aoMudar} />)}
          {!filtrando && (
            <li className="flex gap-2 py-1" style={{ paddingLeft: 32 + nivel * 20 }}>
              <Campo className="w-72 text-xs" placeholder={`Novo tópico em ${no.nome}`} value={novoFilho} onChange={(e) => setNovoFilho(e.target.value)} onKeyDown={(e) => e.key === "Enter" && novoFilho.trim() && rodar(async () => { await repo.criarTopico(db, novoFilho, no.id); setNovoFilho(""); await aoMudar(); })} />
            </li>
          )}
        </ul>
      )}
    </li>
  );
}
