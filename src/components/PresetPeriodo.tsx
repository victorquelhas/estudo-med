import { useEffect, useMemo, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import * as cur from "../curriculo/preset";
import type { Disciplina, PresetPeriodos } from "../curriculo/preset";
import { readFile } from "../importar/arquivo";
import { salvarArquivo } from "../db/tauri";
import { useAcao, useBanco } from "../contexto";
import { Botao, Erro, Selecao } from "./ui";
import { plural } from "../util";

type Linha = { disciplina: Disciplina; marcada: boolean; dividir: boolean; extra: boolean };
const novaLinha = (d: Disciplina, extra = false): Linha => ({ disciplina: d, marcada: d.tipo === "obrigatoria" || extra, dividir: !!d.submaterias?.length, extra });
const contar = (d: Disciplina, papel: cur.Papel) => d.temas.filter((t) => t.papel === papel).length;

/**
 * "Montar pelo currículo": escolhe o currículo e o período, marca as disciplinas (as obrigatórias
 * vêm marcadas), junta optativas ou disciplinas de outro período e cria as matérias no semestre
 * com os temas principais ligados. Os temas de apoio aparecem depois como sugestões na aba Temas.
 */
export function PresetPeriodo({ semestreId, aoTerminar }: { semestreId: number; aoTerminar: (criadas: number) => void | Promise<void> }) {
  const db = useBanco();
  const { erro, setErro, rodar } = useAcao();
  const [presets, setPresets] = useState<PresetPeriodos[] | null>(null);
  const [presetId, setPresetId] = useState("");
  const [numero, setNumero] = useState<number | null>(null);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [aberta, setAberta] = useState<string | null>(null);

  const carregar = async (escolher?: string) => {
    const lista = await cur.listarPresetsPeriodos(db);
    setPresets(lista);
    setPresetId((atual) => escolher ?? (lista.some((p) => p.curriculo.id === atual) ? atual : lista[0]?.curriculo.id ?? ""));
  };
  useEffect(() => { void carregar(); }, [db]); // eslint-disable-line react-hooks/exhaustive-deps

  const preset = presets?.find((p) => p.curriculo.id === presetId) ?? null;
  useEffect(() => {
    if (!preset) return;
    setNumero((n) => (n !== null && preset.periodos.some((p) => p.numero === n) ? n : preset.periodos[0]?.numero ?? null));
  }, [preset]);
  const periodo = preset?.periodos.find((p) => p.numero === numero) ?? null;
  useEffect(() => { setLinhas(periodo ? periodo.disciplinas.map((d) => novaLinha(d)) : []); }, [periodo]);

  // Disciplinas que dá para acrescentar: optativas e as de outros períodos.
  const extras = useMemo(() => {
    if (!preset) return [];
    const ja = new Set(linhas.map((l) => l.disciplina.codigo));
    return cur.disciplinasDoPreset(preset).filter((d) => !ja.has(d.codigo));
  }, [preset, linhas]);

  const mudar = (i: number, m: Partial<Linha>) => setLinhas((ls) => ls.map((l, j) => (j === i ? { ...l, ...m } : l)));
  const marcadas = linhas.filter((l) => l.marcada);
  const totalMaterias = marcadas.reduce((s, l) => s + (l.dividir && l.disciplina.submaterias?.length ? l.disciplina.submaterias.length : 1), 0);

  const criar = () => rodar(async () => {
    if (!preset) return;
    const ids = await cur.aplicarDisciplinas(db, semestreId, preset.curriculo.id, marcadas.map((l) => ({ disciplina: l.disciplina, dividir: l.dividir })));
    await aoTerminar(ids.length);
  });
  const importar = () => rodar(async () => {
    const arq = await open({ multiple: false, directory: false, filters: [{ name: "Preset de períodos", extensions: ["json"] }] });
    if (!arq) return;
    const lido = cur.lerArquivoPeriodos(new TextDecoder().decode(await readFile(arq)));
    await cur.salvarPresetPeriodos(db, lido);
    await carregar(lido.curriculo.id);
  });
  const exportar = () => rodar(async () => {
    if (!preset) return;
    const destino = await save({ defaultPath: `${cur.nomeDoCurriculo(preset.curriculo).replace(/[\/:*?"<>|]/g, "-")}.json`, filters: [{ name: "Preset de períodos", extensions: ["json"] }] });
    if (!destino) return;
    await salvarArquivo(destino.endsWith(".json") ? destino : `${destino}.json`, new TextEncoder().encode(cur.arquivoDePeriodos(preset)));
  });

  if (!presets) return <p className="text-sm text-apagado">Carregando currículos…</p>;
  return (
    <div className="rounded-xl border border-linha bg-superficie p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-[15px] font-semibold">Montar pelo currículo</p>
        <Selecao value={presetId} onChange={(e) => setPresetId(e.target.value)} aria-label="Currículo">
          {presets.map((p) => <option key={p.curriculo.id} value={p.curriculo.id}>{cur.nomeDoCurriculo(p.curriculo)}{p.origem === "usuario" ? " (meu)" : ""}</option>)}
        </Selecao>
        <Selecao value={numero ?? ""} onChange={(e) => setNumero(Number(e.target.value))} aria-label="Período">
          {preset?.periodos.map((p) => <option key={p.numero} value={p.numero}>{p.nome ?? `${p.numero}º período`}</option>)}
        </Selecao>
        <Botao variante="fantasma" onClick={importar}>Importar…</Botao>
        <Botao variante="fantasma" onClick={exportar} disabled={!preset}>Exportar</Botao>
        {preset?.origem === "usuario" && (
          <Botao variante="fantasma" onClick={() => rodar(async () => { await cur.apagarPresetPeriodos(db, preset.curriculo.id); await carregar(); })}
            title="Apaga a sua versão; o currículo que vem com o app (se houver) volta a aparecer">Apagar meu preset</Botao>
        )}
      </div>

      <ul className="mt-3 divide-y divide-linha-suave">
        {linhas.map((l, i) => {
          const d = l.disciplina;
          const chaveLinha = `${d.codigo}-${i}`;
          return (
            <li key={chaveLinha} className="py-1.5 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <label className="flex min-w-0 flex-1 items-center gap-2">
                  <input type="checkbox" checked={l.marcada} onChange={(e) => mudar(i, { marcada: e.target.checked })} />
                  <span className="truncate">{d.nome}</span>
                  <span className="num shrink-0 text-xs text-apagado">{d.codigo}{d.ch ? ` · ${d.ch}h` : ""}{d.tipo !== "obrigatoria" ? " · optativa" : ""}</span>
                </label>
                <span className="num text-xs text-apagado" title="Temas principais entram ligados; os de apoio aparecem como sugestão na aba Temas">
                  {plural(contar(d, "principal"), "tema", "temas")}{contar(d, "apoio") ? ` + ${contar(d, "apoio")} de apoio` : ""}
                </span>
                {!!d.submaterias?.length && (
                  <label className="flex items-center gap-1.5 text-xs text-tinta-2" title={d.submaterias.map((s) => s.nome).join(", ")}>
                    <input type="checkbox" checked={l.dividir} onChange={(e) => mudar(i, { dividir: e.target.checked })} />
                    Dividir por rodízio ({d.submaterias.length})
                  </label>
                )}
                {d.ementa && <button className="text-xs text-apagado hover:text-tinta" onClick={() => setAberta(aberta === chaveLinha ? null : chaveLinha)}>{aberta === chaveLinha ? "Fechar ementa" : "Ementa"}</button>}
                {l.extra && <button className="text-xs text-apagado hover:text-tinta" onClick={() => setLinhas((ls) => ls.filter((_, j) => j !== i))}>Tirar</button>}
              </div>
              {aberta === chaveLinha && <p className="mt-1 pl-6 text-xs leading-relaxed text-apagado">{d.ementa}</p>}
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-linha-suave pt-3">
        <Selecao value="" onChange={(e) => {
          const d = extras.find((x) => x.codigo === e.target.value);
          if (d) setLinhas((ls) => [...ls, novaLinha(d, true)]);
        }} aria-label="Acrescentar optativa ou disciplina de outro período">
          <option value="">+ Optativa ou disciplina de outro período…</option>
          <optgroup label="Optativas">
            {extras.filter((d) => d.periodo === null).map((d) => <option key={d.codigo} value={d.codigo}>{d.nome} ({d.codigo})</option>)}
          </optgroup>
          {preset?.periodos.filter((p) => p.numero !== numero).map((p) => (
            <optgroup key={p.numero} label={p.nome ?? `${p.numero}º período`}>
              {extras.filter((d) => d.periodo === p.numero).map((d) => <option key={d.codigo} value={d.codigo}>{d.nome} ({d.codigo})</option>)}
            </optgroup>
          ))}
        </Selecao>
        <span className="ml-auto text-xs text-apagado">Matéria fora do currículo? Use “Adicionar matéria” acima.</span>
        <Botao variante="acento" onClick={criar} disabled={!totalMaterias}>Criar {plural(totalMaterias, "matéria", "matérias")}</Botao>
        <Botao variante="fantasma" onClick={() => { setErro(null); void aoTerminar(0); }}>Fechar</Botao>
      </div>
      <Erro mensagem={erro} />
    </div>
  );
}

/** "Salvar este semestre como meu preset": guarda as matérias do semestre como um período do currículo. */
export function SalvarComoPreset({ semestreId, aoTerminar }: { semestreId: number; aoTerminar: () => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [presets, setPresets] = useState<PresetPeriodos[]>([]);
  const [presetId, setPresetId] = useState("");
  const [numero, setNumero] = useState(1);
  const [feito, setFeito] = useState(false);
  useEffect(() => { void cur.listarPresetsPeriodos(db).then((l) => { setPresets(l); setPresetId(l[0]?.curriculo.id ?? ""); }); }, [db]);
  const base = presets.find((p) => p.curriculo.id === presetId);

  const salvar = () => rodar(async () => {
    if (!base) return;
    const doSemestre = await cur.presetDoSemestre(db, semestreId, base.curriculo, numero);
    const nome = base.periodos.find((p) => p.numero === numero)?.nome;
    await cur.salvarPresetPeriodos(db, cur.mesclarComBase(base, { ...doSemestre.periodos[0], nome }));
    setFeito(true);
  });

  return (
    <div className="space-y-2">
      <p className="lbl">Salvar como meu preset</p>
      <p className="text-xs text-apagado">As matérias e os temas deste semestre viram a sua versão de um período. Os outros períodos continuam como estão.</p>
      <Selecao className="w-full" value={presetId} onChange={(e) => setPresetId(e.target.value)}>
        {presets.map((p) => <option key={p.curriculo.id} value={p.curriculo.id}>{cur.nomeDoCurriculo(p.curriculo)}</option>)}
      </Selecao>
      <Selecao className="w-full" value={numero} onChange={(e) => setNumero(Number(e.target.value))}>
        {Array.from({ length: Math.max(12, base?.periodos.length ?? 0) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}º período</option>)}
      </Selecao>
      {feito ? <p className="text-xs text-acerto">Salvo. Ele aparece em “Montar pelo currículo” como “(meu)”.</p> : null}
      <div className="flex gap-2">
        <Botao onClick={salvar} disabled={!base}>Salvar</Botao>
        <Botao variante="fantasma" onClick={aoTerminar}>Voltar</Botao>
      </div>
      <Erro mensagem={erro} />
    </div>
  );
}
