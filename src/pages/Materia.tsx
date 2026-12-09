import { useCallback, useEffect, useState } from "react";
import * as repo from "../db/repo";
import * as mt from "../db/materias";
import * as ini from "../db/inicio";
import * as bb from "../db/biblioteca";
import { filaDeRevisao } from "../db/flashcards";
import type { Materia, Topico, TopicoDaMateria } from "../db/tipos";
import { useBanco, useBancoQuestoes } from "../contexto";
import { CartaoMateria } from "./Semestres";
import { Botao } from "../components/ui";
import { MarcadorFrequencia, useFrequencia } from "../questoes/Frequencia";

const disparar = (nome: string, detalhe?: unknown) => window.dispatchEvent(new CustomEvent(nome, { detail: detalhe }));
const pct = (a: number, f: number) => (f ? Math.round((a / f) * 100) : 0);

type Status = "estudado" | "andamento" | "nao";
const ROTULO: Record<Status, string> = { estudado: "Estudado", andamento: "Em andamento", nao: "Não iniciado" };

/** Estudado: aula dada e 5+ questões feitas (ou 10+ sem data). Em andamento: alguma questão ou aula dada. */
function statusDoTema(aulaDada: boolean, feitas: number): Status {
  if ((aulaDada && feitas >= 5) || feitas >= 10) return "estudado";
  if (aulaDada || feitas > 0) return "andamento";
  return "nao";
}

function Bolinha({ s }: { s: Status }) {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" role="img" aria-label={ROTULO[s]}>
      <circle cx="8" cy="8" r="6" fill={s === "estudado" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" />
      {s === "andamento" && <path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" />}
    </svg>
  );
}

interface LinhaTema { tema: TopicoDaMateria; especialidade: string; topico: string; noBanco: number | null; feitas: number; acertos: number; cards: number; status: Status }

/** Página completa de uma matéria: números, tabela dos temas, resumos e materiais. */
export function PaginaMateria({ materiaId, aoVoltar }: { materiaId: number; aoVoltar: () => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const freq = useFrequencia(banco);
  const [materia, setMateria] = useState<Materia | null>(null);
  const [linhas, setLinhas] = useState<LinhaTema[] | null>(null);
  const [cards, setCards] = useState({ total: 0, hoje: 0 });
  const [materiais, setMateriais] = useState<bb.Material[]>([]);
  const [organizando, setOrganizando] = useState(false);
  const [especialidades, setEspecialidades] = useState<Topico[]>([]);
  const [versao, setVersao] = useState(0);

  const carregar = useCallback(async () => {
    const s = await repo.listarSemestres(db);
    let m: Materia | null = null;
    for (const x of s) { m = (await repo.listarMaterias(db, x.id)).find((y) => y.id === materiaId) ?? null; if (m) break; }
    setMateria(m);
    if (!m) return;
    setEspecialidades(await repo.listarEspecialidades(db));
    const a = await repo.obterAjustes(db);
    const cs = await mt.cardsDaMateria(db, materiaId);
    const guids = [...new Set(cs.map((c) => c.guid))];
    setCards({ total: guids.length, hoje: guids.length ? (await filaDeRevisao(db, null, new Date(), a.novosPorDia, guids)).length : 0 });
    setMateriais(await bb.listarMateriais(db, { materiaId }));
    setVersao((v) => v + 1);
  }, [db, materiaId]);
  useEffect(() => { void carregar(); }, [carregar]);

  // Temas com desempenho: depende do banco de questões (pode demorar um pouco).
  useEffect(() => {
    void (async () => {
      const temas = (await repo.listarTopicosDaMateria(db, materiaId)).filter((t) => t.caminho.includes(" › "));
      const porTopicoCards = await mt.cardsPorTopico(db);
      const desempenho = banco ? await ini.desempenhoPorTema(db, banco) : [];
      const noBanco = banco ? await mt.questoesPorTema(banco) : null;
      const hoje = repo.dataLocal(new Date());
      setLinhas(temas.map((t) => {
        const [especialidade, topico] = t.caminho.split(" › ");
        const d = ini.somarTemas(desempenho, [t.caminho]);
        const aulaDada = !!t.data_aula && t.data_aula <= hoje;
        return {
          tema: t, especialidade, topico, noBanco: noBanco ? noBanco.get(t.caminho.normalize("NFC")) ?? 0 : null,
          feitas: d.feitas, acertos: d.acertos, cards: porTopicoCards.get(t.topico_id) ?? 0, status: statusDoTema(aulaDada, d.feitas),
        };
      }));
    })();
  }, [db, banco, materiaId, versao]);

  if (materia === null) return <p className="mt-24 text-center text-apagado">Abrindo…</p>;

  const feitas = (linhas ?? []).reduce((s, l) => s + l.feitas, 0);
  const acertos = (linhas ?? []).reduce((s, l) => s + l.acertos, 0);
  const estudados = (linhas ?? []).filter((l) => l.status === "estudado").length;
  const resumo = materiais.find((x) => x.tipo === "resumo" && x.conteudo?.trim());
  const pontos = resumo ? resumo.conteudo!.split("\n").filter((l) => !/^\s*(\||-{3,}|>)/.test(l)).map((l) => l.replace(/^\s*([-*]|\d+\.)\s+/, "").replace(/[#*=_`]/g, "").trim()).filter((l) => l.length > 3 && l !== resumo.titulo && !resumo.titulo.startsWith(l)).slice(0, 4) : [];
  const hoje = repo.dataLocal(new Date());
  const proxima = (linhas ?? []).map((l) => l.tema).filter((t) => t.data_aula && t.data_aula >= hoje).sort((a, b) => a.data_aula!.localeCompare(b.data_aula!))[0];

  return (
    <div className="mx-auto max-w-6xl p-8">
      <header className="mb-6 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <p className="lbl"><button className="hover:text-tinta hover:underline" onClick={aoVoltar}>Matérias</button> / {materia.especialidade_nome ?? "Sem especialidade"}</p>
          <h1 className="mt-1 text-[32px] font-semibold leading-tight tracking-tight">{materia.nome}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Botao variante="secundario" onClick={() => setOrganizando(!organizando)}>{organizando ? "Fechar organização" : "Organizar temas e cards"}</Botao>
          <Botao variante="secundario" disabled={!cards.hoje} onClick={() => disparar("revisar-materia", { materiaId, nome: materia.nome })}>Revisar cards</Botao>
          <Botao onClick={() => disparar("praticar-materia", { materiaId, nome: materia.nome })}>Resolver questões da matéria</Botao>
        </div>
      </header>

      {organizando && (
        <div className="mb-6">
          <CartaoMateria materia={materia} especialidades={especialidades} aberta aoAlternar={() => setOrganizando(false)} aoMudar={carregar} />
        </div>
      )}

      <section className="mb-6 grid grid-cols-4 gap-px overflow-hidden rounded-xl border border-linha bg-linha">
        {[
          ["Tópicos estudados", <>{estudados}<span className="font-normal text-apagado">/{linhas?.length ?? "…"}</span></>],
          ["Questões feitas", feitas],
          ["Acerto geral", feitas ? `${pct(acertos, feitas)}%` : "—"],
          ["Flashcards", <>{cards.total} {cards.hoje > 0 && <span className="text-[13px] font-medium text-acento-texto">{cards.hoje} hoje</span>}</>],
        ].map(([r, v], i) => (
          <div key={i} className="bg-superficie px-5 py-4">
            <div className="lbl">{r}</div>
            <div className="num text-2xl font-semibold">{v}</div>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-[1fr_260px] items-start gap-6">
        <section className="overflow-x-auto rounded-xl border border-linha bg-superficie">
          <table className="w-full min-w-[560px] border-collapse text-sm">
            <thead>
              <tr className="text-left">
                <th className="lbl border-b border-linha px-5 py-3.5 font-medium">Tópico</th>
                <th className="lbl border-b border-linha px-3 py-3.5 text-right font-medium">Questões</th>
                <th className="lbl w-36 border-b border-linha px-3 py-3.5 font-medium">Acerto</th>
                <th className="lbl border-b border-linha py-3.5 pl-3 pr-5 text-right font-medium">Cards</th>
              </tr>
            </thead>
            <tbody>
              {linhas === null && <tr><td colSpan={4} className="px-5 py-6 text-apagado">Carregando temas…</td></tr>}
              {linhas?.length === 0 && <tr><td colSpan={4} className="px-5 py-6 text-apagado">Nenhum tema ainda. Use "Organizar temas e cards" para escolher os temas desta matéria.</td></tr>}
              {linhas?.map((l) => {
                const p = pct(l.acertos, l.feitas);
                return (
                  <tr key={l.tema.topico_id} title="Clique para praticar este tema" className="group cursor-pointer border-b border-linha-suave last:border-0 hover:bg-lateral"
                    onClick={() => disparar("praticar", [{ especialidade: l.especialidade, topico: l.topico }])}>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Bolinha s={l.status} />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2"><span className="group-hover:underline">{l.topico}</span><MarcadorFrequencia f={freq(l.tema.caminho)} compacto /></span>
                          <span className="block text-xs text-apagado">
                            {l.especialidade !== materia.especialidade_nome ? `${l.especialidade} · ` : ""}
                            {l.tema.data_aula ? `aula ${l.tema.data_aula.slice(8, 10)}/${l.tema.data_aula.slice(5, 7)}` : "sem data de aula"}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="num px-3 py-3 text-right text-tinta-2" title={l.noBanco !== null ? `${l.noBanco} no banco` : undefined}>
                      {l.feitas || "—"}{l.noBanco !== null && <span className="text-xs text-apagado"> / {l.noBanco}</span>}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-[3px] flex-1 rounded bg-realce"><div className={`h-[3px] rounded ${p < 60 ? "bg-acento-texto" : "bg-tinta"}`} style={{ width: `${l.feitas ? p : 0}%` }} /></div>
                        <span className="num w-9 text-right text-xs text-tinta-2">{l.feitas ? `${p}%` : "—"}</span>
                      </div>
                    </td>
                    <td className="num py-3 pl-3 pr-5 text-right text-tinta-2">{l.cards || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex gap-5 px-5 py-3 text-xs text-apagado">
            {(["estudado", "andamento", "nao"] as Status[]).map((s) => <span key={s} className="flex items-center gap-1.5"><Bolinha s={s} />{ROTULO[s]}</span>)}
            <span className="ml-auto">Clique num tema para praticar</span>
          </div>
        </section>

        <aside className="flex flex-col gap-4">
          {proxima && (
            <div className="rounded-xl border border-linha bg-superficie p-5">
              <p className="lbl mb-1">Próxima aula</p>
              <p className="font-medium">{proxima.nome}</p>
              <p className="num text-sm text-acento-texto">{proxima.data_aula === hoje ? "Hoje" : `${proxima.data_aula!.slice(8, 10)}/${proxima.data_aula!.slice(5, 7)}`}</p>
            </div>
          )}
          <div className="rounded-xl border border-linha bg-superficie p-5">
            <p className="lbl mb-2">Sumário rápido</p>
            {resumo ? (
              <>
                <ul className="mb-2 list-disc space-y-1.5 pl-4 text-[13px] text-tinta-2">{pontos.map((x, i) => <li key={i}>{x}</li>)}</ul>
                <button className="text-left text-[13px] font-medium hover:underline" onClick={() => disparar("abrir-material", resumo.id)}>Abrir "{resumo.titulo}" →</button>
              </>
            ) : <p className="text-[13px] text-apagado">Escreva um resumo na Biblioteca, na pasta desta matéria, e os primeiros pontos aparecem aqui.</p>}
          </div>
          <div className="rounded-xl border border-linha bg-superficie p-5">
            <p className="lbl mb-2">Materiais vinculados</p>
            {!materiais.length ? <p className="text-[13px] text-apagado">Nenhum material ainda. Arraste PDFs para a pasta desta matéria na Biblioteca.</p> : (
              <ul className="flex flex-col gap-2">
                {materiais.slice(0, 8).map((x) => (
                  <li key={x.id}>
                    <button className="flex w-full items-center gap-2.5 text-left hover:underline" onClick={() => disparar("abrir-material", x.id)}>
                      <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /></svg>
                      <span className="min-w-0 flex-1 truncate">{x.titulo}</span>
                      <span className="text-[11px] text-apagado">{x.tipo === "arquivo" ? (x.nome_original?.split(".").pop() ?? "").toUpperCase() : x.tipo === "resumo" ? "Resumo" : "Link"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
