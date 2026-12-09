import { useCallback, useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import * as bb from "../db/biblioteca";
import type { Material, TipoMaterial } from "../db/biblioteca";
import * as repo from "../db/repo";
import type { Materia } from "../db/tipos";
import { useAcao, useBanco, useModo } from "../contexto";
import { Botao, BotaoApagar, Campo, Erro, Selecao } from "../components/ui";
import { SeletorTopico } from "../components/SeletorTopico";
import { abrirLink, abrirMaterial, apagarArquivoMaterial, guardarMaterial, guardarMaterialBytes, lerMaterial } from "../db/tauri";
import { linhasDoPdf } from "../importar/pdf";
import { textoDaLinha } from "../importar/estrategia";
import { markdownParaHtml } from "../biblioteca/markdown";

import { PrevisaoPdf } from "../biblioteca/PrevisaoPdf";

const TIPOS: { id: TipoMaterial | null; rotulo: string }[] = [
  { id: null, rotulo: "Tudo" }, { id: "arquivo", rotulo: "Arquivos" }, { id: "resumo", rotulo: "Resumos" }, { id: "link", rotulo: "Links" },
];

const tamanho = (n: number | null) => (n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const dataCurta = (iso: string) => new Date(iso.replace(" ", "T") + "Z").toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

/** Texto do PDF para a busca (até ~300 mil caracteres). Outros arquivos ficam sem texto. */
async function textoDoArquivo(nome: string): Promise<string | null> {
  if (!/\.pdf$/i.test(nome)) return null;
  try {
    const bytes = await lerMaterial(nome);
    const paginas = await linhasDoPdf(bytes.buffer as ArrayBuffer);
    return paginas.flat().map(textoDaLinha).join("\n").slice(0, 300_000);
  } catch { return null; }
}

/** Guarda arquivos (caminhos do diálogo ou arquivos arrastados) na biblioteca e devolve os ids criados. */
export async function adicionarArquivos(db: ReturnType<typeof useBanco>, arquivos: (string | File)[], ligar?: { materiaId?: number; topicoId?: number }): Promise<number[]> {
  const ids: number[] = [];
  for (const c of arquivos) {
    const [nome, bytes] = typeof c === "string" ? await guardarMaterial(c) : await guardarMaterialBytes(c.name, new Uint8Array(await c.arrayBuffer()));
    const original = typeof c === "string" ? c.split(/[\\/]/).pop() ?? nome : c.name;
    const id = await bb.criarMaterial(db, { titulo: bb.tituloDoArquivo(original), tipo: "arquivo", arquivo: nome, nome_original: original, tamanho: bytes });
    if (ligar?.materiaId) await bb.ligarMateria(db, id, ligar.materiaId);
    if (ligar?.topicoId) await bb.ligarTema(db, id, ligar.topicoId);
    ids.push(id);
    // O texto do PDF entra depois, sem segurar a tela.
    void textoDoArquivo(nome).then((t) => { if (t) void bb.editarMaterial(db, id, { texto: t }); });
  }
  return ids;
}

export async function escolherArquivos(): Promise<string[]> {
  const r = await open({ multiple: true, directory: false, filters: [{ name: "Materiais", extensions: ["pdf", "png", "jpg", "jpeg", "heic", "doc", "docx", "ppt", "pptx", "key", "pages", "txt", "md", "mp4", "mp3", "m4a"] }, { name: "Todos os arquivos", extensions: ["*"] }] });
  return r ? (Array.isArray(r) ? r : [r]) : [];
}

type Tela = { tipo: "lista" } | { tipo: "material"; id: number } | { tipo: "novoResumo" };
/** Pasta aberta na lista: tudo, a pasta de uma matéria do semestre, ou o que não tem matéria. */
type Pasta = { tipo: "tudo" } | { tipo: "materia"; id: number } | { tipo: "sem" };

export function PaginaBiblioteca({ inicial = null }: { inicial?: number | null }) {
  const [tela, setTela] = useState<Tela>(inicial ? { tipo: "material", id: inicial } : { tipo: "lista" });
  const [pasta, setPasta] = useState<Pasta>({ tipo: "tudo" });
  if (tela.tipo === "material") return <DetalheMaterial id={tela.id} aoVoltar={() => setTela({ tipo: "lista" })} />;
  if (tela.tipo === "novoResumo") return <NovoResumo materiaId={pasta.tipo === "materia" ? pasta.id : null} aoCriar={(id) => setTela({ tipo: "material", id })} aoVoltar={() => setTela({ tipo: "lista" })} />;
  return <Lista pasta={pasta} setPasta={setPasta} abrir={(id) => setTela({ tipo: "material", id })} novoResumo={() => setTela({ tipo: "novoResumo" })} />;
}

/** Pastas da biblioteca: uma para cada matéria do semestre atual (troca junto com o semestre). */
function Pastas({ pasta, setPasta, versao }: { pasta: Pasta; setPasta: (p: Pasta) => void; versao: number }) {
  const db = useBanco();
  const { semestreId, semestreNome } = useModo();
  const [itens, setItens] = useState<{ materia: Materia; n: number }[]>([]);
  const [contas, setContas] = useState({ tudo: 0, sem: 0 });
  useEffect(() => {
    void (async () => {
      const ms = semestreId ? await repo.listarMaterias(db, semestreId) : [];
      const l = [];
      for (const m of ms) l.push({ materia: m, n: (await bb.listarMateriais(db, { materiaId: m.id })).length });
      setItens(l);
      setContas({ tudo: (await bb.listarMateriais(db)).length, sem: (await bb.listarMateriais(db, { semMateria: true })).length });
    })();
  }, [db, semestreId, versao]);
  const item = (p: Pasta, rotulo: string, n: number, chave: string) => {
    const ativo = p.tipo === pasta.tipo && (p.tipo !== "materia" || (pasta.tipo === "materia" && pasta.id === p.id));
    return (
      <button key={chave} onClick={() => setPasta(p)} aria-current={ativo ? "true" : undefined}
        className={`flex h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-sm ${ativo ? "bg-tinta text-superficie" : "text-tinta-2 hover:bg-realce"}`}>
        <svg className="i shrink-0" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
        <span className="min-w-0 flex-1 truncate">{rotulo}</span>
        <span className="num text-xs opacity-60">{n}</span>
      </button>
    );
  };
  return (
    <nav aria-label="Pastas" className="flex flex-col gap-0.5">
      {item({ tipo: "tudo" }, "Tudo", contas.tudo, "tudo")}
      <p className="lbl px-3 pb-1 pt-4">{semestreNome ?? "Semestre"}</p>
      {!itens.length && <p className="px-3 text-xs text-apagado">Sem matérias no semestre atual.</p>}
      {itens.map(({ materia, n }) => item({ tipo: "materia", id: materia.id }, materia.nome, n, `m${materia.id}`))}
      <div className="h-3" />
      {item({ tipo: "sem" }, "Sem matéria", contas.sem, "sem")}
    </nav>
  );
}

function Lista({ pasta, setPasta, abrir, novoResumo }: { pasta: Pasta; setPasta: (p: Pasta) => void; abrir: (id: number) => void; novoResumo: () => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [lista, setLista] = useState<Material[] | null>(null);
  const [termo, setTermo] = useState("");
  const [tipo, setTipo] = useState<TipoMaterial | null>(null);
  const materiaId = pasta.tipo === "materia" ? pasta.id : null;
  const [versao, setVersao] = useState(0);
  const [link, setLink] = useState<{ titulo: string; url: string } | null>(null);
  const [soltando, setSoltando] = useState(false);

  const carregar = useCallback(async () => {
    setLista(await bb.listarMateriais(db, { termo, tipo, materiaId, semMateria: pasta.tipo === "sem" }));
    setVersao((v) => v + 1);
  }, [db, termo, tipo, materiaId, pasta.tipo]);
  useEffect(() => { const t = setTimeout(() => void carregar(), 200); return () => clearTimeout(t); }, [carregar]);

  // Arrastar arquivos do Finder para a lista.
  const soltar = (e: React.DragEvent) => {
    e.preventDefault(); setSoltando(false);
    const arqs = [...e.dataTransfer.files];
    if (arqs.length) void rodar(async () => { await adicionarArquivos(db, arqs, materiaId ? { materiaId } : undefined); await carregar(); });
  };

  return (
    <div className="mx-auto max-w-6xl p-8">
      <header className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Biblioteca</h1>
          <p className="text-sm text-apagado">PDFs de aula, livros, slides, resumos e links, ligados às suas matérias e aos temas. Tudo fica guardado no computador.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Botao variante="secundario" onClick={() => setLink(link ? null : { titulo: "", url: "" })}>Adicionar link</Botao>
          <Botao variante="secundario" onClick={novoResumo}>Novo resumo</Botao>
          <Botao variante="acento" onClick={() => rodar(async () => { const cs = await escolherArquivos(); if (cs.length) { await adicionarArquivos(db, cs, materiaId ? { materiaId } : undefined); await carregar(); } })}>Adicionar arquivos</Botao>
        </div>
      </header>
      <div className="grid grid-cols-[200px_1fr] gap-6">
      <Pastas pasta={pasta} setPasta={setPasta} versao={versao} />
      <div className="min-w-0">

      {link && (
        <div className="mb-4 flex gap-2 rounded-xl border border-linha bg-superficie p-4">
          <Campo className="w-64" placeholder="Título" value={link.titulo} onChange={(e) => setLink({ ...link, titulo: e.target.value })} />
          <Campo className="flex-1" placeholder="https://…" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} />
          <Botao onClick={() => rodar(async () => {
            const id = await bb.criarMaterial(db, { titulo: link.titulo || link.url.replace(/^https?:\/\//, "").slice(0, 60), tipo: "link", url: link.url.trim() });
            if (materiaId) await bb.ligarMateria(db, id, materiaId);
            setLink(null); await carregar();
          })}>Salvar link</Botao>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Campo className="min-w-64 flex-1" placeholder="Buscar no título, nos resumos e no texto dos PDFs" value={termo} onChange={(e) => setTermo(e.target.value)} />
        <div className="flex gap-1">
          {TIPOS.map((t) => (
            <button key={t.rotulo} onClick={() => setTipo(t.id)} aria-pressed={tipo === t.id}
              className={`h-8 rounded-full px-3.5 text-sm ${tipo === t.id ? "bg-tinta text-superficie" : "text-tinta-2 hover:bg-realce"}`}>{t.rotulo}</button>
          ))}
        </div>
      </div>
      <Erro mensagem={erro} />

      <div onDragOver={(e) => { e.preventDefault(); setSoltando(true); }} onDragLeave={() => setSoltando(false)} onDrop={soltar}
        className={`rounded-xl border bg-superficie ${soltando ? "border-2 border-dashed border-tinta" : "border-linha"}`}>
        {lista === null ? <p className="p-6 text-sm text-apagado">Carregando…</p>
          : lista.length === 0 ? (
            <div className="p-10 text-center">
              <p className="font-medium">{termo || tipo ? "Nada encontrado com esse filtro." : materiaId ? "Esta pasta está vazia." : "A biblioteca está vazia."}</p>
              <p className="mt-1 text-sm text-apagado">Arraste arquivos do Finder para cá, ou use os botões acima.</p>
            </div>
          ) : (
            <ul className="divide-y divide-linha-suave">
              {lista.map((m) => <LinhaMaterial key={m.id} m={m} abrir={() => abrir(m.id)} aoApagar={() => void carregar()} />)}
            </ul>
          )}
      </div>
      {soltando && <p className="mt-2 text-center text-sm text-apagado">Solte para guardar na biblioteca{materiaId ? " e na pasta desta matéria" : ""}.</p>}
      </div>
      </div>
    </div>
  );
}

const ICONE: Record<TipoMaterial, string> = { arquivo: "PDF", resumo: "Resumo", link: "Link" };

export function LinhaMaterial({ m, abrir, aoApagar }: { m: Material; abrir: () => void; aoApagar?: () => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [confirmar, setConfirmar] = useState(false);
  const ext = m.tipo === "arquivo" ? (m.nome_original?.split(".").pop() ?? "arq").toUpperCase().slice(0, 4) : ICONE[m.tipo];
  const pdf = m.tipo === "arquivo" && !!m.arquivo && /\.pdf$/i.test(m.arquivo);
  const apagar = () => rodar(async () => { const arq = await bb.apagarMaterial(db, m.id); if (arq) await apagarArquivoMaterial(arq); setConfirmar(false); aoApagar?.(); });
  return (
    <li>
      <div className="flex items-center gap-3 px-5 py-3">
        <span className="grid h-9 w-14 shrink-0 place-items-center rounded-md border border-contorno text-[10px] font-semibold tracking-wide text-tinta-2">{ext}</span>
        <button onClick={abrir} className="min-w-0 flex-1 text-left">
          <span className="block truncate font-medium">{m.titulo}</span>
          <span className="block truncate text-xs text-apagado">
            {[...m.materias.map((x) => x.nome), ...m.temas.map((t) => t.caminho)].join(" · ") || "Sem matéria ou tema"}
            {m.tipo === "arquivo" && m.tamanho ? ` · ${tamanho(m.tamanho)}` : ""}
            {` · ${dataCurta(m.atualizado_em)}`}
          </span>
        </button>
        {(pdf || m.tipo === "resumo") && <Botao variante="secundario" onClick={abrir}>{pdf ? "Pré-visualizar" : "Abrir resumo"}</Botao>}
        {m.tipo === "arquivo" && m.arquivo && <Botao variante="secundario" onClick={() => rodar(() => abrirMaterial(m.arquivo!))} title="Abre no app padrão do computador (Pré-Visualização, Acrobat, Word…)">Abrir no sistema</Botao>}
        {m.tipo === "link" && m.url && <Botao variante="secundario" onClick={() => rodar(() => abrirLink(m.url!))}>Abrir link</Botao>}
        {aoApagar && (
          <button onClick={() => setConfirmar(!confirmar)} title={`Apagar ${m.titulo}`} aria-label={`Apagar ${m.titulo}`}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-apagado hover:bg-acento/15 hover:text-acento-texto">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" /></svg>
          </button>
        )}
      </div>
      {confirmar && (
        <div className="mx-5 mb-3 flex items-center gap-3 rounded-lg bg-acento/10 px-3 py-2 text-sm">
          <span className="flex-1 text-acento-texto">Apagar <b>{m.titulo}</b>{m.tipo === "arquivo" ? " e o arquivo guardado no app" : ""}? Não dá para desfazer.</span>
          <Botao variante="perigo" onClick={apagar}>Apagar</Botao>
          <Botao variante="fantasma" onClick={() => setConfirmar(false)}>Cancelar</Botao>
        </div>
      )}
      <Erro mensagem={erro} />
    </li>
  );
}

function NovoResumo({ materiaId, aoCriar, aoVoltar }: { materiaId: number | null; aoCriar: (id: number) => void; aoVoltar: () => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [titulo, setTitulo] = useState("");
  const criar = () => rodar(async () => {
    const id = await bb.criarMaterial(db, { titulo, tipo: "resumo", conteudo: "" });
    if (materiaId) await bb.ligarMateria(db, id, materiaId);
    aoCriar(id);
  });
  return (
    <div className="mx-auto max-w-3xl p-8">
      <button onClick={aoVoltar} className="mb-4 text-sm text-apagado hover:text-tinta">← Biblioteca</button>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Novo resumo</h1>
      <div className="flex gap-2">
        <Campo autoFocus className="flex-1" placeholder="Título (ex.: Insuficiência cardíaca — classificação e tratamento)" value={titulo} onChange={(e) => setTitulo(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && titulo.trim() && criar()} />
        <Botao disabled={!titulo.trim()} onClick={criar}>Criar</Botao>
      </div>
      <Erro mensagem={erro} />
    </div>
  );
}

function DetalheMaterial({ id, aoVoltar }: { id: number; aoVoltar: () => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [m, setM] = useState<Material | null>(null);
  const [titulo, setTitulo] = useState("");
  const [conteudo, setConteudo] = useState("");
  const [editando, setEditando] = useState(false);
  const [materias, setMaterias] = useState<(Materia & { semestre: string })[]>([]);
  const [salvo, setSalvo] = useState(true);

  const carregar = useCallback(async () => {
    const x = await bb.obterMaterial(db, id);
    setM(x);
    if (x) { setTitulo(x.titulo); setConteudo(x.conteudo ?? ""); if (x.tipo === "resumo" && !x.conteudo) setEditando(true); }
  }, [db, id]);
  useEffect(() => { void carregar(); }, [carregar]);
  useEffect(() => {
    void (async () => {
      const todas: (Materia & { semestre: string })[] = [];
      for (const s of await repo.listarSemestres(db)) for (const x of await repo.listarMaterias(db, s.id)) todas.push({ ...x, semestre: s.nome });
      setMaterias(todas);
    })();
  }, [db]);

  // Resumo: salva sozinho um pouco depois de parar de digitar.
  useEffect(() => {
    if (!m || m.tipo !== "resumo" || (conteudo === (m.conteudo ?? "") && titulo === m.titulo)) { setSalvo(true); return; }
    setSalvo(false);
    const t = setTimeout(() => void bb.editarMaterial(db, id, { titulo: titulo.trim() || m.titulo, conteudo }).then(() => { setSalvo(true); setM((x) => x && { ...x, titulo: titulo.trim() || x.titulo, conteudo }); }), 700);
    return () => clearTimeout(t);
  }, [conteudo, titulo, m, db, id]);

  const html = useMemo(() => markdownParaHtml(conteudo), [conteudo]);
  // Links dentro do resumo abrem no navegador.
  const cliqueNoResumo = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (a?.href) { e.preventDefault(); void rodar(() => abrirLink(a.href)); }
  };
  if (!m) return <p className="mt-24 text-center text-apagado">Abrindo…</p>;
  const ligadas = new Set(m.materias.map((x) => x.id));

  return (
    <div className="mx-auto max-w-4xl p-8">
      <button onClick={aoVoltar} className="mb-4 text-sm text-apagado hover:text-tinta">← Biblioteca</button>
      <div className="mb-4 flex items-start justify-between gap-4">
        <input value={titulo} onChange={(e) => setTitulo(e.target.value)}
          onBlur={() => m.tipo !== "resumo" && titulo.trim() && titulo !== m.titulo && rodar(async () => { await bb.editarMaterial(db, id, { titulo }); await carregar(); })}
          style={{ fontSize: 28 }} className="min-w-0 flex-1 bg-transparent font-semibold leading-tight tracking-tight outline-none" />
        <div className="flex shrink-0 items-center gap-2">
          {m.tipo === "resumo" && <span className="text-xs text-apagado">{salvo ? "Salvo" : "Salvando…"}</span>}
          {m.tipo === "resumo" && <Botao variante="secundario" onClick={() => setEditando(!editando)}>{editando ? "Ver" : "Editar"}</Botao>}
          {m.tipo === "arquivo" && m.arquivo && <Botao variante="acento" onClick={() => rodar(() => abrirMaterial(m.arquivo!))}>Abrir no sistema</Botao>}
          {m.tipo === "link" && m.url && <Botao variante="acento" onClick={() => rodar(() => abrirLink(m.url!))}>Abrir link</Botao>}
          <BotaoApagar aoConfirmar={() => rodar(async () => { const arq = await bb.apagarMaterial(db, id); if (arq) await apagarArquivoMaterial(arq); aoVoltar(); })} />
        </div>
      </div>
      <Erro mensagem={erro} />

      <div className="mb-5 space-y-3 rounded-xl border border-linha bg-superficie p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="lbl w-20">Matérias</span>
          {m.materias.map((x) => (
            <span key={x.id} className="inline-flex h-8 items-center gap-1 rounded-full border border-contorno pl-3 pr-1 text-sm">{x.nome}
              <button className="h-6 w-6 rounded-full text-apagado hover:bg-realce" onClick={() => rodar(async () => { await bb.ligarMateria(db, id, x.id, false); await carregar(); })}>×</button></span>
          ))}
          <Selecao value="" onChange={(e) => e.target.value && rodar(async () => { await bb.ligarMateria(db, id, Number(e.target.value)); await carregar(); })}>
            <option value="">Ligar a uma matéria…</option>
            {materias.filter((x) => !ligadas.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.nome} · {x.semestre}</option>)}
          </Selecao>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="lbl w-20">Temas</span>
          {m.temas.map((t) => (
            <span key={t.id} className="inline-flex h-8 items-center gap-1 rounded-full border border-contorno pl-3 pr-1 text-sm">{t.caminho}
              <button className="h-6 w-6 rounded-full text-apagado hover:bg-realce" onClick={() => rodar(async () => { await bb.ligarTema(db, id, t.id, false); await carregar(); })}>×</button></span>
          ))}
          <div className="min-w-72 flex-1">
            <SeletorTopico jaLigados={new Set(m.temas.map((t) => t.id))}
              aoEscolher={(t) => rodar(async () => { await bb.ligarTema(db, id, t.id); await carregar(); })} />
          </div>
        </div>
      </div>

      {m.tipo === "arquivo" && m.arquivo && /\.pdf$/i.test(m.arquivo) && <PrevisaoPdf arquivo={m.arquivo} />}
      {m.tipo === "arquivo" && (
        <p className="mt-2 text-sm text-apagado">{m.nome_original}{m.tamanho ? ` · ${tamanho(m.tamanho)}` : ""}. {m.arquivo && /\.pdf$/i.test(m.arquivo) ? "Para anotar ou imprimir, use Abrir no sistema." : "O arquivo abre no app padrão do computador."}</p>
      )}
      {m.tipo === "link" && (
        <Campo className="w-full" value={m.url ?? ""} onChange={(e) => setM({ ...m, url: e.target.value })} onBlur={(e) => rodar(async () => { await bb.editarMaterial(db, id, { url: e.target.value.trim() }); })} />
      )}
      {m.tipo === "resumo" && (editando ? (
        <div className="grid grid-cols-2 gap-4">
          <textarea value={conteudo} onChange={(e) => setConteudo(e.target.value)} autoFocus
            placeholder={"# Título\n\n**Negrito**, *itálico*, ==destaque==\n\n- Item\n- Item\n\n| Coluna | Coluna |\n|---|---|\n| a | b |"}
            className="min-h-[60vh] rounded-xl border border-borda-campo bg-superficie p-4 font-mono text-sm outline-none focus:border-tinta" />
          <article onClick={cliqueNoResumo} className="resumo min-h-[60vh] rounded-xl border border-linha bg-superficie p-5" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      ) : (
        <article onClick={cliqueNoResumo} className="resumo rounded-xl border border-linha bg-superficie p-6" dangerouslySetInnerHTML={{ __html: html || "<p>Resumo vazio. Clique em Editar.</p>" }} />
      ))}
    </div>
  );
}
