import { useCallback, useEffect, useState, type ReactNode } from "react";
import * as repo from "../db/repo";
import * as mt from "../db/materias";
import * as bb from "../db/biblioteca";
import type { Card } from "../db/flashcards";
import type { Db, Materia, NoTopico, TopicoDaMateria } from "../db/tipos";
import { textoPuro } from "../flashcards/html";
import { useAcao, useBanco, useBancoQuestoes } from "../contexto";
import { Botao, Campo, Erro } from "../components/ui";
import { SeletorTopico } from "../components/SeletorTopico";
import { QuestoesDoTema, useFiltroBancasAlvo } from "../components/QuestoesDoTema";
import { MarcadorFrequencia, useFrequencia } from "../questoes/Frequencia";
import { LinhaMaterial, adicionarArquivos, escolherArquivos } from "../pages/Biblioteca";
import { abrirMaterial, praticarTemas, temaDoCaminho } from "../navegacao";
import { avisarSemestreMudou } from "../util";
import { sugestoesDaMateria } from "../curriculo/preset";
import { agruparPorArea } from "../curriculo/areas";

/**
 * Aba Temas da matéria: adicionar temas (busca ou árvore do banco), data da aula de cada um e,
 * abrindo um tema, escolher quais questões dele entram nas listas e simulados do semestre.
 */
export function AbaTemas({ materia, aoMudar }: { materia: Materia; aoMudar: () => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const freq = useFrequencia(banco);
  const ehAlvo = useFiltroBancasAlvo();
  const { erro, rodar } = useAcao();
  const [topicos, setTopicos] = useState<TopicoDaMateria[] | null>(null);
  const [escolhendo, setEscolhendo] = useState(false);
  const [dataNova, setDataNova] = useState("");
  const [aberto, setAberto] = useState<number | null>(null);

  // Temas de apoio da ementa (currículo) que ainda não foram ligados: ficam como sugestão.
  const [sugeridos, setSugeridos] = useState<{ topicoId: number; caminho: string }[]>([]);
  const carregar = useCallback(async () => {
    setTopicos(await repo.listarTopicosDaMateria(db, materia.id));
    setSugeridos(await sugestoesDaMateria(db, materia.id));
  }, [db, materia.id]);
  useEffect(() => { void carregar(); }, [carregar]);
  const mudou = async () => { await carregar(); avisarSemestreMudou(); aoMudar(); };
  if (!topicos) return <p className="text-sm text-apagado">Carregando…</p>;
  const ligados = new Set(topicos.map((t) => t.topico_id));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-xl border border-linha bg-superficie p-3">
        <div className="flex-1">
          <SeletorTopico
            jaLigados={ligados}
            aoEscolher={(t) => rodar(async () => { await repo.ligarTopico(db, materia.id, t.id, dataNova); await mudou(); })}
            aoCriar={(nome) => rodar(async () => { await repo.criarTopicoNaMateria(db, materia.id, nome, dataNova); await mudou(); })}
          />
        </div>
        <Campo type="date" title="Data da aula (opcional)" value={dataNova} onChange={(e) => setDataNova(e.target.value)} />
        <Botao variante={escolhendo ? "primario" : "secundario"} onClick={() => setEscolhendo(!escolhendo)}>{escolhendo ? "Pronto" : "Escolher na árvore"}</Botao>
      </div>
      {escolhendo && <ArvoreTemas materiaId={materia.id} especialidadeId={materia.especialidade_id} ligados={ligados} banco={banco} aoMudar={mudou} />}
      {sugeridos.length > 0 && (
        <div className="rounded-xl border border-dashed border-linha bg-superficie p-3">
          <div className="mb-2 flex items-center gap-2">
            <p className="lbl mr-auto" title="Temas de apoio da ementa da disciplina: entram no estudo só se você ligar">
              Sugeridos pel{materia.curriculo?.startsWith("ufmg") ? "a UFMG" : "o currículo"} · {sugeridos.length}
            </p>
            <Botao variante="fantasma" onClick={() => rodar(async () => { for (const s of sugeridos) await repo.ligarTopico(db, materia.id, s.topicoId, dataNova); await mudou(); })}>Ligar todos</Botao>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sugeridos.map((s) => (
              <button key={s.topicoId} title="Ligar este tema à matéria"
                className="rounded-full border border-borda-campo px-2.5 py-1 text-xs text-tinta-2 hover:bg-realce"
                onClick={() => rodar(async () => { await repo.ligarTopico(db, materia.id, s.topicoId, dataNova); await mudou(); })}>
                + {s.caminho}
              </button>
            ))}
          </div>
        </div>
      )}
      <Erro mensagem={erro} />
      {topicos.length === 0 ? (
        <p className="rounded-xl border border-linha bg-superficie p-5 text-sm text-apagado">Nenhum tema ainda. Busque acima, escolha na árvore do banco ou importe o plano de estudos no seletor de semestre.</p>
      ) : (
        <ul className="divide-y divide-linha-suave rounded-xl border border-linha bg-superficie px-2">
          {topicos.map((t) => {
            const doBanco = t.caminho.includes(" › ");
            const { especialidade, topico } = temaDoCaminho(t.caminho);
            const estaAberto = aberto === t.topico_id;
            return (
              <li key={t.topico_id} className="py-1">
                <div className="flex items-center gap-3 px-1 py-1 text-sm">
                  <button className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default" disabled={!doBanco || !banco}
                    title={doBanco ? "Ver as questões deste tema e escolher quais entram no estudo" : undefined} onClick={() => setAberto(estaAberto ? null : t.topico_id)}>
                    <span className="w-4 shrink-0 text-apagado">{doBanco && banco ? (estaAberto ? "▾" : "▸") : "·"}</span>
                    <span className="truncate">{doBanco ? topico : t.nome}</span>
                    {doBanco && <MarcadorFrequencia f={freq(t.caminho)} compacto />}
                    {doBanco && especialidade !== materia.especialidade_nome && <span className="shrink-0 text-xs text-apagado">{especialidade}</span>}
                  </button>
                  <Campo type="date" className="text-xs" title="Data da aula" value={t.data_aula ?? ""} onChange={(e) => rodar(async () => { await repo.definirDataAula(db, materia.id, t.topico_id, e.target.value); await carregar(); aoMudar(); })} />
                  {doBanco && <Botao variante="secundario" title="Fazer questões deste tema" onClick={() => praticarTemas([{ especialidade, topico }])}>Questões</Botao>}
                  <Botao variante="fantasma" title="Tirar da matéria" onClick={() => rodar(async () => { await repo.desligarTopico(db, materia.id, t.topico_id); await mudou(); })}>Remover</Botao>
                </div>
                {estaAberto && banco && <QuestoesDoTema banco={banco} especialidade={especialidade} topico={topico} recuo={24} detalhado ehAlvo={ehAlvo} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Árvore de especialidades e temas do banco, com caixas para ligar/desligar e quantas questões e cards cada tema tem. */
function ArvoreTemas({ materiaId, especialidadeId, ligados, banco, aoMudar }: { materiaId: number; especialidadeId: number | null; ligados: Set<number>; banco: Db | null; aoMudar: () => Promise<void> }) {
  const db = useBanco();
  const [arvore, setArvore] = useState<NoTopico[]>([]);
  const [abertas, setAbertas] = useState<Set<number>>(new Set(especialidadeId ? [especialidadeId] : []));
  const [nq, setNq] = useState<Map<string, number>>(new Map());
  const [nc, setNc] = useState<Map<number, number>>(new Map());
  useEffect(() => {
    void repo.listarTopicos(db).then((t) => setArvore(repo.montarArvore(t)));
    void mt.cardsPorTopico(db).then(setNc);
    if (banco) void mt.questoesPorTema(banco).then(setNq);
  }, [db, banco]);
  const contar = (esp: string, t: NoTopico) => (nq.size ? String(nq.get(`${esp} › ${t.nome}`.normalize("NFC")) ?? 0) : "…");
  const alternar = async (t: NoTopico) => {
    if (ligados.has(t.id)) await repo.desligarTopico(db, materiaId, t.id); else await repo.ligarTopico(db, materiaId, t.id);
    await aoMudar();
  };
  const ligarTodos = async (e: NoTopico, ligar: boolean) => {
    for (const t of e.filhos) { if (ligar && !ligados.has(t.id)) await repo.ligarTopico(db, materiaId, t.id); if (!ligar && ligados.has(t.id)) await repo.desligarTopico(db, materiaId, t.id); }
    await aoMudar();
  };
  return (
    <ul className="max-h-96 overflow-auto rounded-lg border border-linha-suave p-1 text-sm">
      {agruparPorArea(arvore, (e) => e.nome).map((g) => (
        <li key={g.area} className="list-none">
          <p className="lbl px-2 pb-0.5 pt-2">{g.area}</p>
          <ul>
      {g.itens.map((e) => {
        const marcados = e.filhos.filter((t) => ligados.has(t.id)).length;
        const aberta = abertas.has(e.id);
        return (
          <li key={e.id}>
            <div className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-realce">
              <button className="w-4 text-apagado" onClick={() => setAbertas((s) => { const n = new Set(s); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); return n; })}>{aberta ? "▾" : "▸"}</button>
              <span className="flex-1 font-medium">{e.nome}</span>
              {marcados > 0 && <span className="num text-xs text-acento-texto">{marcados} marcados</span>}
              {aberta && <Botao variante="fantasma" className="h-7 text-xs" onClick={() => void ligarTodos(e, marcados < e.filhos.length)}>{marcados < e.filhos.length ? "Marcar todos" : "Desmarcar todos"}</Botao>}
            </div>
            {aberta && (
              <ul className="pb-1">
                {e.filhos.map((t) => (
                  <li key={t.id}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-md py-1 pl-9 pr-2 hover:bg-realce">
                      <input type="checkbox" className="accent-tinta" checked={ligados.has(t.id)} onChange={() => void alternar(t)} />
                      <span className="flex-1">{t.nome}</span>
                      <span className="num text-xs text-apagado">{banco ? `${contar(e.nome, t)} questões` : ""}{nc.get(t.id) ? ` · ${nc.get(t.id)} cards` : ""}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** Cards da matéria: os dos temas dela e do baralho dela, menos os tirados, mais os adicionados. */
export function AbaCards({ materiaId }: { materiaId: number }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [lista, setLista] = useState<Card[] | null>(null);
  const [removidos, setRemovidos] = useState<Card[]>([]);
  const [verRemovidos, setVerRemovidos] = useState(false);
  const [termo, setTermo] = useState("");
  const [achados, setAchados] = useState<Card[]>([]);
  const carregar = useCallback(async () => {
    setLista(await mt.cardsDaMateria(db, materiaId));
    setRemovidos(await mt.cardsRemovidos(db, materiaId));
  }, [db, materiaId]);
  useEffect(() => { void carregar(); }, [carregar]);
  if (!lista) return <p className="text-sm text-apagado">Carregando…</p>;
  const notas = (cs: Card[]) => [...new Map(cs.map((c) => [c.guid, c])).values()];
  const linha = (c: Card, acao: ReactNode) => (
    <li key={c.guid} className="flex items-center gap-3 py-1.5 text-sm">
      <span className="min-w-0 flex-1 truncate">{textoPuro(c.frente)}</span>
      <span className="text-xs text-apagado">{c.tipo === "lacuna" ? "lacuna" : textoPuro(c.verso).slice(0, 40)}</span>
      {acao}
    </li>
  );
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Campo className="flex-1" placeholder="Adicionar cards: busque pelo texto em todos os baralhos" value={termo}
          onChange={async (e) => { setTermo(e.target.value); setAchados(await mt.buscarCards(db, e.target.value)); }} />
        <button onClick={() => setVerRemovidos(!verRemovidos)} className={`text-sm ${verRemovidos ? "font-semibold" : "text-apagado"} hover:text-tinta`}>Removidos ({notas(removidos).length})</button>
      </div>
      {achados.length > 0 && (
        <ul className="divide-y divide-linha-suave rounded-lg border border-linha p-2">
          {achados.map((c) => linha(c, lista.some((x) => x.guid === c.guid)
            ? <span className="text-xs text-apagado">já está</span>
            : <Botao variante="secundario" onClick={() => rodar(async () => { await mt.ajustarCard(db, materiaId, c.guid, true); await carregar(); })}>Adicionar</Botao>))}
        </ul>
      )}
      <Erro mensagem={erro} />
      <p className="lbl">{verRemovidos ? `${notas(removidos).length} ${notas(removidos).length === 1 ? "removido" : "removidos"} desta matéria` : `${notas(lista).length} ${notas(lista).length === 1 ? "card" : "cards"} nesta matéria`}</p>
      {!verRemovidos && !lista.length && <p className="text-sm text-apagado">Os cards entram pelos temas da matéria (os cards dos seus erros já vêm com o tema). Também dá para buscar e adicionar acima.</p>}
      <ul className="divide-y divide-linha-suave">
        {verRemovidos
          ? notas(removidos).map((c) => linha(c, <Botao variante="secundario" onClick={() => rodar(async () => { await mt.desfazerAjusteCard(db, materiaId, c.guid); await carregar(); })}>Devolver</Botao>))
          : notas(lista).map((c) => linha(c, <Botao variante="fantasma" onClick={() => rodar(async () => { await mt.ajustarCard(db, materiaId, c.guid, false); await carregar(); })}>Tirar</Botao>))}
      </ul>
    </div>
  );
}

/** Materiais da Biblioteca ligados à matéria ou a algum tema dela. */
export function AbaMateriais({ materiaId }: { materiaId: number }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [lista, setLista] = useState<bb.Material[] | null>(null);
  const carregar = useCallback(async () => setLista(await bb.listarMateriais(db, { materiaId })), [db, materiaId]);
  useEffect(() => { void carregar(); }, [carregar]);
  const abrir = abrirMaterial;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="lbl">{lista ? `${lista.length} ${lista.length === 1 ? "material" : "materiais"}` : "Carregando…"}</p>
        <div className="flex gap-2">
          <Botao variante="secundario" onClick={() => rodar(async () => { const id = await bb.criarMaterial(db, { titulo: "Resumo sem título", tipo: "resumo", conteudo: "" }); await bb.ligarMateria(db, id, materiaId); abrir(id); })}>Novo resumo</Botao>
          <Botao variante="secundario" onClick={() => rodar(async () => { const cs = await escolherArquivos(); if (cs.length) { await adicionarArquivos(db, cs, { materiaId }); await carregar(); } })}>Adicionar arquivos</Botao>
        </div>
      </div>
      <Erro mensagem={erro} />
      {lista && !lista.length && <p className="text-sm text-apagado">Nenhum material ainda. Materiais ligados à matéria ou a um dos temas dela aparecem aqui.</p>}
      <ul className="divide-y divide-linha-suave">{lista?.map((m) => <LinhaMaterial key={m.id} m={m} abrir={() => abrir(m.id)} aoApagar={() => void carregar()} />)}</ul>
    </div>
  );
}

