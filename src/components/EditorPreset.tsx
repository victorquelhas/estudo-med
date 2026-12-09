import { useEffect, useMemo, useState } from "react";
import { useAcao, useBanco, useBancoQuestoes } from "../contexto";
import * as repo from "../db/repo";
import type { BancaIrma, PerfilProva } from "../simulado/perfil";
import { perfilDoEditor, pesosEmPercentual } from "../provas/arquivo";
import { Botao, Campo, Erro } from "./ui";

/** Cria ou edita um preset de prova: nome, siglas da banca no banco de questões, peso de cada especialidade e bancas irmãs. */
export function EditorPreset({ base, idExistente, aoSalvar, aoCancelar }: { base: PerfilProva | null; idExistente?: string; aoSalvar: (provaId: number) => void; aoCancelar: () => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const { erro, rodar } = useAcao();
  const [especialidades, setEspecialidades] = useState<string[]>([]);
  const [bancas, setBancas] = useState<{ banca: string; n: number }[]>([]);
  const [nome, setNome] = useState(idExistente ? base?.nome ?? "" : base ? `${base.nome} (meu)` : "");
  const [instituicao, setInstituicao] = useState(base?.instituicao ?? "");
  const [siglas, setSiglas] = useState<string[]>(base?.siglasNoBanco ?? []);
  const [pesos, setPesos] = useState<Record<string, string>>(() => base ? Object.fromEntries(Object.entries(pesosEmPercentual(base)).map(([e, v]) => [e, String(v)])) : {});
  const [irmas, setIrmas] = useState<BancaIrma[]>(base?.bancasIrmas ?? []);
  const [notas, setNotas] = useState((base?.notas ?? []).join("\n"));
  const [novaSigla, setNovaSigla] = useState("");

  useEffect(() => { void repo.listarEspecialidades(db).then((l) => setEspecialidades(l.map((e) => e.nome))); }, [db]);
  useEffect(() => {
    if (banco) void banco.select<{ banca: string; n: number }>("SELECT banca, COUNT(*) AS n FROM questoes WHERE banca IS NOT NULL AND banca <> '' GROUP BY banca ORDER BY n DESC").then(setBancas);
  }, [banco]);

  const numeros = useMemo(() => Object.fromEntries(Object.entries(pesos).map(([e, v]) => [e, Number(v.replace(",", ".")) || 0])), [pesos]);
  const soma = Object.values(numeros).reduce((s, v) => s + v, 0);
  const nDaBanca = (s: string) => bancas.find((b) => b.banca === s)?.n;

  const salvar = () => rodar(async () => {
    if (!nome.trim()) throw new Error("Dê um nome ao preset.");
    if (soma <= 0) throw new Error("Dê peso a pelo menos uma especialidade.");
    const id = idExistente ?? await repo.idLivreDePreset(db, nome.trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "prova");
    const perfil = perfilDoEditor(base, { id, nome, instituicao, siglasNoBanco: siglas, pesos: numeros, bancasIrmas: irmas, notas: notas.split("\n").map((n) => n.trim()).filter(Boolean) });
    const r = await repo.salvarProvaUsuario(db, perfil);
    aoSalvar(r.id);
  });

  const addSigla = (s: string) => { const v = s.trim().toUpperCase(); if (v && !siglas.includes(v)) setSiglas([...siglas, v]); setNovaSigla(""); };

  return (
    <section className="min-w-0 flex-1 space-y-5">
      <datalist id="bancas-do-banco">{bancas.map((b) => <option key={b.banca} value={b.banca}>{b.n} questões</option>)}</datalist>
      <div className="space-y-3 rounded-xl border border-linha bg-superficie p-5">
        <p className="lbl">{idExistente ? "Editar preset" : base ? `Novo preset a partir de ${base.nome}` : "Novo preset"}</p>
        <div className="grid grid-cols-2 gap-2">
          <Campo placeholder="Nome (ex.: SES-DF)" value={nome} onChange={(e) => setNome(e.target.value)} />
          <Campo placeholder="Instituição (opcional)" value={instituicao} onChange={(e) => setInstituicao(e.target.value)} />
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">Siglas da banca no banco de questões</p>
          <div className="flex flex-wrap items-center gap-2">
            {siglas.map((s) => (
              <span key={s} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-contorno pl-3 pr-1 text-sm">
                {s} <span className="num text-xs text-apagado">{nDaBanca(s) ?? 0}</span>
                <button className="h-6 w-6 rounded-full text-apagado hover:bg-realce" title="Tirar" onClick={() => setSiglas(siglas.filter((x) => x !== s))}>×</button>
              </span>
            ))}
            <Campo className="w-48" list="bancas-do-banco" placeholder="Adicionar sigla" value={novaSigla} onChange={(e) => setNovaSigla(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addSigla(novaSigla)} />
            <Botao variante="secundario" disabled={!novaSigla.trim()} onClick={() => addSigla(novaSigla)}>Adicionar</Botao>
          </div>
          <p className="mt-1 text-xs text-apagado">São as questões que contam como "da própria prova" no simulado.</p>
        </div>
      </div>

      <div className="rounded-xl border border-linha bg-superficie p-5">
        <div className="mb-3 flex items-baseline justify-between">
          <h3 className="font-semibold">Peso de cada especialidade (% da prova)</h3>
          <span className={`num text-sm ${Math.abs(soma - 100) < 0.5 ? "text-apagado" : "text-acento-texto"}`}>Soma: {soma.toFixed(1)}%{Math.abs(soma - 100) >= 0.5 && soma > 0 ? " (o app ajusta para 100%)" : ""}</span>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
          {especialidades.map((e) => (
            <label key={e} className="grid grid-cols-[1fr_5rem] items-center gap-3 text-sm">
              <span>{e}</span>
              <Campo inputMode="decimal" className="num text-right" placeholder="0" value={pesos[e] ?? ""} onChange={(ev) => setPesos({ ...pesos, [e]: ev.target.value })} />
            </label>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-linha bg-superficie p-5">
        <h3 className="mb-1 font-semibold">Bancas irmãs</h3>
        <p className="mb-2 text-xs text-apagado">Quando faltar questão da própria banca, o simulado completa com estas, na ordem da lista.</p>
        <ul className="space-y-1.5">
          {irmas.map((b, i) => (
            <li key={i} className="grid grid-cols-[9rem_1fr_6rem_auto] items-center gap-2">
              <Campo list="bancas-do-banco" value={b.sigla} placeholder="Sigla" onChange={(e) => setIrmas(irmas.map((x, j) => (j === i ? { ...x, sigla: e.target.value.toUpperCase(), nome: x.nome || e.target.value } : x)))} />
              <Campo value={b.motivo} placeholder="Por que é parecida (opcional)" onChange={(e) => setIrmas(irmas.map((x, j) => (j === i ? { ...x, motivo: e.target.value } : x)))} />
              <Campo inputMode="decimal" className="num text-right" placeholder="% parec." value={b.similaridade ?? ""} onChange={(e) => setIrmas(irmas.map((x, j) => (j === i ? { ...x, similaridade: e.target.value ? Number(e.target.value.replace(",", ".")) || null : null } : x)))} />
              <Botao variante="fantasma" onClick={() => setIrmas(irmas.filter((_, j) => j !== i))}>Tirar</Botao>
            </li>
          ))}
        </ul>
        <Botao variante="secundario" className="mt-2" onClick={() => setIrmas([...irmas, { sigla: "", nome: "", similaridade: null, motivo: "" }])}>Adicionar banca irmã</Botao>
      </div>

      <div className="rounded-xl border border-linha bg-superficie p-5">
        <h3 className="mb-2 font-semibold">Notas</h3>
        <textarea rows={3} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Uma por linha (fonte dos números, ano da prova…)" className="w-full rounded-lg border border-contorno bg-superficie p-3 text-sm" />
        {base && base.areas.some((a) => a.temas.length) && <p className="mt-1 text-xs text-apagado">Os temas mais cobrados do preset original continuam valendo.</p>}
      </div>

      <Erro mensagem={erro} />
      <div className="flex gap-2">
        <Botao variante="acento" onClick={salvar}>Salvar preset</Botao>
        <Botao variante="fantasma" onClick={aoCancelar}>Cancelar</Botao>
      </div>
    </section>
  );
}
