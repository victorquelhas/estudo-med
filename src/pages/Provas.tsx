import { useCallback, useEffect, useMemo, useState } from "react";
import * as repo from "../db/repo";
import type { ProvaAlvo } from "../db/repo";
import { useAcao, useBanco } from "../contexto";
import { Botao, Erro } from "../components/ui";
import { cotas, pesosPorEspecialidade } from "../simulado/planejar";

const TIPO = { incidencia: "da prova", acimaMedia: "acima da média nacional", menosIncidente: "da prova (pouco cobrado)" } as const;

export function PaginaProvas() {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [provas, setProvas] = useState<ProvaAlvo[]>([]);
  const [alvo, setAlvo] = useState<number | null>(null);
  const [aberta, setAberta] = useState<number | null>(null);

  const carregar = useCallback(async () => {
    const ps = await repo.listarProvas(db);
    setProvas(ps);
    const a = await repo.obterProvaAlvo(db);
    setAlvo(a?.id ?? null);
    setAberta((x) => x ?? a?.id ?? ps[0]?.id ?? null);
  }, [db]);
  useEffect(() => { void carregar(); }, [carregar]);

  const prova = provas.find((p) => p.id === aberta);

  return (
    <div className="mx-auto max-w-5xl p-8">
      <header className="mb-6">
        <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Provas-alvo</h1>
        <p className="text-sm text-apagado">
          A prova-alvo direciona os simulados: quantas questões de cada especialidade, quais temas puxar mais e de quais bancas irmãs completar quando faltar questão da própria banca.
        </p>
      </header>
      <Erro mensagem={erro} />
      <div className="flex gap-6">
        <ul className="w-56 shrink-0 space-y-1">
          {provas.map((p) => (
            <li key={p.id}>
              <button onClick={() => setAberta(p.id)}
                className={`flex h-10 w-full items-center gap-2 rounded-lg px-3 text-left ${aberta === p.id ? "bg-superficie font-semibold shadow-sm ring-1 ring-linha" : "text-tinta-2 hover:bg-realce"}`}>
                {p.nome}
                {alvo === p.id && <span className="ml-auto rounded-full bg-acento px-2 py-0.5 text-[10px] font-semibold text-white">Alvo</span>}
              </button>
            </li>
          ))}
        </ul>
        {prova && (
          <Detalhe prova={prova} ehAlvo={alvo === prova.id}
            aoAlvo={() => rodar(async () => { await repo.definirProvaAlvo(db, alvo === prova.id ? null : prova.id); await carregar(); })} />
        )}
      </div>
    </div>
  );
}

function Detalhe({ prova, ehAlvo, aoAlvo }: { prova: ProvaAlvo; ehAlvo: boolean; aoAlvo: () => void }) {
  const p = prova.perfil;
  const pesos = useMemo(() => Object.entries(pesosPorEspecialidade(p)).sort((a, b) => b[1] - a[1]), [p]);
  const plano100 = useMemo(() => cotas(Object.fromEntries(pesos), 100), [pesos]);
  const max = pesos[0]?.[1] ?? 1;

  return (
    <section className="min-w-0 flex-1 space-y-5">
      <div className="flex items-start justify-between gap-4 rounded-xl border border-linha bg-superficie p-5">
        <div>
          <p className="lbl">{ehAlvo ? "Prova-alvo atual" : "Preset"}</p>
          <h2 className="text-2xl font-semibold tracking-tight">{p.nome}</h2>
          <p className="text-sm text-apagado">{p.instituicao}</p>
          <ul className="mt-2 space-y-0.5 text-xs text-apagado">
            {p.fontes.map((f) => <li key={f.titulo}>{f.titulo} · {f.periodo}</li>)}
          </ul>
        </div>
        <Botao className="shrink-0 whitespace-nowrap" variante={ehAlvo ? "secundario" : "acento"} onClick={aoAlvo}>{ehAlvo ? "Deixar de ser o alvo" : "Usar como prova-alvo"}</Botao>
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
