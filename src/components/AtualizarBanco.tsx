import { useCallback, useEffect, useState } from "react";
import { useBanco, useBancoQuestoes } from "../contexto";
import * as repo from "../db/repo";
import { bancoBaixadoAteAgora, bancoInstalado, baixarBanco, carregarSqlJs, lerTextoUrl, reiniciarApp, trocarBancoPorArquivo } from "../db/tauri";
import { aplicarApendice, apendicesDoBanco, guardarApendice, lerApendice, reaplicarApendices, removerApendice } from "../questoes/apendice";
import { readFile } from "../importar/arquivo";
import { open } from "@tauri-apps/plugin-dialog";
import { ehMaisNova, lerVersao, linkDireto } from "../questoes/atualizar";
import { Botao, Campo } from "./ui";

type Fase = "parado" | "checando" | "atual" | "nova" | "baixando" | "pronto" | "erro";
const mb = (n: number) => `${(n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} MB`;

/** Procura versão nova do banco de questões no link configurado e baixa quando pedido. */
function useAtualizacao() {
  const db = useBanco();
  const [fase, setFase] = useState<Fase>("parado");
  const [remota, setRemota] = useState<string | null>(null);
  const [instalada, setInstalada] = useState<string | null>(null);
  const [baixado, setBaixado] = useState(0);
  const [erro, setErro] = useState<string | null>(null);

  const checar = useCallback(async () => {
    const a = await repo.obterAjustes(db);
    setInstalada(a.bancoVersao);
    if (!a.bancoLinkVersao || !a.bancoLinkArquivo) { setFase("parado"); return null; }
    setFase("checando"); setErro(null);
    try {
      const v = lerVersao(await lerTextoUrl(linkDireto(a.bancoLinkVersao)));
      if (!v) throw new Error("O link da versão não devolveu um texto curto como 2026-12-09. Confira se o arquivo está compartilhado com \"qualquer pessoa com o link\".");
      setRemota(v);
      const nova = !(await bancoInstalado()) || ehMaisNova(v, a.bancoVersao);
      setFase(nova ? "nova" : "atual");
      return nova;
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e)); setFase("erro");
      return null;
    }
  }, [db]);

  const baixar = useCallback(async () => {
    const a = await repo.obterAjustes(db);
    setFase("baixando"); setBaixado(0); setErro(null);
    const t = setInterval(() => void bancoBaixadoAteAgora().then(setBaixado), 700);
    try {
      const n = await baixarBanco(linkDireto(a.bancoLinkArquivo));
      setBaixado(n);
      await repo.salvarAjustes(db, { bancoVersao: remota });
      setFase("pronto");
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e)); setFase("erro");
    } finally { clearInterval(t); }
  }, [db, remota]);

  const doArquivo = useCallback(async () => {
    const arq = await open({ multiple: false, directory: false, filters: [{ name: "Banco de questões", extensions: ["sqlite", "db"] }] });
    if (!arq) return;
    setFase("baixando"); setBaixado(0); setErro(null);
    try {
      setBaixado(await trocarBancoPorArquivo(arq));
      await repo.salvarAjustes(db, { bancoVersao: null });
      setFase("pronto");
    } catch (e) { setErro(e instanceof Error ? e.message : String(e)); setFase("erro"); }
  }, [db]);

  return { fase, remota, instalada, baixado, erro, checar, baixar, doArquivo, setFase };
}

function Andamento({ fase, baixado }: { fase: Fase; baixado: number }) {
  if (fase === "baixando") return <p className="num text-sm text-tinta-2" aria-live="polite">Baixando… {baixado ? mb(baixado) : ""} <span className="text-apagado">(o banco tem cerca de 200 MB)</span></p>;
  if (fase === "pronto") return <p className="text-sm text-tinta-2" aria-live="polite">Banco novo baixado ({mb(baixado)}). Ele entra no lugar do atual quando o app reinicia.</p>;
  return null;
}

/** Aviso ao abrir o app: "Há uma nova versão do banco de questões: deseja atualizar?" */
export function AvisoBancoNovo() {
  const at = useAtualizacao();
  const [fechado, setFechado] = useState(false);
  const { checar } = at;
  useEffect(() => { const t = setTimeout(() => void checar(), 1500); return () => clearTimeout(t); }, [checar]);
  if (fechado || !["nova", "baixando", "pronto"].includes(at.fase) && !(at.fase === "erro" && at.remota)) return null;
  return (
    <div className="fixed bottom-5 right-5 z-40 w-[380px] rounded-2xl border border-linha bg-superficie p-5 shadow-2xl" role="alertdialog" aria-labelledby="aviso-banco-titulo">
      <p id="aviso-banco-titulo" className="font-semibold">{at.fase === "pronto" ? "Banco de questões atualizado" : "Há uma nova versão do banco de questões: deseja atualizar?"}</p>
      {at.fase === "nova" && <p className="mt-1 text-sm text-apagado">Versão {at.remota}{at.instalada ? `; a sua é ${at.instalada}` : ""}. Suas respostas, cards e escolhas continuam como estão.</p>}
      <div className="mt-2"><Andamento fase={at.fase} baixado={at.baixado} /></div>
      {at.erro && <p className="mt-2 text-sm text-acento-texto">{at.erro}</p>}
      <div className="mt-4 flex justify-end gap-2">
        {at.fase === "pronto"
          ? <><Botao variante="fantasma" onClick={() => setFechado(true)}>Depois</Botao><Botao onClick={() => void reiniciarApp()}>Reiniciar agora</Botao></>
          : <><Botao variante="fantasma" disabled={at.fase === "baixando"} onClick={() => setFechado(true)}>Agora não</Botao><Botao disabled={at.fase === "baixando"} onClick={() => void at.baixar()}>{at.fase === "erro" ? "Tentar de novo" : "Atualizar"}</Botao></>}
      </div>
    </div>
  );
}

/** Seção de Ajustes: links do banco na internet, versão instalada e botão de procurar atualização. */
/** Tudo do banco de questões num lugar: instalar ou trocar, atualizar pela internet, importar as suas e apêndices. */
export function SecaoBanco({ aoImportar }: { aoImportar?: () => void }) {
  const db = useBanco();
  const at = useAtualizacao();
  const [a, setA] = useState<repo.Ajustes | null>(null);
  useEffect(() => { void repo.obterAjustes(db).then(setA); }, [db, at.fase]);
  if (!a) return null;
  const salvar = async (m: Partial<repo.Ajustes>) => { setA(await repo.salvarAjustes(db, m)); at.setFase("parado"); };
  return (
    <section className="mt-5 rounded-xl border border-linha bg-superficie p-5">
      <h2 className="lbl">Banco de questões</h2>
      <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-lateral px-4 py-3">
        <span className="flex-1 text-sm">Suas questões: arraste um PDF, cole o texto ou preencha um formulário. Entram no banco marcadas como suas.</span>
        <Botao variante="secundario" disabled={!aoImportar} title={aoImportar ? undefined : "Instale o banco de questões primeiro"} onClick={aoImportar}>Importar questões…</Botao>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-lateral px-4 py-3">
        <span className="flex-1 text-sm">Tem o <span className="font-medium">questoes.sqlite</span> no computador? Escolha o arquivo e ele entra no lugar do atual quando o app reiniciar.</span>
        <Botao variante="secundario" disabled={at.fase === "baixando"} onClick={() => void at.doArquivo()}>Escolher arquivo do computador…</Botao>
      </div>
      <p className="mt-4 text-sm text-apagado">
        Ou atualize pela internet: cole o link do <span className="text-tinta">questoes.sqlite</span> e o de um arquivo de texto com a versão (ex.: 2026-12-09), do Google Drive ou do GitHub.
        Ao abrir, o app confere a versão e pergunta se você quer atualizar. No Drive, use "Gerenciar versões" para trocar o arquivo sem mudar o link.
      </p>
      <label className="mt-3 block text-sm">Link do banco
        <Campo className="mt-1 w-full" defaultValue={a.bancoLinkArquivo} placeholder="https://drive.google.com/file/d/…" onBlur={(e) => void salvar({ bancoLinkArquivo: e.target.value.trim() })} />
      </label>
      <label className="mt-3 block text-sm">Link da versão
        <Campo className="mt-1 w-full" defaultValue={a.bancoLinkVersao} placeholder="https://drive.google.com/file/d/…" onBlur={(e) => void salvar({ bancoLinkVersao: e.target.value.trim() })} />
      </label>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Botao variante="secundario" disabled={!a.bancoLinkArquivo || !a.bancoLinkVersao || at.fase === "checando" || at.fase === "baixando"} onClick={() => void at.checar()}>
          {at.fase === "checando" ? "Procurando…" : "Procurar atualização"}
        </Botao>
        {at.fase === "nova" && <Botao onClick={() => void at.baixar()}>Baixar a versão {at.remota}</Botao>}
        {at.fase === "pronto" && <Botao onClick={() => void reiniciarApp()}>Reiniciar agora</Botao>}
        <span className="text-sm text-apagado">
          {at.fase === "atual" ? `Você já tem a versão mais nova (${at.remota}).` : `Versão instalada: ${a.bancoVersao ?? "não informada (instalada por arquivo)"}`}
        </span>
      </div>
      <div className="mt-2"><Andamento fase={at.fase} baixado={at.baixado} /></div>
      {at.erro && <p className="mt-2 text-sm text-acento-texto">{at.erro}</p>}
      <Apendices />
    </section>
  );
}

/** Questões extras que se somam ao banco instalado (ex.: inéditas geradas por IA), sem trocá-lo. */
function Apendices() {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const [lista, setLista] = useState<Awaited<ReturnType<typeof apendicesDoBanco>>>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(async () => { if (banco) setLista(await apendicesDoBanco(banco)); }, [banco]);
  useEffect(() => { void carregar(); }, [carregar]);
  const [removendo, setRemovendo] = useState<string | null>(null);
  const remover = async (nome: string) => {
    if (!banco) return;
    setOcupado(true); setMsg(null);
    try {
      const n = await removerApendice(db, banco, nome);
      setMsg(`"${nome}" removido: ${n} ${n === 1 ? "questão saiu" : "questões saíram"} do banco.`);
      setRemovendo(null);
      await carregar();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally { setOcupado(false); }
  };
  const adicionar = async () => {
    if (!banco) return;
    const caminho = await open({ multiple: false, filters: [{ name: "Apêndice do banco", extensions: ["sqlite", "db"] }] });
    if (!caminho) return;
    setOcupado(true); setMsg(null);
    try {
      const SQL = await carregarSqlJs();
      const a = lerApendice(new SQL.Database(await readFile(caminho)));
      const r = await aplicarApendice(banco, a);
      await guardarApendice(db, a);
      setMsg(`"${a.nome}": ${r.novas} ${r.novas === 1 ? "questão nova" : "questões novas"}${r.jaExistiam ? `, ${r.jaExistiam} já estavam no banco` : ""}.`);
      await carregar();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally { setOcupado(false); }
  };
  return (
    <div className="mt-5 border-t border-linha-suave pt-4">
      <h3 className="text-sm font-semibold">Questões extras (apêndices)</h3>
      <p className="mt-1 text-sm text-apagado">
        Um apêndice é um arquivo pequeno com questões novas, como as inéditas geradas por IA. Ele se soma ao banco atual: nada é apagado,
        e seu histórico, seus cards e as questões que você importou continuam. Se o banco for atualizado depois, o app soma os apêndices de novo sozinho.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Botao variante="secundario" disabled={!banco || ocupado} onClick={() => void adicionar()}>{ocupado ? "Somando…" : "Adicionar apêndice…"}</Botao>
        {msg && <span className="text-sm text-apagado">{msg}</span>}
      </div>
      {lista.length > 0 && (
        <ul className="mt-3 divide-y divide-linha-suave rounded-lg border border-linha text-sm">
          {lista.map((x) => (
            <li key={`${x.nome}-${x.versao}`} className="px-3 py-2">
              <div className="flex items-center gap-3">
                <span className="font-medium">{x.nome}</span>
                <span className="text-apagado">versão {x.versao} · {x.questoes} questões</span>
                <span className="min-w-0 flex-1 truncate text-xs text-apagado">{x.descricao}</span>
                <button className="text-xs text-apagado hover:text-acento-texto hover:underline" onClick={() => setRemovendo(removendo === x.nome ? null : x.nome)}>Remover</button>
              </div>
              {removendo === x.nome && (
                <div className="mt-2 flex items-center gap-3 rounded-lg bg-acento/10 px-3 py-2">
                  <span className="flex-1 text-acento-texto">Tirar do banco as questões de <b>{x.nome}</b>? Seu histórico de respostas continua. Para usar de novo, é só adicionar o arquivo outra vez.</span>
                  <Botao variante="perigo" disabled={ocupado} onClick={() => void remover(x.nome)}>Remover</Botao>
                  <Botao variante="fantasma" onClick={() => setRemovendo(null)}>Cancelar</Botao>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Na abertura, soma de novo os apêndices guardados que o banco (recém-atualizado) ainda não tem. */
export function ReaplicarApendices() {
  const db = useBanco();
  const banco = useBancoQuestoes();
  useEffect(() => { if (banco) void reaplicarApendices(db, banco).catch(() => undefined); }, [db, banco]);
  return null;
}
