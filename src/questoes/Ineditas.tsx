import { useEffect, useState } from "react";
import type { Db } from "../db/tipos";
import * as bq from "../db/questoes";
import { useBanco } from "../contexto";
import { Botao, Campo, Selecao } from "../components/ui";
import { Figuras, useFiguras } from "./Figuras";
import { abrirLink } from "../db/tauri";

/** Selo que substitui banca e ano numa questão inédita gerada por IA. */
export function SeloInedita({ pequeno = false }: { pequeno?: boolean }) {
  return (
    <span title="Questão nova, escrita por IA a partir de questões reais e conferida por um segundo revisor. Não conta nas estatísticas por banca."
      className={`rounded-full bg-acento/15 font-semibold text-acento-texto ${pequeno ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm"}`}>Inédita (IA)</span>
  );
}

/** Comentário/explicação guardado no banco. */
export function Comentarios({ textos }: { textos?: bq.Comentario[] }) {
  if (!textos?.length) return null;
  return (
    <div className="mt-4 rounded-lg bg-lateral px-4 py-3 text-sm leading-relaxed">
      <p className="lbl mb-1">Comentário</p>
      {textos.map((c, i) => (
        <div key={i} className={i > 0 ? "mt-3" : ""}>
          <p className="whitespace-pre-line">{c.texto}</p>
          {c.fonte && <Fonte {...c.fonte} />}
        </div>
      ))}
    </div>
  );
}

function Fonte({ titulo, url, consultada }: NonNullable<bq.Comentario["fonte"]>) {
  return (
    <p className="mt-1.5 text-xs text-apagado">
      <span className="font-medium text-tinta-2">Fonte: </span>
      {url
        ? <button className="text-left underline decoration-dotted underline-offset-2 hover:text-tinta" title={url} onClick={() => void abrirLink(url)}>{titulo} ↗</button>
        : titulo}
      {!consultada && <span title="A IA citou esta fonte, mas não conseguiu abrir o documento para conferir."> · não conferida</span>}
    </p>
  );
}

/** "Baseada em…": as questões reais de onde a inédita saiu, cada uma abre numa janela. */
export function BaseadaEm({ banco, questaoId }: { banco: Db; questaoId: number }) {
  const [sementes, setSementes] = useState<Awaited<ReturnType<typeof bq.sementesDaQuestao>> | null>(null);
  const [aberta, setAberta] = useState<number | null>(null);
  useEffect(() => { void bq.sementesDaQuestao(banco, questaoId).then(setSementes); }, [banco, questaoId]);
  if (!sementes?.length) return null;
  return (
    <div className="mt-3 text-xs text-apagado">
      <span className="font-medium text-tinta-2">Baseada em: </span>
      {sementes.map((s, i) => (
        <span key={s.id}>
          {i > 0 && ", "}
          <button className="underline decoration-dotted underline-offset-2 hover:text-tinta" title={s.inicio} onClick={() => setAberta(s.id)}>
            {s.banca ?? "questão"}{s.ano ? ` ${s.ano}` : ""}
          </button>
        </span>
      ))}
      {aberta !== null && <PreviaQuestao banco={banco} id={aberta} aoFechar={() => setAberta(null)} />}
    </div>
  );
}

/** Uma questão real, só para ler, com o gabarito. */
function PreviaQuestao({ banco, id, aoFechar }: { banco: Db; id: number; aoFechar: () => void }) {
  const [q, setQ] = useState<bq.Questao | null>(null);
  const figuras = useFiguras(banco, id);
  useEffect(() => { void bq.obterQuestao(banco, id).then(setQ); }, [banco, id]);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === "Escape") aoFechar(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [aoFechar]);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-6 text-sm text-tinta" onClick={aoFechar}>
      <div role="dialog" aria-modal="true" aria-label="Questão real" className="max-h-full w-full max-w-2xl overflow-y-auto rounded-2xl border border-linha bg-superficie p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        {!q ? <p className="text-apagado">Carregando…</p> : <>
          <div className="mb-3 flex items-center gap-2">
            <span className="rounded-full bg-tinta px-3 py-1 text-sm font-semibold text-superficie">{q.banca ?? "Banca não informada"}{q.ano ? ` · ${q.ano}` : ""}</span>
            {q.topicos.map((t) => <span key={t} className="text-xs text-apagado">{t}</span>)}
            <span className="flex-1" />
            <Botao variante="fantasma" onClick={aoFechar}>Fechar</Botao>
          </div>
          <p className="whitespace-pre-line leading-relaxed">{q.enunciado}</p>
          <Figuras figuras={figuras} />
          <ol className="mt-4 space-y-1.5">
            {q.alternativas.map((a) => (
              <li key={a.letra} className={`flex gap-3 rounded-lg border px-3 py-2 ${a.letra === q.gabarito ? "border-acerto bg-acerto/10" : "border-linha"}`}>
                <span className="font-semibold">{a.letra}</span><span>{a.texto}</span>
              </li>
            ))}
          </ol>
          <Comentarios textos={q.comentarios} />
        </>}
      </div>
    </div>
  );
}

const MOTIVOS = ["Gabarito errado", "Enunciado com erro", "Alternativas com problema", "Tema errado", "Outro"];

/** Reportar erro numa questão: fica guardado e a questão sai dos próximos simulados. */
export function ReportarErro({ questaoRef }: { questaoRef: string }) {
  const db = useBanco();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState(MOTIVOS[0]);
  const [texto, setTexto] = useState("");
  const [feito, setFeito] = useState(false);
  if (feito) return <span className="text-xs text-apagado">Erro reportado. Ela sai dos próximos simulados.</span>;
  if (!aberto) return <button className="text-xs text-apagado underline-offset-2 hover:text-acento-texto hover:underline" onClick={() => setAberto(true)}>Reportar erro</button>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Selecao value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo">{MOTIVOS.map((m) => <option key={m}>{m}</option>)}</Selecao>
      <Campo className="w-64" placeholder="O que está errado (opcional)" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <Botao variante="secundario" onClick={async () => { await bq.reportarErro(db, questaoRef, motivo, texto); setFeito(true); }}>Enviar</Botao>
      <Botao variante="fantasma" onClick={() => setAberto(false)}>Cancelar</Botao>
    </span>
  );
}
