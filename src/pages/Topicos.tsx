import { useCallback, useEffect, useState } from "react";
import * as repo from "../db/repo";
import type { NoTopico } from "../db/tipos";
import { useAcao, useBanco, useBancoQuestoes, useModo } from "../contexto";
import type { Materia, TopicoDaMateria } from "../db/tipos";
import { pesoDaBancaParaProvas } from "../simulado/planejar";
import { QuestoesDoTema } from "../components/QuestoesDoTema";
import { MarcadorFrequencia, useFrequencia } from "../questoes/Frequencia";
import type { Db } from "../db/tipos";
import { Botao, BotaoApagar, Campo, Erro } from "../components/ui";

export function PaginaTopicos() {
  const { modo } = useModo();
  const [arvoreToda, setArvoreToda] = useState(false);
  if (modo === "semestre" && !arvoreToda) return <TopicosDoSemestre aoVerArvore={() => setArvoreToda(true)} />;
  return <ArvoreCompleta aoVoltar={modo === "semestre" ? () => setArvoreToda(false) : undefined} />;
}

/**
 * Modo semestre: só os temas das matérias do semestre. Cada tema abre a lista das questões com banca,
 * ano e palavras-chave; é aqui que se escolhe o que entra nas listas e nos simulados do semestre.
 */
function TopicosDoSemestre({ aoVerArvore }: { aoVerArvore: () => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const freq = useFrequencia(banco);
  const { semestreId, semestreNome } = useModo();
  const [materias, setMaterias] = useState<{ materia: Materia; temas: TopicoDaMateria[] }[] | null>(null);
  const [perfis, setPerfis] = useState<repo.ProvaAlvo["perfil"][]>([]);
  const [soAlvo, setSoAlvo] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("");

  useEffect(() => {
    void repo.obterProvasAlvo(db).then((p) => setPerfis(p.map((x) => x.perfil)));
    void repo.obterAjustes(db).then((a) => setSoAlvo(a.soBancasAlvoNosTopicos));
    if (!semestreId) { setMaterias([]); return; }
    void (async () => {
      const lista = [];
      for (const m of await repo.listarMaterias(db, semestreId)) lista.push({ materia: m, temas: (await repo.listarTopicosDaMateria(db, m.id)).filter((t) => t.caminho.includes(" › ")) });
      setMaterias(lista);
    })();
  }, [db, semestreId]);

  const ehAlvo = soAlvo && perfis.length ? (b: string | null) => !!b && pesoDaBancaParaProvas(perfis, b).origem !== "outras" : null;
  const alvo = repo.normalizar(filtro);
  const mudarSoAlvo = async (v: boolean) => { setSoAlvo(v); await repo.salvarAjustes(db, { soBancasAlvoNosTopicos: v }); };

  return (
    <div className="mx-auto max-w-4xl p-8">
      <header className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Tópicos de {semestreNome ?? "seu semestre"}</h1>
          <p className="text-sm text-apagado">Os temas das suas matérias. Abra um tema para ver as questões e escolher quais entram nas listas e nos simulados deste semestre.</p>
        </div>
        <Botao variante="fantasma" className="shrink-0 whitespace-nowrap" onClick={aoVerArvore}>Árvore completa</Botao>
      </header>
      <div className="mb-4 flex items-center gap-3">
        <Campo className="flex-1" placeholder="Filtrar temas" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
        <label className={`flex h-10 items-center gap-2 rounded-lg border border-linha bg-superficie px-3 text-sm ${perfis.length ? "cursor-pointer" : "opacity-50"}`}
          title={perfis.length ? "" : "Escolha as provas-alvo no modo treino para usar este filtro"}>
          <input type="checkbox" className="accent-tinta" disabled={!perfis.length} checked={soAlvo && !!perfis.length} onChange={(e) => void mudarSoAlvo(e.target.checked)} />
          Só bancas-alvo e irmãs
        </label>
      </div>
      {!banco && <p className="mb-3 text-sm text-apagado">Instale o banco de questões para ver as questões de cada tema.</p>}
      {materias === null ? <p className="text-apagado">Carregando…</p> : !materias.length ? (
        <p className="rounded-xl border border-linha bg-superficie p-5 text-apagado">Nenhuma matéria neste semestre. Crie as matérias e escolha os temas delas em Matérias.</p>
      ) : (
        <div className="space-y-4">
          {materias.map(({ materia, temas }) => {
            const vis = temas.filter((t) => !alvo || repo.normalizar(t.caminho).includes(alvo));
            if (alvo && !vis.length) return null;
            return (
              <section key={materia.id} className="rounded-xl border border-linha bg-superficie p-2">
                <p className="px-2 pb-1 pt-2 font-semibold">{materia.nome} <span className="num text-xs font-normal text-apagado">{temas.length} {temas.length === 1 ? "tema" : "temas"}</span></p>
                {!vis.length && <p className="px-2 pb-2 text-sm text-apagado">Sem temas. Escolha os temas desta matéria em Matérias.</p>}
                <ul>
                  {vis.map((t) => {
                    const [esp, top] = t.caminho.split(" › ");
                    const chave = `${materia.id}|${t.topico_id}`;
                    return (
                      <li key={chave}>
                        <button className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-lateral" onClick={() => setAberto(aberto === chave ? null : chave)}>
                          <span className="w-4 text-apagado">{aberto === chave ? "▾" : "▸"}</span>
                          <span className="flex-1">{top}</span>
                          <MarcadorFrequencia f={freq(t.caminho)} compacto />
                          <span className="text-xs text-apagado">{esp}</span>
                        </button>
                        {aberto === chave && banco && <QuestoesDoTema banco={banco} especialidade={esp} topico={top} recuo={28} detalhado ehAlvo={ehAlvo} />}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ArvoreCompleta({ aoVoltar }: { aoVoltar?: () => void }) {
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
        <div className="flex items-center justify-between">
          <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Tópicos</h1>
          {aoVoltar && <Botao variante="fantasma" onClick={aoVoltar}>← Temas do semestre</Botao>}
        </div>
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
