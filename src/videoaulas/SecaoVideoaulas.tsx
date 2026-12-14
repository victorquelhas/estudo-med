import { useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useAcao, useBanco, useBancoQuestoes } from "../contexto";
import * as repo from "../db/repo";
import * as va from "../db/videoaulas";
import { lerTextoUrl, salvarArquivo } from "../db/tauri";
import { Botao, Erro } from "../components/ui";
import { caminhosComAula, carregarCatalogo, useCatalogo } from "./catalogo";
import { arquivoDeOpinioes, naPasta } from "./exportar";
import { abrirAulas } from "./JanelaAula";

const dataBr = (iso: string) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a}`; };

/** Ajustes › Videoaulas: versão do catálogo, aulas escondidas e o arquivo de opiniões para a revisão mensal. */
export function SecaoVideoaulas() {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const catalogo = useCatalogo();
  const { erro, rodar } = useAcao();
  const [pasta, setPasta] = useState("");
  const [ocultas, setOcultas] = useState<va.Oculta[]>([]);
  const [nOpinioes, setNOpinioes] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = async () => {
    setOcultas(await va.ocultas(db));
    setNOpinioes((await va.opinioes(db)).length);
  };
  useEffect(() => { void repo.obterAjustes(db).then((a) => setPasta(a.videoaulasPasta)); void carregar(); }, [db]); // eslint-disable-line react-hooks/exhaustive-deps

  const titulo = (id: string) => catalogo.aulas.find((a) => a.id === id);
  const nTemas = caminhosComAula(catalogo).length;

  return (
    <section className="mt-5 rounded-xl border border-linha bg-superficie p-5">
      <p className="lbl mb-3">Videoaulas</p>
      <div className="flex flex-wrap items-center gap-3 px-2 text-sm">
        <span className="flex-1">
          <span className="block font-medium">Catálogo de {dataBr(catalogo.versao)}</span>
          <span className="text-apagado">{catalogo.aulas.length} aulas gratuitas em {nTemas} temas. O app procura um catálogo novo uma vez por dia; a revisão é mensal.</span>
        </span>
        <Botao variante="secundario" onClick={() => rodar(async () => {
          const r = await carregarCatalogo(db, lerTextoUrl, { forcar: true });
          setAviso(r.mudou ? `Catálogo atualizado para ${dataBr(r.versao)}.` : "Você já tem o catálogo mais novo.");
        })}>Procurar atualização</Botao>
      </div>

      <div className="mt-4 border-t border-linha-suave px-2 pt-4 text-sm">
        <span className="block font-medium">Suas opiniões para a revisão mensal</span>
        <span className="text-apagado">
          {nOpinioes ? `${nOpinioes} ${nOpinioes === 1 ? "opinião dada" : "opiniões dadas"}. ` : "Nenhuma opinião ainda. "}
          A cada mês, a revisão lê este arquivo e só troca uma aula quando acha outra melhor para o tema.
        </span>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Botao variante="secundario" onClick={() => rodar(async () => {
            const destino = await save({ defaultPath: va.NOME_ARQUIVO_OPINIOES, filters: [{ name: "JSON", extensions: ["json"] }] });
            if (!destino) return;
            await salvarArquivo(destino, await arquivoDeOpinioes(db, banco));
            setAviso("Arquivo salvo.");
          })}>Exportar opiniões</Botao>
          <Botao variante="secundario" onClick={() => rodar(async () => {
            const p = await open({ directory: true, multiple: false });
            if (typeof p !== "string") return;
            const a = await repo.salvarAjustes(db, { videoaulasPasta: p });
            setPasta(a.videoaulasPasta);
            await salvarArquivo(naPasta(p), await arquivoDeOpinioes(db, banco));
            setAviso("Pronto: o arquivo fica nessa pasta e se atualiza a cada opinião.");
          })}>{pasta ? "Trocar pasta" : "Salvar sozinho numa pasta…"}</Botao>
          {pasta && <Botao variante="fantasma" onClick={() => rodar(async () => setPasta((await repo.salvarAjustes(db, { videoaulasPasta: "" })).videoaulasPasta))}>Parar de salvar</Botao>}
        </div>
        {pasta && <p className="mt-2 break-all text-xs text-apagado">Salvando em {naPasta(pasta)}</p>}
      </div>

      <div className="mt-4 border-t border-linha-suave px-2 pt-4 text-sm">
        <span className="block font-medium">Aulas que você marcou como ruins</span>
        {!ocultas.length ? <span className="text-apagado">Nenhuma. Quando marcar, ela some da lista do tema e aparece aqui.</span> : (
          <ul className="mt-2 divide-y divide-linha-suave">
            {ocultas.map((o) => {
              const a = titulo(o.video_id);
              return (
                <li key={o.video_id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{a?.titulo ?? "Aula que saiu do catálogo"}</span>
                    <span className="text-xs text-apagado">{[a?.canal, o.motivo, dataBr(o.ocultada_em)].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Botao variante="fantasma" onClick={() => rodar(async () => { await va.restaurar(db, o.video_id); await carregar(); if (a) abrirAulas({ caminho: a.temas[0], videoId: a.id }); })}>Trazer de volta</Botao>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {aviso && <p className="mt-3 px-2 text-sm text-acerto" aria-live="polite">{aviso}</p>}
      <div className="mt-2"><Erro mensagem={erro} /></div>
    </section>
  );
}
