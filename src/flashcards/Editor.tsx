import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import * as fc from "../db/flashcards";
import type { Baralho, Card } from "../db/flashcards";
import { useAcao, useBanco, useBancoQuestoes } from "../contexto";
import { obterQuestao } from "../db/questoes";
import type { Db } from "../db/tipos";
import { Botao, BotaoApagar, Campo, Erro, Selecao } from "../components/ui";
import { imagemCopiada } from "../db/tauri";
import { numerosDasLacunas } from "./lacuna";
import { htmlDoEditor, htmlParaEditor, htmlSeguro, textoPuro } from "./html";
import { readFile } from "../importar/arquivo";
import { guardarImagem, imagemDoHtmlColado, urlDaMidia } from "./midia";

import { nomeDoBaralho, useEscopoBaralhos } from "./escopo";

export function DetalheBaralho({ id, destaque, aoVoltar, aoNovo, aoEstudar }: { id: number; destaque?: string; aoVoltar: () => void; aoNovo: () => void; aoEstudar: () => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [cards, setCards] = useState<Card[]>([]);
  const [b, setB] = useState<Baralho | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [form, setForm] = useState({ frente: "", verso: "" });
  const carregar = useCallback(async () => {
    setCards(await fc.listarCards(db, id));
    setB((await fc.listarBaralhos(db)).find((x) => x.id === id) ?? null);
  }, [db, id]);
  useEffect(() => { void carregar(); }, [carregar]);
  const notas = [...new Map(cards.map((c) => [c.guid, c])).values()];
  // Card aberto pela busca geral: rola até ele e o destaca.
  useEffect(() => {
    if (destaque && cards.length) document.getElementById(`nota-${destaque}`)?.scrollIntoView({ block: "center" });
  }, [destaque, cards.length]);
  return (
    <div className="mx-auto max-w-4xl p-8">
      <div className="mb-4"><Botao variante="fantasma" onClick={aoVoltar}>← Flashcards</Botao></div>
      <header className="mb-5 flex items-end justify-between">
        <div>
          <h1 className="text-[32px] font-semibold leading-tight tracking-tight">{b ? nomeDoBaralho(b.nome) : ""}</h1>
          <p className="text-sm text-apagado">{notas.length} {notas.length === 1 ? "nota" : "notas"} · {cards.length} {cards.length === 1 ? "card" : "cards"}</p>
        </div>
        <div className="flex gap-2">
          <BotaoApagar rotulo="Apagar baralho" aviso="Apaga todos os cards" aoConfirmar={() => rodar(async () => { await fc.apagarBaralho(db, id); aoVoltar(); })} />
          <Botao variante="secundario" onClick={aoNovo}>Novo card</Botao>
          <Botao variante="acento" onClick={aoEstudar}>Estudar</Botao>
        </div>
      </header>
      <Erro mensagem={erro} />
      {b?.origem === "erros" && <AtualizarCardsDeErro aoAtualizar={() => void carregar()} />}
      <ul className="divide-y divide-linha-suave rounded-xl border border-linha bg-superficie">
        {notas.map((c) => (
          <li key={c.guid} id={`nota-${c.guid}`} className={`px-5 py-3 text-sm ${c.guid === destaque ? "bg-acento/10" : ""}`}>
            {editando === c.guid ? (
              <div className="space-y-2">
                <AreaTexto valor={form.frente} aoMudar={(v) => setForm({ ...form, frente: v })} placeholder="Frente" />
                <AreaTexto valor={form.verso} aoMudar={(v) => setForm({ ...form, verso: v })} placeholder={c.tipo === "lacuna" ? "Extra (opcional)" : "Verso"} />
                <div className="flex gap-2">
                  <Botao onClick={() => rodar(async () => { await fc.editarNota(db, c.guid, form.frente, form.verso); setEditando(null); await carregar(); })}>Salvar</Botao>
                  <Botao variante="fantasma" onClick={() => setEditando(null)}>Cancelar</Botao>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2">{textoPuro(c.frente)}</p>
                  <p className="mt-0.5 line-clamp-1 text-xs text-apagado">
                    {c.tipo === "lacuna" ? `Lacuna · ${numerosDasLacunas(c.frente).length} cards` : textoPuro(c.verso)}{c.origem !== "usuario" ? ` · ${c.origem}` : ""}
                  </p>
                </div>
                <Botao variante="fantasma" onClick={() => { setEditando(c.guid); setForm({ frente: c.frente, verso: c.verso }); }}>Editar</Botao>
                <BotaoApagar aoConfirmar={() => rodar(async () => { await fc.apagarNota(db, c.guid); await carregar(); })} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Busca a questão do card de erro no banco de questões, para refazer o card. */
async function questaoDoErro(banco: Db, ref: string) {
  const [linha] = await banco.select<{ id: number }>(ref.startsWith("id:") ? "SELECT id FROM questoes WHERE id = ?" : "SELECT id FROM questoes WHERE codigo_ext = ?", [ref.startsWith("id:") ? Number(ref.slice(3)) : ref]);
  const q = linha && (await obterQuestao(banco, linha.id));
  return q ? { ref, enunciado: q.enunciado, banca: q.banca, ano: q.ano, alternativas: q.alternativas, gabarito: q.gabarito, comentarios: q.comentarios, caminho: q.topicos[0] } : null;
}

/** Oferece refazer os cards de erro do formato antigo no padrão novo (enunciado grifado, só a resposta certa no verso). */
function AtualizarCardsDeErro({ aoAtualizar }: { aoAtualizar: () => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const [antigos, setAntigos] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => { void fc.contarErrosAntigos(db).then(setAntigos).catch(() => setAntigos(0)); }, [db]);
  if (!antigos && !aviso) return null;
  const atualizar = async () => {
    if (!banco) { setAviso("Instale o banco de questões (Ajustes) para refazer os cards."); return; }
    setOcupado(true);
    try {
      const r = await fc.migrarCardsDeErro(db, (ref) => questaoDoErro(banco, ref));
      setAntigos(r.semQuestao);
      setAviso(`${r.atualizados} ${r.atualizados === 1 ? "card refeito" : "cards refeitos"} no formato novo, com a agenda de revisão mantida.${r.semQuestao ? ` ${r.semQuestao} não ${r.semQuestao === 1 ? "foi encontrado" : "foram encontrados"} no banco de questões e ${r.semQuestao === 1 ? "ficou" : "ficaram"} como ${r.semQuestao === 1 ? "estava" : "estavam"}.` : ""}`);
      aoAtualizar();
    } catch (e) { setAviso(`Não deu para refazer os cards: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setOcupado(false); }
  };
  return (
    <div className="mb-4 rounded-xl border border-linha bg-superficie p-4 text-sm">
      {aviso ? <p>{aviso}</p> : (
        <div className="flex items-center gap-4">
          <p className="flex-1">
            <span className="font-semibold">{antigos} {antigos === 1 ? "card de erro está" : "cards de erro estão"} no formato antigo.</span>{" "}
            O formato novo mostra o enunciado com os dados-chave grifados e, no verso, só a resposta certa e o comentário da questão. A agenda de revisão de cada card continua a mesma.
          </p>
          <Botao variante="acento" disabled={ocupado} onClick={() => void atualizar()}>{ocupado ? "Refazendo…" : "Atualizar cards"}</Botao>
        </div>
      )}
    </div>
  );
}

/** HTML do card (já limpo), com as imagens da pasta de mídia carregadas. */
export function HtmlCard({ html, className = "" }: { html: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const limpo = htmlSeguro(html);
  useEffect(() => {
    let vivo = true;
    for (const img of ref.current?.querySelectorAll<HTMLImageElement>("img[data-midia]") ?? []) {
      img.alt = "Imagem do card";
      void urlDaMidia(img.dataset.midia!).then((u) => { if (vivo && u) img.src = u; else if (vivo) img.replaceWith(document.createTextNode("[imagem não encontrada]")); });
    }
    return () => { vivo = false; };
  }, [limpo]);
  return <div ref={ref} className={`card-html ${className}`} dangerouslySetInnerHTML={{ __html: limpo }} />;
}

const TIPO_POR_EXT: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** Tags que o editor formatado sabe mostrar e guardar sem perder nada. */
const TAGS_DO_EDITOR = new Set(["b", "strong", "i", "em", "u", "br", "mark", "sub", "sup", "span", "img", "div", "p"]);
/** O HTML tem algo que o editor formatado jogaria fora (link, cor, tabela de um card do Anki)? Então abre no modo HTML. */
const precisaDoModoHtml = (html: string) => [...html.matchAll(/<\/?([a-z][a-z0-9]*)\b/gi)].some((m) => !TAGS_DO_EDITOR.has(m[1].toLowerCase()))
  || /<img\b(?![^>]*\bsrc="[^":/\\]+")/i.test(html);

/** Carrega as imagens da pasta de mídia que ainda estão sem endereço dentro do editor. */
function carregarImagens(raiz: HTMLElement | null) {
  for (const img of raiz?.querySelectorAll<HTMLImageElement>("img[data-midia]:not([src])") ?? []) {
    img.alt = "Imagem do card";
    void urlDaMidia(img.dataset.midia!).then((u) => { if (u) img.src = u; });
  }
}

/**
 * Campo de frente ou verso, com o texto já formatado (negrito, itálico, grifo, imagens), e não o HTML cru.
 * Lacunas continuam como texto: {{c1::resposta}}. O botão HTML mostra o código, para quem quiser.
 * Aceita imagens: botão Imagem, colar (Cmd+V) uma imagem copiada, inclusive do Google
 * (bytes ou só o endereço da imagem), ou arrastar um arquivo.
 */
export function AreaTexto({ valor, aoMudar, placeholder, linhas = 3 }: { valor: string; aoMudar: (v: string) => void; placeholder: string; linhas?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const rico = useRef<HTMLDivElement>(null);
  const ultimo = useRef<string | null>(null);
  const selecao = useRef<Range | null>(null);
  const [modoHtml, setModoHtml] = useState(() => precisaDoModoHtml(valor));
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Valor que veio de fora (abrir outro card, limpar depois de salvar): redesenha o editor.
  useEffect(() => {
    if (modoHtml || !rico.current || valor === ultimo.current) return;
    rico.current.innerHTML = htmlParaEditor(valor);
    ultimo.current = valor;
    carregarImagens(rico.current);
  }, [valor, modoHtml]);

  const mudouRico = () => {
    const v = htmlDoEditor(rico.current?.innerHTML ?? "");
    ultimo.current = v;
    aoMudar(v);
    carregarImagens(rico.current);
  };
  const guardarSelecao = () => {
    const s = window.getSelection();
    if (s?.rangeCount && rico.current?.contains(s.anchorNode)) selecao.current = s.getRangeAt(0).cloneRange();
  };
  /** Comando de formatação no trecho selecionado (ou no cursor). */
  const comando = (fn: () => void) => {
    rico.current?.focus();
    const s = window.getSelection();
    if (selecao.current && s && !rico.current?.contains(s.anchorNode)) { s.removeAllRanges(); s.addRange(selecao.current); }
    fn();
    mudouRico();
  };
  const grifar = () => comando(() => {
    const s = window.getSelection();
    if (!s?.rangeCount || s.isCollapsed) return;
    const r = s.getRangeAt(0);
    const dentroDeMark = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest("mark");
    const m = dentroDeMark(r.commonAncestorContainer);
    if (m && rico.current?.contains(m)) { m.replaceWith(...m.childNodes); return; }   // já grifado: tira o grifo
    const mark = document.createElement("mark");
    mark.appendChild(r.extractContents());
    r.insertNode(mark);
  });

  const inserir = (tags: string) => {
    if (!modoHtml) { comando(() => document.execCommand("insertHTML", false, tags)); return; }
    const el = ref.current;
    const ini = el?.selectionStart ?? valor.length, fim = el?.selectionEnd ?? ini;
    aoMudar(valor.slice(0, ini) + tags + valor.slice(fim));
  };
  const comImagens = async (fn: () => Promise<string[]>) => {
    setOcupado(true); setErro(null);
    try { const tags = await fn(); if (tags.length) inserir(tags.join("")); }
    catch (e) { setErro(`Não deu para usar a imagem: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setOcupado(false); }
  };
  const deArquivos = (fs: File[]) => comImagens(async () => {
    const tags = [];
    for (const f of fs) tags.push(await guardarImagem(new Uint8Array(await f.arrayBuffer()), f.type || "image/png"));
    return tags;
  });
  const colar = (e: React.ClipboardEvent) => {
    const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (imgs.length) { e.preventDefault(); void deArquivos(imgs); return; }
    const html = e.clipboardData.getData("text/html");
    const texto = e.clipboardData.getData("text/plain").trim();
    const soEndereco = /^https?:\/\/\S+\.(png|jpe?g|gif|webp)(\?\S*)?$/i.test(texto);
    // Só troca o colar normal quando o que veio é uma imagem (sem texto junto) ou o endereço de uma imagem.
    // O colar veio sem nada que o navegador entenda (acontece com imagem copiada em alguns apps): pede ao sistema.
    if (!e.clipboardData.types.length || (!texto && !html)) {
      e.preventDefault();
      void comImagens(async () => {
        const b = await imagemCopiada();
        return b.length ? [await guardarImagem(b, "image/png")] : [];
      });
      return;
    }
    if ((/<img/i.test(html) && (!texto || soEndereco)) || soEndereco) {
      e.preventDefault();
      void comImagens(async () => {
        const img = await imagemDoHtmlColado(/<img/i.test(html) ? html : `<img src="${texto}">`);
        return img ? [await guardarImagem(img.bytes, img.mime)] : [];
      });
      return;
    }
    // Texto colado de outro app entra sem as cores e fontes de lá.
    if (!modoHtml) { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); }
  };
  const soltar = (e: React.DragEvent) => { const fs = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/")); if (fs.length) { e.preventDefault(); void deArquivos(fs); } };
  const escolher = () => comImagens(async () => {
    const r = await open({ multiple: true, filters: [{ name: "Imagens", extensions: Object.keys(TIPO_POR_EXT) }] });
    const caminhos = r ? (Array.isArray(r) ? r : [r]) : [];
    const tags = [];
    for (const c of caminhos) tags.push(await guardarImagem(await readFile(c), TIPO_POR_EXT[c.split(".").pop()!.toLowerCase()] ?? "image/png"));
    return tags;
  });
  const teclas = (e: React.KeyboardEvent) => {
    // Enter quebra a linha (<br>), como no Anki, em vez de criar parágrafos.
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); comando(() => document.execCommand("insertLineBreak")); return; }
    if (!(e.metaKey || e.ctrlKey)) return;
    const k = e.key.toLowerCase();
    if (k === "b" || k === "i" || k === "u") { e.preventDefault(); comando(() => document.execCommand(k === "b" ? "bold" : k === "i" ? "italic" : "underline")); }
    else if (k === "h" && e.shiftKey) { e.preventDefault(); grifar(); }
  };
  const botaoFormato = (rotulo: React.ReactNode, titulo: string, fn: () => void) => (
    <button type="button" title={titulo} disabled={modoHtml} onMouseDown={(e) => e.preventDefault()} onClick={fn}
      className="flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs text-tinta-2 hover:bg-realce disabled:opacity-40">{rotulo}</button>
  );
  const alto = `${linhas * 1.6 + 1.5}rem`;
  return (
    <div>
      <div className="rounded-lg border border-borda-campo bg-superficie focus-within:border-tinta">
        <div className="flex items-center gap-0.5 border-b border-linha-suave px-1.5 py-1">
          {botaoFormato(<b>B</b>, "Negrito (Cmd+B)", () => comando(() => document.execCommand("bold")))}
          {botaoFormato(<i>I</i>, "Itálico (Cmd+I)", () => comando(() => document.execCommand("italic")))}
          {botaoFormato(<u>U</u>, "Sublinhado (Cmd+U)", () => comando(() => document.execCommand("underline")))}
          {botaoFormato(<mark className="rounded-sm bg-acento/25 px-1 text-tinta">Grifo</mark>, "Grifar o trecho (Cmd+Shift+H); de novo tira o grifo", grifar)}
          <div className="flex-1" />
          <button type="button" onClick={() => void escolher()} disabled={ocupado} title="Também dá para colar (Cmd+V) ou arrastar uma imagem"
            className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-tinta-2 hover:bg-realce disabled:opacity-50">
            <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="1.5" /><path d="M21 16l-5-5-8 8" /></svg>
            {ocupado ? "Guardando…" : "Imagem"}
          </button>
          <button type="button" onClick={() => { ultimo.current = null; setModoHtml(!modoHtml); }} title={modoHtml ? "Voltar ao texto formatado" : "Ver e editar o HTML do campo"}
            className={`flex h-7 items-center rounded-md px-2 font-mono text-xs hover:bg-realce ${modoHtml ? "bg-realce text-tinta" : "text-apagado"}`}>HTML</button>
        </div>
        {modoHtml ? (
          <textarea ref={ref} value={valor} onChange={(e) => aoMudar(e.target.value)} rows={linhas} placeholder={placeholder} onPaste={colar}
            onDragOver={(e) => e.preventDefault()} onDrop={soltar}
            className="block w-full rounded-b-lg bg-transparent p-3 font-mono text-xs outline-none" />
        ) : (
          <div ref={rico} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={placeholder} data-placeholder={placeholder}
            onInput={mudouRico} onPaste={colar} onKeyDown={teclas} onKeyUp={guardarSelecao} onMouseUp={guardarSelecao} onBlur={guardarSelecao}
            onDragOver={(e) => e.preventDefault()} onDrop={soltar} style={{ minHeight: alto }}
            className="editor-card max-h-[28rem] overflow-y-auto p-3 text-sm leading-relaxed outline-none" />
        )}
      </div>
      {erro && <p className="mt-1 text-xs text-acento-texto">{erro}</p>}
      {modoHtml && /<img/i.test(valor) && <HtmlCard html={valor} className="mt-2 rounded-lg border border-linha-suave bg-fundo/40 p-3 text-sm" />}
    </div>
  );
}

export function NovoCard({ baralhoInicial, aoVoltar }: { baralhoInicial: number | null; aoVoltar: () => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [baralhos, setBaralhos] = useState<Baralho[]>([]);
  const [baralho, setBaralho] = useState<string>(baralhoInicial ? String(baralhoInicial) : "");
  const [novoBaralho, setNovoBaralho] = useState("");
  const [frente, setFrente] = useState("");
  const [verso, setVerso] = useState("");
  const [criados, setCriados] = useState(0);
  const escopo = useEscopoBaralhos();
  const listar = useCallback(async () => {
    const ids = await escopo.ids();
    return (await fc.listarBaralhos(db)).filter((b) => !ids || ids.has(b.id) || b.id === baralhoInicial);
  }, [db, escopo.ids, baralhoInicial]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void listar().then((bs) => { setBaralhos(bs); if (!baralhoInicial && bs[0]) setBaralho(String(bs[0].id)); }); }, [listar, baralhoInicial]);
  const lacunas = numerosDasLacunas(frente);

  const salvar = () => rodar(async () => {
    const id = baralho === "novo" || !baralho ? await fc.criarBaralho(db, escopo.nomeNovo(novoBaralho)) : Number(baralho);
    const ids = await fc.criarCards(db, id, { frente, verso });
    setCriados((n) => n + ids.length); setFrente(""); setVerso("");
    if (baralho === "novo" || !baralho) { setBaralho(String(id)); setBaralhos(await listar()); }
  });

  return (
    <div className="mx-auto max-w-3xl p-8">
      <div className="mb-4"><Botao variante="fantasma" onClick={aoVoltar}>← Voltar</Botao></div>
      <h1 className="mb-5 text-[32px] font-semibold leading-tight tracking-tight">Novo card</h1>
      <div className="space-y-4 rounded-xl border border-linha bg-superficie p-5">
        <div className="flex items-center gap-2">
          <span className="lbl">Baralho</span>
          <Selecao value={baralho || "novo"} onChange={(e) => setBaralho(e.target.value)}>
            {baralhos.map((b) => <option key={b.id} value={b.id}>{nomeDoBaralho(b.nome)}</option>)}
            <option value="novo">Novo baralho…</option>
          </Selecao>
          {(baralho === "novo" || !baralho) && <Campo placeholder="Nome do baralho" value={novoBaralho} onChange={(e) => setNovoBaralho(e.target.value)} />}
        </div>
        <AreaTexto valor={frente} aoMudar={setFrente} linhas={4} placeholder={"Frente. Para lacuna, marque o trecho: O {{c1::sulfato de magnésio}} previne convulsão."} />
        <AreaTexto valor={verso} aoMudar={setVerso} placeholder={lacunas.length ? "Extra (opcional): explicação ou fonte" : "Verso"} />
        <p className="text-xs text-apagado">
          Para pôr imagem: botão Imagem, Cmd+V com uma imagem copiada (do Google também) ou arraste o arquivo para o campo.{" "}
          {lacunas.length ? `Card de lacuna: vira ${lacunas.length} ${lacunas.length === 1 ? "card" : "cards"} (c${lacunas.join(", c")}).` : "Card básico. Use {{c1::…}}, {{c2::…}} para lacunas. Selecione um trecho para negrito, itálico ou grifo."}
        </p>
        <Erro mensagem={erro} />
        <div className="flex items-center gap-3">
          <Botao variante="acento" disabled={!frente.trim()} onClick={salvar}>Adicionar</Botao>
          {criados > 0 && <span className="text-sm text-acerto">{criados} {criados === 1 ? "card criado" : "cards criados"}.</span>}
        </div>
      </div>
    </div>
  );
}
