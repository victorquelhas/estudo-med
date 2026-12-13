import { useCallback, useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { abrirLink, lerTextoUrl, reiniciarApp } from "../db/tauri";
import { API_ULTIMA_VERSAO, PAGINA_VERSOES, lerUltimaRelease, versaoMaior } from "../atualizacao/versao";
import { Botao } from "./ui";
import { useBanco } from "../contexto";
import * as repo from "../db/repo";

/**
 * Atualização do próprio app pelas versões publicadas no GitHub (Releases).
 * Caminho normal: o plugin de atualização do Tauri baixa, confere a assinatura e instala.
 * Se a versão nova não trouxer o arquivo de atualização automática (ou o plugin falhar),
 * o app ainda avisa e oferece o link para baixar o instalador na página do GitHub.
 */
type Fase = "parado" | "checando" | "atual" | "nova" | "baixando" | "pronto" | "erro";
interface Achado { versao: string; update: Update | null; pagina: string }

function useAtualizacaoApp() {
  const [fase, setFase] = useState<Fase>("parado");
  const [atual, setAtual] = useState<string | null>(null);
  const [achado, setAchado] = useState<Achado | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => { void getVersion().then(setAtual).catch(() => undefined); }, []);

  const checar = useCallback(async () => {
    setFase("checando"); setErro(null);
    try {
      const u = await check({ timeout: 20000 });
      if (u) { setAchado({ versao: u.version, update: u, pagina: PAGINA_VERSOES }); setFase("nova"); return; }
      setFase("atual");
    } catch {
      // Sem atualização automática para esta versão: confere a última versão pela API do GitHub.
      try {
        const r = lerUltimaRelease(await lerTextoUrl(API_ULTIMA_VERSAO));
        const minha = await getVersion();
        if (r && versaoMaior(r.versao, minha)) { setAchado({ versao: r.versao, update: null, pagina: r.pagina }); setFase("nova"); }
        else setFase("atual");
      } catch (e) {
        setErro(e instanceof Error ? e.message : String(e)); setFase("erro");
      }
    }
  }, []);

  const instalar = useCallback(async () => {
    if (!achado?.update) { if (achado) void abrirLink(achado.pagina); return; }
    setFase("baixando"); setProgresso(0); setErro(null);
    let total = 0, chegou = 0;
    try {
      await achado.update.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? 0;
        else if (ev.event === "Progress") { chegou += ev.data.chunkLength; if (total) setProgresso(Math.min(100, Math.round((chegou / total) * 100))); }
      });
      setFase("pronto");
    } catch (e) {
      setErro(`Não consegui instalar sozinho (${e instanceof Error ? e.message : String(e)}). Baixe o instalador na página do GitHub.`);
      setAchado({ ...achado, update: null });
      setFase("erro");
    }
  }, [achado]);

  return { fase, atual, achado, progresso, erro, checar, instalar };
}

function Andamento({ fase, progresso }: { fase: Fase; progresso: number | null }) {
  if (fase !== "baixando") return null;
  return <p className="num text-sm text-tinta-2" aria-live="polite">Baixando a versão nova… {progresso ? `${progresso}%` : ""}</p>;
}

/** Aviso ao abrir o app: "Há uma nova versão do Estudo Med". */
export function AvisoAppNovo() {
  const at = useAtualizacaoApp();
  const [fechado, setFechado] = useState(false);
  const { checar } = at;
  const db = useBanco();
  // Espera um pouco para não disputar a abertura com o banco. Só se a opção estiver ligada em Ajustes.
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => void repo.obterAjustes(db).then((a) => { if (vivo && a.atualizarAppSozinho) void checar(); }), 4000);
    return () => { vivo = false; clearTimeout(t); };
  }, [checar, db]);
  const visivel = ["nova", "baixando", "pronto"].includes(at.fase) || (at.fase === "erro" && at.achado);
  if (fechado || !visivel || !at.achado) return null;
  const auto = !!at.achado.update;
  return (
    <div className="fixed right-5 top-5 z-40 w-[380px] rounded-2xl border border-linha bg-superficie p-5 shadow-2xl" role="alertdialog" aria-labelledby="aviso-app-titulo">
      <p id="aviso-app-titulo" className="font-semibold">{at.fase === "pronto" ? "Versão nova instalada" : `Há uma nova versão do Estudo Med (${at.achado.versao})`}</p>
      {at.fase === "nova" && (
        <p className="mt-1 text-sm text-apagado">
          {at.atual ? `A sua é a ${at.atual}. ` : ""}
          {auto ? "O app baixa, instala e reinicia. Seus dados, cards e o banco de questões continuam como estão."
            : "Esta versão precisa ser baixada pelo GitHub: abra o instalador e substitua o app. Seus dados continuam como estão."}
        </p>
      )}
      {at.fase === "pronto" && <p className="mt-1 text-sm text-apagado">Reinicie para usar a versão {at.achado.versao}.</p>}
      <div className="mt-2"><Andamento fase={at.fase} progresso={at.progresso} /></div>
      {at.erro && <p className="mt-2 text-sm text-acento-texto">{at.erro}</p>}
      <div className="mt-4 flex justify-end gap-2">
        {at.fase === "pronto"
          ? <><Botao variante="fantasma" onClick={() => setFechado(true)}>Depois</Botao><Botao onClick={() => void reiniciarApp()}>Reiniciar agora</Botao></>
          : <>
            <Botao variante="fantasma" disabled={at.fase === "baixando"} onClick={() => setFechado(true)}>Agora não</Botao>
            <Botao disabled={at.fase === "baixando"} onClick={() => void at.instalar()}>{auto ? "Atualizar" : "Abrir página de download"}</Botao>
          </>}
      </div>
    </div>
  );
}

/** Seção de Ajustes: versão instalada e botão de procurar versão nova do app. */
export function SecaoAtualizacaoApp() {
  const at = useAtualizacaoApp();
  const db = useBanco();
  const [ligado, setLigado] = useState<boolean | null>(null);
  useEffect(() => { void repo.obterAjustes(db).then((a) => setLigado(a.atualizarAppSozinho)); }, [db]);
  return (
    <section className="mt-5 rounded-xl border border-linha bg-superficie p-5">
      <h2 className="lbl">Atualizações do app</h2>
      <p className="mt-2 text-sm text-apagado">
        As versões novas saem no GitHub. Ao instalar uma, seus dados ficam onde estão.
      </p>
      {ligado !== null && (
        <label className="mt-3 flex cursor-pointer gap-3 rounded-lg px-2 py-2.5 hover:bg-realce">
          <input type="checkbox" className="mt-1 accent-tinta" checked={ligado}
            onChange={async (e) => setLigado((await repo.salvarAjustes(db, { atualizarAppSozinho: e.target.checked })).atualizarAppSozinho)} />
          <span><span className="block font-medium">Atualizações automáticas</span>
            <span className="text-sm text-apagado">Ligado, o app procura versão nova sempre que abre e oferece instalar. Desligado, só quando você clicar em "Procurar atualização".</span></span>
        </label>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Botao variante="secundario" disabled={at.fase === "checando" || at.fase === "baixando"} onClick={() => void at.checar()}>
          {at.fase === "checando" ? "Procurando…" : "Procurar atualização"}
        </Botao>
        {at.fase === "nova" && at.achado && <Botao onClick={() => void at.instalar()}>{at.achado.update ? `Instalar a versão ${at.achado.versao}` : `Baixar a versão ${at.achado.versao}`}</Botao>}
        {at.fase === "erro" && at.achado && <Botao variante="secundario" onClick={() => void abrirLink(at.achado!.pagina)}>Abrir página de download</Botao>}
        {at.fase === "pronto" && <Botao onClick={() => void reiniciarApp()}>Reiniciar agora</Botao>}
        <span className="text-sm text-apagado">
          {at.fase === "atual" ? `Você já tem a versão mais nova (${at.atual ?? "?"}).` : `Versão instalada: ${at.atual ?? "…"}`}
        </span>
      </div>
      <div className="mt-2"><Andamento fase={at.fase} progresso={at.progresso} /></div>
      {at.erro && <p className="mt-2 text-sm text-acento-texto">{at.erro}</p>}
    </section>
  );
}
