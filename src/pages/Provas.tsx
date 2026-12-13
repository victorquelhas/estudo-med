import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import * as repo from "../db/repo";
import type { ProvaAlvo } from "../db/repo";
import { useAcao, useBanco, useModo } from "../contexto";
import { Botao, BotaoApagar, Erro } from "../components/ui";
import { EditorPreset } from "../components/EditorPreset";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readFile } from "../importar/arquivo";
import { salvarArquivo } from "../db/tauri";
import { arquivoDePresets, lerArquivoPresets } from "../provas/arquivo";
import type { PerfilProva } from "../simulado/perfil";

const USOS: [repo.UsoBancasAlvo, string, string][] = [
  ["priorizar", "Priorizar", "Mais questões destas bancas e das irmãs, sem esconder as outras."],
  ["so", "Só elas", "Só questões destas bancas e das irmãs, nas listas e nos temas das matérias."],
  ["ignorar", "Ignorar", "Todas as bancas valem o mesmo fora do simulado."],
];

/** A opção única de bancas-alvo para as questões fora do simulado (treino rápido e temas). */
function UsoDasBancas() {
  const db = useBanco();
  const [uso, setUso] = useState<repo.UsoBancasAlvo | null>(null);
  useEffect(() => { void repo.obterAjustes(db).then((a) => setUso(a.usoBancasAlvo)); }, [db]);
  if (!uso) return null;
  return (
    <fieldset className="mt-4 border-t border-linha-suave pt-3">
      <legend className="lbl mb-2 pt-3">Como usar as bancas-alvo nas questões fora do simulado</legend>
      <div className="grid grid-cols-3 gap-2">
        {USOS.map(([id, rotulo, texto]) => (
          <label key={id} className={`flex cursor-pointer gap-2 rounded-lg border p-3 text-sm ${uso === id ? "border-tinta ring-1 ring-tinta" : "border-linha hover:bg-lateral"}`}>
            <input type="radio" name="uso-bancas" className="mt-1 accent-tinta" checked={uso === id}
              onChange={async () => { setUso(id); await repo.salvarAjustes(db, { usoBancasAlvo: id }); }} />
            <span><span className="block font-medium">{rotulo}</span><span className="text-xs text-apagado">{texto}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type Edicao = { base: PerfilProva | null; idExistente?: string } | null;

/** Escolhe um arquivo .json de presets e grava os presets dele. Devolve um resumo para mostrar. */
async function importarArquivo(db: ReturnType<typeof useBanco>): Promise<{ texto: string; avisos: string[]; primeiro: number | null } | null> {
  const arq = await open({ multiple: false, directory: false, filters: [{ name: "Preset de prova", extensions: ["json"] }] });
  if (!arq) return null;
  const conteudo = new TextDecoder().decode(await readFile(arq));
  const esps = (await repo.listarEspecialidades(db)).map((e) => e.nome);
  const { presets, avisos } = lerArquivoPresets(conteudo, esps);
  let novos = 0, atualizados = 0, primeiro: number | null = null;
  for (const p of presets) {
    const r = await repo.salvarProvaUsuario(db, p);
    primeiro ??= r.id;
    if (r.novo) novos++; else atualizados++;
  }
  const partes = [novos && `${novos} ${novos === 1 ? "preset novo" : "presets novos"}`, atualizados && `${atualizados} ${atualizados === 1 ? "atualizado" : "atualizados"}`].filter(Boolean);
  return { texto: `Importado: ${partes.join(" e ")} (${presets.map((p) => p.nome).join(", ")}).`, avisos, primeiro };
}
import { cotas, pesosPorEspecialidade } from "../simulado/planejar";

const NOME_DO_MODO: Record<repo.Modo, string> = { semestre: "Semestre", treino: "Treino" };

const TIPO = { incidencia: "da prova", acimaMedia: "acima da média nacional", menosIncidente: "da prova (pouco cobrado)" } as const;

export function PaginaProvas() {
  const db = useBanco();
  const { modo } = useModo();
  const { erro, rodar } = useAcao();
  const [provas, setProvas] = useState<ProvaAlvo[]>([]);
  const [sincronizadas, setSincronizadas] = useState(true);
  const [alvos, setAlvos] = useState<number[]>([]);
  const [aberta, setAberta] = useState<number | null>(null);
  const [edicao, setEdicao] = useState<Edicao>(null);
  const [aviso, setAviso] = useState<{ texto: string; avisos: string[] } | null>(null);

  const carregar = useCallback(async () => {
    const ps = await repo.listarProvas(db);
    setProvas(ps);
    const a = await repo.obterProvasAlvo(db, modo);
    setAlvos(a.map((p) => p.id));
    setSincronizadas((await repo.obterAjustes(db)).provasAlvoSincronizadas);
    setAberta((x) => x ?? a[0]?.id ?? ps[0]?.id ?? null);
  }, [db, modo]);
  useEffect(() => { void carregar(); }, [carregar]);

  const prova = provas.find((p) => p.id === aberta);

  return (
    <div className="mx-auto max-w-5xl p-8">
      <header className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Provas-alvo</h1>
          <div className="flex gap-2">
            <Botao variante="secundario" onClick={() => rodar(async () => { const r = await importarArquivo(db); if (!r) return; setAviso(r); await carregar(); if (r.primeiro) { setAberta(r.primeiro); setEdicao(null); } })}>Importar preset</Botao>
            <Botao variante="secundario" onClick={() => setEdicao({ base: null })}>Novo preset</Botao>
          </div>
        </div>
        <p className="text-sm text-apagado">
          A prova-alvo direciona os simulados: quantas questões de cada especialidade, quais temas puxar mais e de quais bancas irmãs completar quando faltar questão da própria banca.
        </p>
      </header>
      <Erro mensagem={erro} />
      {aviso && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-linha bg-superficie p-4 text-sm">
          <div>
            <p className="font-medium">{aviso.texto}</p>
            {aviso.avisos.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-apagado">{aviso.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
          </div>
          <Botao variante="fantasma" onClick={() => setAviso(null)}>Fechar</Botao>
        </div>
      )}
      <div className="mb-6 rounded-xl border border-linha bg-superficie p-4">
        <p className="lbl mb-2">{sincronizadas ? "Minhas provas-alvo" : `Minhas provas-alvo no modo ${NOME_DO_MODO[modo]}`}</p>
        <div className="flex flex-wrap gap-2">
          <Chip ativo={alvos.length === 0} onClick={() => rodar(async () => { await repo.definirProvasAlvo(db, [], modo); await carregar(); })}>Não tenho preferência</Chip>
          {provas.map((p) => (
            <Chip key={p.id} ativo={alvos.includes(p.id)} onClick={() => rodar(async () => { await repo.alternarProvaAlvo(db, p.id, modo); await carregar(); })}>{p.nome}</Chip>
          ))}
        </div>
        <p className="mt-2 text-xs text-apagado">
          {alvos.length === 0
            ? "Questões de todas as bancas, sem peso. Escolha uma ou mais provas para o app puxar mais questões delas."
            : "Os simulados seguem estas provas: a distribuição por área, os temas mais cobrados e as bancas irmãs quando falta questão da própria banca."}
        </p>
        <label className="mt-4 flex cursor-pointer items-start gap-2 border-t border-linha-suave pt-3 text-sm">
          <input type="checkbox" className="mt-1 accent-tinta" checked={sincronizadas}
            onChange={(e) => { const v = e.target.checked; void rodar(async () => { await repo.definirProvasSincronizadas(db, v, modo); await carregar(); }); }} />
          <span>
            <span className="block font-medium">Usar as mesmas provas-alvo no Semestre e no Treino</span>
            <span className="text-xs text-apagado">
              {sincronizadas
                ? "Desmarque para escolher provas diferentes em cada modo. Por exemplo: ENAMED para treinar durante o semestre e só as provas de residência no Treino."
                : `Cada modo tem as suas. Estas valem só no modo ${NOME_DO_MODO[modo]}; para mudar as do modo ${NOME_DO_MODO[modo === "semestre" ? "treino" : "semestre"]}, troque de modo no topo do menu. Marcar de novo copia estas para os dois modos.`}
            </span>
          </span>
        </label>
        {alvos.length > 0 && <UsoDasBancas />}
      </div>
      <div className="flex gap-6">
        <ul className="w-56 shrink-0 space-y-1">
          {provas.map((p) => (
            <li key={p.id}>
              <button onClick={() => { setAberta(p.id); setEdicao(null); }}
                className={`flex h-10 w-full items-center gap-2 rounded-lg px-3 text-left ${aberta === p.id ? "bg-superficie font-semibold shadow-sm ring-1 ring-linha" : "text-tinta-2 hover:bg-realce"}`}>
                {p.nome}
                {p.origem === "usuario" && <span className="text-[10px] font-normal text-apagado">seu</span>}
                {alvos.includes(p.id) && <span className="ml-auto rounded-full bg-acento px-2 py-0.5 text-[10px] font-semibold text-white">Alvo</span>}
              </button>
            </li>
          ))}
        </ul>
        {edicao ? (
          <EditorPreset key={`${edicao.idExistente ?? ""}-${edicao.base?.id ?? "novo"}`} base={edicao.base} idExistente={edicao.idExistente}
            aoCancelar={() => setEdicao(null)}
            aoSalvar={async (id) => { setEdicao(null); await carregar(); setAberta(id); }} />
        ) : prova && (
          <Detalhe prova={prova} ehAlvo={alvos.includes(prova.id)}
            aoAlvo={() => rodar(async () => { await repo.alternarProvaAlvo(db, prova.id, modo); await carregar(); })}
            aoEditar={() => setEdicao(prova.origem === "usuario" ? { base: prova.perfil, idExistente: prova.perfil.id } : { base: prova.perfil })}
            aoExportar={() => rodar(async () => {
              const destino = await save({ defaultPath: `${prova.nome.replace(/[\/:*?"<>|]/g, "-")}.json`, filters: [{ name: "Preset de prova", extensions: ["json"] }] });
              if (!destino) return;
              await salvarArquivo(destino.endsWith(".json") ? destino : `${destino}.json`, new TextEncoder().encode(arquivoDePresets([prova.perfil])));
              setAviso({ texto: `Preset ${prova.nome} exportado.`, avisos: [] });
            })}
            aoApagar={prova.origem === "usuario" ? () => rodar(async () => { await repo.apagarProva(db, prova.id); setAberta(null); await carregar(); }) : undefined} />
        )}
      </div>
    </div>
  );
}

function Detalhe({ prova, ehAlvo, aoAlvo, aoEditar, aoExportar, aoApagar }: { prova: ProvaAlvo; ehAlvo: boolean; aoAlvo: () => void; aoEditar: () => void; aoExportar: () => void; aoApagar?: () => void }) {
  const p = prova.perfil;
  const pesos = useMemo(() => Object.entries(pesosPorEspecialidade(p)).sort((a, b) => b[1] - a[1]), [p]);
  const plano100 = useMemo(() => cotas(Object.fromEntries(pesos), 100), [pesos]);
  const max = pesos[0]?.[1] ?? 1;

  return (
    <section className="min-w-0 flex-1 space-y-5">
      <div className="flex items-start justify-between gap-4 rounded-xl border border-linha bg-superficie p-5">
        <div>
          <p className="lbl">{ehAlvo ? "Uma das suas provas-alvo" : prova.origem === "usuario" ? "Seu preset" : "Preset do app"}</p>
          <h2 className="text-2xl font-semibold tracking-tight">{p.nome}</h2>
          <p className="text-sm text-apagado">{p.instituicao}</p>
          <ul className="mt-2 space-y-0.5 text-xs text-apagado">
            {p.fontes.map((f) => <li key={f.titulo}>{f.titulo} · {f.periodo}</li>)}
          </ul>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Botao className="whitespace-nowrap" variante={ehAlvo ? "secundario" : "acento"} onClick={aoAlvo}>{ehAlvo ? "Tirar das provas-alvo" : "Adicionar às provas-alvo"}</Botao>
          <div className="flex gap-1">
            <Botao variante="fantasma" onClick={aoEditar}>{prova.origem === "usuario" ? "Editar" : "Duplicar e editar"}</Botao>
            <Botao variante="fantasma" onClick={aoExportar}>Exportar</Botao>
            {aoApagar && <BotaoApagar aoConfirmar={aoApagar} />}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-linha bg-superficie p-5">
        <h3 className="mb-3 font-semibold">Simulado de 100 questões</h3>
        <ul className="space-y-1.5">
          {pesos.map(([esp, w]) => (
            <li key={esp} className="grid grid-cols-[11rem_1fr_3rem] items-center gap-3 text-sm">
              <span className="truncate">{esp}</span>
              <span className="h-2 rounded-full bg-linha-suave"><span className="block h-2 rounded-full bg-grafite" style={{ width: `${(w / max) * 100}%` }} /></span>
              <span className="num text-right">{plano100[esp]}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {p.areas.filter((a) => a.temas.length || a.assuntosTop.length).map((a) => (
          <div key={a.area} className="rounded-xl border border-linha bg-superficie p-5">
            <h3 className="font-semibold">{a.area}</h3>
            {a.temas.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-sm">
                {a.temas.map((t) => <li key={t.nome} className="flex justify-between gap-3"><span>{t.nome}</span><span className="num text-apagado">{t.percentual.toFixed(1)}%</span></li>)}
              </ul>
            )}
            {a.assuntosTop.length > 0 && <p className="mt-3 text-xs text-apagado"><span className="lbl">Mais cobrados · </span>{a.assuntosTop.join(" · ")}</p>}
          </div>
        ))}
      </div>

      {p.destaques.length > 0 && (
        <div className="rounded-xl border border-linha bg-superficie p-5">
          <h3 className="mb-2 font-semibold">Temas em destaque</h3>
          <ul className="space-y-0.5 text-sm">
            {p.destaques.map((d) => (
              <li key={d.nome} className="flex justify-between gap-3">
                <span>{d.nome}</span>
                <span className={`num shrink-0 ${d.tipo === "menosIncidente" ? "text-apagado" : d.tipo === "acimaMedia" ? "text-acento-texto" : ""}`}>
                  {d.tipo === "acimaMedia" ? `+${d.valor}%` : `${d.valor.toFixed(2)}%`} {TIPO[d.tipo]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-xl border border-linha bg-superficie p-5">
        <h3 className="mb-1 font-semibold">Bancas irmãs</h3>
        <p className="mb-2 text-xs text-apagado">Quando faltar questão da própria banca, o simulado completa com estas, na ordem de parecença.</p>
        <ul className="space-y-0.5 text-sm">
          {p.bancasIrmas.map((b) => (
            <li key={b.sigla} className="flex justify-between gap-3"><span>{b.nome} <span className="text-xs text-apagado">· {b.motivo}</span></span><span className="num text-apagado">{b.similaridade ? `${b.similaridade.toFixed(1)}%` : "—"}</span></li>
          ))}
        </ul>
      </div>

      {p.notas.length > 0 && <ul className="list-disc space-y-1 pl-5 text-xs text-apagado">{p.notas.map((n) => <li key={n}>{n}</li>)}</ul>}
    </section>
  );
}

function Chip({ ativo, children, onClick }: { ativo: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-pressed={ativo}
      className={`h-8 rounded-full px-3.5 text-sm ${ativo ? "bg-tinta text-superficie" : "border border-borda-campo text-tinta-2 hover:bg-realce"}`}>
      {ativo && <span className="mr-1.5">✓</span>}{children}
    </button>
  );
}
