import { useCallback, useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import * as fc from "../db/flashcards";
import type { Baralho, NoBaralho } from "../db/flashcards";
import * as mt from "../db/materias";
import * as osler from "../db/osler";
import { useAcao, useBanco, useBancoQuestoes } from "../contexto";
import { Botao, Campo, Erro } from "../components/ui";
import { carregarSqlJs, guardarMidia, lerMidia, salvarArquivo } from "../db/tauri";
import { lerApkg, midiasDoApkg } from "../anki/importar";
import { exportarApkg } from "../anki/exportar";
import { imagensDoHtml } from "../flashcards/html";
import { readFile } from "../importar/arquivo";
import { useEscopoBaralhos } from "../flashcards/escopo";
import { Revisao } from "../flashcards/Revisao";
import { DetalheBaralho, NovoCard } from "../flashcards/Editor";
import type { FocoRevisao, MateriaPratica } from "../navegacao";


type Tela = { tipo: "lista" } | { tipo: "revisar"; baralho: number | number[] | null; nome?: string; materia?: MateriaPratica; foco?: FocoRevisao } | { tipo: "baralho"; id: number; guid?: string } | { tipo: "novo"; baralho: number | null };

export function PaginaFlashcards({ materia = null, revisarTudo = false, card = null, foco = null }: { materia?: MateriaPratica | null; revisarTudo?: boolean; card?: { baralho: number; guid: string } | null; foco?: FocoRevisao | null }) {
  const [tela, setTela] = useState<Tela>(foco ? { tipo: "revisar", baralho: null, nome: foco.nome, foco } : materia ? { tipo: "revisar", baralho: null, materia } : revisarTudo ? { tipo: "revisar", baralho: null } : card ? { tipo: "baralho", id: card.baralho, guid: card.guid } : { tipo: "lista" });
  if (tela.tipo === "revisar") return <Revisao baralho={tela.baralho} nome={tela.nome} materia={tela.materia} foco={tela.foco} aoSair={() => setTela({ tipo: "lista" })} />;
  if (tela.tipo === "baralho") return <DetalheBaralho id={tela.id} destaque={tela.guid} aoVoltar={() => setTela({ tipo: "lista" })} aoNovo={() => setTela({ tipo: "novo", baralho: tela.id })} aoEstudar={() => setTela({ tipo: "revisar", baralho: tela.id })} />;
  if (tela.tipo === "novo") return <NovoCard baralhoInicial={tela.baralho} aoVoltar={() => setTela(tela.baralho ? { tipo: "baralho", id: tela.baralho } : { tipo: "lista" })} />;
  return <Lista ir={setTela} />;
}

function Lista({ ir }: { ir: (t: Tela) => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [baralhos, setBaralhos] = useState<Baralho[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const escopo = useEscopoBaralhos();
  const { semestre } = escopo;
  const [filtrado, setFiltrado] = useState(false);
  const carregar = useCallback(async () => {
    await mt.garantirBaralhosDasMaterias(db);
    const ids = await escopo.ids();
    setFiltrado(ids !== null);
    setBaralhos((await fc.listarBaralhos(db)).filter((b) => !ids || ids.has(b.id)));
  }, [db, escopo.ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void carregar(); }, [carregar]);
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem("baralhos-abertos") ?? "[]") as string[]));
  const alternar = (c: string) => setAbertos((s) => {
    const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c);
    localStorage.setItem("baralhos-abertos", JSON.stringify([...n]));
    return n;
  });
  const [novoBaralho, setNovoBaralho] = useState<string | null>(null);
  const hoje = baralhos.reduce((s, b) => s + b.vencidos + Math.min(b.novos, 20), 0);

  const importarAnki = () => rodar(async () => {
    const caminho = await open({ multiple: false, filters: [{ name: "Baralho do Anki", extensions: ["apkg", "colpkg"] }] });
    if (!caminho) return;
    const bytes = await readFile(caminho);
    const notas = lerApkg(await carregarSqlJs(), bytes);
    // Imagens do baralho vão para a pasta de mídia, com o mesmo nome que os cards usam.
    const usadas = new Set(notas.flatMap((n) => [...imagensDoHtml(n.frente), ...imagensDoHtml(n.verso)]));
    let imagens = 0;
    for (const m of midiasDoApkg(bytes)) if (usadas.has(m.nome)) { await guardarMidia(m.nome, m.bytes); imagens++; }
    const r = await fc.importarNotasAnki(db, notas);
    setAviso(`${r.notas} notas (${r.cards} cards) importadas${r.puladas ? `, ${r.puladas} já existiam` : ""}${imagens ? `, com ${imagens} ${imagens === 1 ? "imagem" : "imagens"}` : ""}. Baralhos: ${r.baralhos.join(", ") || "—"}. Áudio ainda não toca no app.`);
    await carregar();
  });

  const exportar = (ids: number[], nome: string) => rodar(async () => {
    const escolhido = await save({ defaultPath: `${nome.replace(/::/g, " - ").replace(/[\/:*?"<>|]/g, "-")}.apkg`, filters: [{ name: "Baralho do Anki", extensions: ["apkg"] }] });
    if (!escolhido) return;
    const destino = /\.apkg$/i.test(escolhido) ? escolhido : `${escolhido}.apkg`;
    const lista = [];
    for (const id of ids) lista.push({ nome: baralhos.find((b) => b.id === id)!.nome, cards: await fc.listarCards(db, id) });
    const nomes = new Set(lista.flatMap((b) => b.cards.flatMap((c) => [...imagensDoHtml(c.frente), ...imagensDoHtml(c.verso)])));
    const midias = [];
    for (const nome of nomes) { try { midias.push({ nome, bytes: await lerMidia(nome) }); } catch { /* imagem sumiu da pasta: o card vai sem ela */ } }
    await salvarArquivo(destino, await exportarApkg(await carregarSqlJs(), lista, new Date(), midias));
    setAviso(`Exportado para ${destino}. No Anki: Arquivo › Importar.`);
  });

  return (
    <div className="mx-auto max-w-4xl p-8">
      <header className="mb-6 flex flex-col gap-4">
        <div>
          <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Flashcards</h1>
          <p className="text-sm text-apagado">
            {semestre ? <>Baralhos de {semestre.nome} · </> : <>Todos os baralhos, de todos os semestres · </>}
            <span className="num">{hoje}</span> {hoje === 1 ? "card para hoje" : "cards para hoje"}.
          </p>
          <p className="text-xs text-apagado">{semestre ? "O que você revisar aqui também avança no Treino para a residência." : "Inclui os cards do modo semestre: o progresso é o mesmo nos dois."}</p>
        </div>
        <div className="flex flex-wrap gap-2 [&>button]:whitespace-nowrap">
          <Botao variante="secundario" onClick={importarAnki}>Importar do Anki</Botao>
          <Botao variante="secundario" disabled={!baralhos.length} onClick={() => exportar(baralhos.map((b) => b.id), "Estudo Med")}>Exportar tudo</Botao>
          <Botao variante="secundario" onClick={() => setNovoBaralho("")}>Novo baralho</Botao>
          <Botao variante="secundario" onClick={() => ir({ tipo: "novo", baralho: null })}>Novo card</Botao>
          <Botao variante="acento" className="ml-auto" disabled={!hoje} onClick={() => ir({ tipo: "revisar", baralho: filtrado ? baralhos.map((b) => b.id) : null, nome: semestre ? semestre.nome : undefined })}>Estudar</Botao>
        </div>
        <OpcaoOsler semestre={semestre} aoMudar={carregar} />
      </header>
      <Erro mensagem={erro} />
      {aviso && <p className="mb-4 rounded-xl border border-linha bg-superficie px-4 py-3 text-sm">{aviso}</p>}
      {novoBaralho !== null && (
        <div className="mb-4 flex gap-2">
          <Campo autoFocus className="flex-1" placeholder={semestre ? `Nome do baralho (fica dentro de ${semestre.nome})` : "Nome do baralho (use :: para criar dentro de outro, ex.: Medicina::Cardiologia)"} value={novoBaralho}
            onChange={(e) => setNovoBaralho(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && novoBaralho.trim()) void rodar(async () => { await fc.criarBaralho(db, escopo.nomeNovo(novoBaralho)); setNovoBaralho(null); await carregar(); }); if (e.key === "Escape") setNovoBaralho(null); }} />
          <Botao disabled={!novoBaralho.trim()} onClick={() => rodar(async () => { await fc.criarBaralho(db, escopo.nomeNovo(novoBaralho)); setNovoBaralho(null); await carregar(); })}>Criar</Botao>
          <Botao variante="fantasma" onClick={() => setNovoBaralho(null)}>Cancelar</Botao>
        </div>
      )}
      {baralhos.length === 0 ? (
        <div className="mt-16 text-center text-apagado">
          <p className="text-lg font-medium text-tinta-2">Nenhum baralho ainda</p>
          <p className="mt-1 text-sm">Cadastre as matérias do semestre (cada uma ganha um baralho), crie um card ou importe um baralho do Anki.</p>
        </div>
      ) : (
        <ul className="rounded-xl border border-linha bg-superficie">
          {fc.montarArvoreBaralhos(baralhos).map((n) => (
            <LinhaBaralho key={n.caminho} no={n} nivel={0} abertos={abertos} alternar={alternar} ir={ir} exportar={exportar} aoMudar={carregar} />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * "Deseja usar flashcards Osler pré-feitos?" No treino, liga o baralho Osler inteiro; no semestre,
 * só os temas das matérias do semestre. Ao ligar, copia as notas que faltam (e as dos temas novos
 * das matérias, sempre que a página abre). Desligar só esconde: o progresso fica guardado.
 */
function OpcaoOsler({ semestre, aoMudar }: { semestre: { id: number; nome: string } | null; aoMudar: () => Promise<void> }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const { erro, rodar } = useAcao();
  const escopo: osler.EscopoOsler = semestre ? semestre.id : "treino";
  const [noBanco, setNoBanco] = useState<number | null>(null);
  const [ligado, setLigado] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const copiar = useCallback(async (silencioso: boolean) => {
    if (!banco) return;
    const caminhos = semestre ? await osler.caminhosDoSemestre(db, semestre.id) : null;
    if (caminhos && !caminhos.length) { if (!silencioso) setAviso("As matérias do semestre ainda não têm temas: escolha os temas em Matérias para os cards Osler aparecerem aqui."); return; }
    const r = await osler.copiarOsler(db, banco, {
      caminhos, guardarImagem: guardarMidia,
      aoAvancar: (f, t) => { if (t > 300) setProgresso(`Copiando cards Osler: ${f} de ${t} notas…`); },
    });
    setProgresso(null);
    const espera = r.semImagens ? ` ${r.semImagens.toLocaleString("pt-BR")} notas com imagem entram quando o banco trouxer as imagens do Osler.` : "";
    if (r.notas) setAviso(`${r.notas.toLocaleString("pt-BR")} notas Osler (${r.cards.toLocaleString("pt-BR")} cards) adicionadas${r.imagens ? `, com ${r.imagens} imagens` : ""}${semestre ? ", dos temas das suas matérias" : ""}.${espera}`);
    else if (!silencioso) setAviso(semestre ? "Os cards Osler dos temas das suas matérias já estão aqui." : "Os cards Osler já estão aqui.");
    await aoMudar();
  }, [db, banco, semestre?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const l = await osler.oslerLigado(db, escopo);
      const n = banco ? await osler.notasOslerNoBanco(banco) : 0;
      if (!vivo) return;
      setLigado(l); setNoBanco(n);
      // Matéria ou tema novo no semestre: traz os cards que faltam, sem avisar se não houver.
      if (l && n) await rodar(() => copiar(true));
    })();
    return () => { vivo = false; };
  }, [db, banco, escopo]); // eslint-disable-line react-hooks/exhaustive-deps

  const alternar = (v: boolean) => rodar(async () => {
    setLigado(v); setAviso(null);
    await osler.definirOsler(db, escopo, v);
    if (v) await copiar(false); else await aoMudar();
  });

  if (!banco || noBanco === null) return null;
  return (
    <div className="rounded-xl border border-linha bg-superficie px-4 py-3 text-sm">
      <label className={`flex items-center gap-3 ${noBanco ? "cursor-pointer" : "opacity-60"}`}>
        <input type="checkbox" className="h-4 w-4 accent-tinta" checked={ligado && noBanco > 0} disabled={!noBanco || progresso !== null} onChange={(e) => void alternar(e.target.checked)} />
        <span className="flex-1">
          <span className="font-medium">Deseja usar flashcards Osler pré-feitos?</span>
          <span className="block text-xs text-apagado">
            {!noBanco ? "O banco de questões instalado ainda não traz o baralho Osler. Atualize o banco em Ajustes."
              : semestre ? "Entram os cards Osler dos temas que você escolheu nas matérias deste semestre, no baralho Osler, separados por especialidade e tema."
              : `${noBanco.toLocaleString("pt-BR")} notas, separadas por especialidade e tema, como as questões.`}
            {ligado && noBanco > 0 ? " Desmarcar só esconde os cards; o progresso fica guardado." : ""}
          </span>
        </span>
      </label>
      {progresso && <p className="mt-2 text-xs text-apagado">{progresso}</p>}
      {aviso && <p className="mt-2 text-xs text-acerto">{aviso}</p>}
      <Erro mensagem={erro} />
    </div>
  );
}

/** Uma linha da árvore de baralhos; os números somam os sub-baralhos. */
function LinhaBaralho({ no, nivel, abertos, alternar, ir, exportar, aoMudar }: {
  no: NoBaralho; nivel: number; abertos: Set<string>; alternar: (c: string) => void; ir: (t: Tela) => void;
  exportar: (ids: number[], nome: string) => void; aoMudar: () => Promise<void>;
}) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [editando, setEditando] = useState<"sub" | "mover" | "apagar" | null>(null);
  const [menu, setMenu] = useState(false);
  const [texto, setTexto] = useState("");
  const aberto = abertos.has(no.caminho);
  const recuo = 12 + nivel * 22;
  const salvar = () => rodar(async () => {
    if (editando === "sub") { await fc.criarSubbaralho(db, no.caminho, texto); if (!aberto) alternar(no.caminho); }
    else await fc.moverRamo(db, no.caminho, texto);
    setEditando(null); await aoMudar();
  });
  // Um "pai" que só existe pelo nome dos filhos ainda não é baralho: cria antes de pôr o card nele.
  const novoCard = () => rodar(async () => ir({ tipo: "novo", baralho: no.baralho?.id ?? (await fc.criarBaralho(db, no.caminho)) }));
  const subs = no.filhos.length;
  return (
    <li className="border-b border-linha-suave last:border-b-0">
      <div className="flex items-center gap-2 py-2.5 pr-3 hover:bg-lateral" style={{ paddingLeft: recuo }}>
        <button className={`w-5 shrink-0 text-apagado ${subs ? "" : "invisible"}`} onClick={() => alternar(no.caminho)} aria-label={aberto ? "Fechar" : "Abrir"}>{aberto ? "▾" : "▸"}</button>
        <button className="min-w-0 flex-1 text-left" onClick={() => (no.baralho ? ir({ tipo: "baralho", id: no.baralho.id }) : alternar(no.caminho))}>
          <span className={`block truncate ${nivel === 0 ? "font-semibold" : "font-medium"}`}>{no.nome}</span>
          <span className="block truncate text-xs text-apagado">
            {no.total} {no.total === 1 ? "card" : "cards"}{subs ? ` · ${subs} ${subs === 1 ? "sub-baralho" : "sub-baralhos"}` : ""}
            {no.novos > 0 && <> · <span className="text-acerto">{no.novos} {no.novos === 1 ? "novo" : "novos"}</span></>}
            {no.vencidos > 0 && <> · <span className="text-acento-texto">{no.vencidos} a revisar</span></>}
          </span>
        </button>
        <button onClick={novoCard} title={`Adicionar card em ${no.nome}`}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-acerto/40 bg-acerto/15 px-3 text-xs font-semibold text-acerto hover:bg-acerto hover:text-white">
          <span className="text-sm leading-none">+</span> Card
        </button>
        <button onClick={() => { setEditando("sub"); setTexto(""); }} title={`Criar sub-baralho dentro de ${no.nome}`}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-linha px-3 text-xs font-medium text-tinta-2 hover:bg-realce">
          <span className="text-sm leading-none">+</span> Sub-baralho
        </button>
        <button onClick={() => setEditando(editando === "apagar" ? null : "apagar")} title={`Apagar ${no.nome}`} aria-label={`Apagar ${no.nome}`}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-apagado hover:bg-acento/15 hover:text-acento-texto">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" /></svg>
        </button>
        <span className="relative shrink-0">
          <button onClick={() => setMenu((m) => !m)} aria-label="Mais opções" title="Mais opções"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-apagado hover:bg-realce">⋯</button>
          {menu && (
            <>
              <span className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <span className="absolute right-0 z-20 mt-1 flex w-48 flex-col rounded-xl border border-linha bg-superficie py-1 text-sm shadow-lg">
                <button className="px-3 py-2 text-left hover:bg-lateral" onClick={() => { setMenu(false); setEditando("mover"); setTexto(no.caminho); }}>Renomear ou mover</button>
                <button className="px-3 py-2 text-left hover:bg-lateral" onClick={() => { setMenu(false); exportar(no.ids, no.caminho); }}>Exportar para o Anki (.apkg)</button>
              </span>
            </>
          )}
        </span>
        <Botao className="ml-1 h-8 text-xs" disabled={!no.vencidos && !no.novos} onClick={() => ir({ tipo: "revisar", baralho: no.ids, nome: no.caminho.split("::").join(" › ") })}>Estudar</Botao>
      </div>
      {editando === "apagar" && (
        <div className="mx-3 mb-2 flex items-center gap-3 rounded-lg bg-acento/10 px-3 py-2 text-sm" style={{ marginLeft: recuo + 28 }}>
          <span className="flex-1 text-acento-texto">
            Apagar <b>{no.nome}</b>{subs ? ` e ${subs === 1 ? "o sub-baralho" : `os ${subs} sub-baralhos`}` : ""}, com {no.total} {no.total === 1 ? "card" : "cards"}? Não dá para desfazer.
          </span>
          <Botao variante="perigo" className="h-8 text-xs" onClick={() => rodar(async () => { await fc.apagarRamo(db, no.caminho); setEditando(null); await aoMudar(); })}>Apagar</Botao>
          <Botao variante="fantasma" className="h-8 text-xs" onClick={() => setEditando(null)}>Cancelar</Botao>
        </div>
      )}
      {(editando === "sub" || editando === "mover") && (
        <div className="flex gap-2 pb-2 pr-3" style={{ paddingLeft: recuo + 28 }}>
          <Campo autoFocus className="flex-1" value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder={editando === "sub" ? `Nome do sub-baralho dentro de ${no.nome}` : "Caminho completo, ex.: Medicina::Cardiologia"}
            onKeyDown={(e) => { if (e.key === "Enter" && texto.trim()) void salvar(); if (e.key === "Escape") setEditando(null); }} />
          <Botao disabled={!texto.trim()} onClick={salvar}>{editando === "sub" ? "Criar" : "Salvar"}</Botao>
          <Botao variante="fantasma" onClick={() => setEditando(null)}>Cancelar</Botao>
        </div>
      )}
      {editando === "mover" && <p className="pb-2 text-xs text-apagado" style={{ paddingLeft: recuo + 28 }}>Para mover, mude o começo do caminho (ex.: "Clínica::{no.nome}"). Os sub-baralhos vão junto.</p>}
      <Erro mensagem={erro} />
      {aberto && subs > 0 && (
        <ul className="border-t border-linha-suave">{no.filhos.map((f) => <LinhaBaralho key={f.caminho} no={f} nivel={nivel + 1} abertos={abertos} alternar={alternar} ir={ir} exportar={exportar} aoMudar={aoMudar} />)}</ul>
      )}
    </li>
  );
}
