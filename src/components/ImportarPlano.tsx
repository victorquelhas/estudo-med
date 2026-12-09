import { useState } from "react";
import { useAcao, useBanco } from "../contexto";
import * as repo from "../db/repo";
import { extrairPlano, type SugestaoMateria } from "../plano/extrair";
import { linhasDoPdf } from "../importar/pdf";
import { textoDaLinha } from "../importar/estrategia";
import { Botao, Campo, Erro, Selecao } from "./ui";

interface Escolha {
  usar: boolean;
  nome: string;
  especialidade: string;
  topicos: { id: number; nome: string; especialidade: string; linha: string; usar: boolean }[];
  novos: { nome: string; usar: boolean }[];
}

/** Lê o plano de estudos (PDF ou texto colado), sugere matérias e subtemas e deixa o usuário escolher o que entra. */
export function ImportarPlano({ semestreId, aoTerminar }: { semestreId: number; aoTerminar: () => Promise<void> }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [texto, setTexto] = useState("");
  const [lendo, setLendo] = useState(false);
  const [escolhas, setEscolhas] = useState<Escolha[] | null>(null);
  const [especialidades, setEspecialidades] = useState<{ id: number; nome: string }[]>([]);

  const analisar = (t: string) => rodar(async () => {
    const todos = await repo.listarTopicos(db);
    const esps = todos.filter((x) => x.pai_id === null);
    const nomeEsp = new Map(esps.map((e) => [e.id, e.nome]));
    const temas = todos.filter((x) => x.pai_id !== null && nomeEsp.has(x.pai_id)).map((x) => ({ id: x.id, nome: x.nome, especialidade: nomeEsp.get(x.pai_id!)! }));
    setEspecialidades(esps);
    const sug: SugestaoMateria[] = extrairPlano(t, temas, esps.map((e) => e.nome));
    if (!sug.length) throw new Error("Não achei matérias nem temas conhecidos nesse plano. Confira o texto ou cole só a parte do conteúdo programático.");
    setEscolhas(sug.map((s) => ({
      usar: true, nome: s.nome, especialidade: s.especialidade ?? "",
      topicos: s.topicos.map((x) => ({ ...x, usar: true })),
      novos: s.semTema.map((n) => ({ nome: n, usar: false })),
    })));
  });

  const lerPdf = (arq: File) => rodar(async () => {
    setLendo(true);
    try {
      const paginas = await linhasDoPdf(await arq.arrayBuffer());
      const t = paginas.flat().map((l) => textoDaLinha(l)).join("\n");
      setTexto(t);
      await analisar(t);
    } finally { setLendo(false); }
  });

  const mudar = (i: number, f: (e: Escolha) => Escolha) => setEscolhas((es) => es && es.map((e, j) => (j === i ? f(e) : e)));

  const adicionar = () => rodar(async () => {
    for (const e of escolhas ?? []) {
      if (!e.usar || !e.nome.trim()) continue;
      const esp = especialidades.find((x) => x.nome === e.especialidade);
      const id = await repo.criarMateria(db, semestreId, e.nome.trim(), esp?.id ?? null);
      for (const t of e.topicos) if (t.usar) await repo.ligarTopico(db, id, t.id);
      for (const n of e.novos) if (n.usar && n.nome.trim()) await repo.criarTopicoNaMateria(db, id, n.nome.trim());
    }
    await aoTerminar();
  });

  if (!escolhas) return (
    <section className="space-y-3 rounded-xl border border-linha bg-superficie p-5">
      <div>
        <h3 className="text-[15px] font-semibold">Importar plano de estudos</h3>
        <p className="text-sm text-tinta-2">Envie o PDF do plano de ensino ou cole o conteúdo programático. O app sugere as matérias e os temas do banco que aparecem nelas; você escolhe o que entra.</p>
      </div>
      <div className="flex items-center gap-2">
        <label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-contorno px-3.5 text-sm hover:bg-realce">
          {lendo ? "Lendo o PDF…" : "Escolher PDF"}
          <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => e.target.files?.[0] && lerPdf(e.target.files[0])} />
        </label>
        <span className="text-sm text-apagado">ou cole abaixo</span>
      </div>
      <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={8} placeholder={"CARDIOLOGIA\n1. Insuficiência cardíaca\n2. Arritmias\n\nPNEUMOLOGIA\n..."}
        className="w-full rounded-lg border border-contorno bg-superficie p-3 text-sm" />
      <Erro mensagem={erro} />
      <Botao disabled={!texto.trim()} onClick={() => analisar(texto)}>Ler plano</Botao>
    </section>
  );

  const total = escolhas.filter((e) => e.usar).length;
  return (
    <section className="space-y-3 rounded-xl border border-linha bg-superficie p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-semibold">Matérias sugeridas</h3>
        <Botao variante="fantasma" onClick={() => setEscolhas(null)}>Voltar ao texto</Botao>
      </div>
      <ul className="space-y-3">
        {escolhas.map((e, i) => (
          <li key={i} className={`rounded-lg border border-linha-suave p-3 ${e.usar ? "" : "opacity-50"}`}>
            <div className="flex items-center gap-2">
              <input type="checkbox" className="accent-tinta" checked={e.usar} onChange={() => mudar(i, (x) => ({ ...x, usar: !x.usar }))} />
              <Campo className="flex-1 font-semibold" value={e.nome} onChange={(ev) => mudar(i, (x) => ({ ...x, nome: ev.target.value }))} />
              <Selecao value={e.especialidade} onChange={(ev) => mudar(i, (x) => ({ ...x, especialidade: ev.target.value }))}>
                <option value="">Sem especialidade</option>
                {especialidades.map((s) => <option key={s.id}>{s.nome}</option>)}
              </Selecao>
            </div>
            {e.usar && (
              <div className="mt-2 space-y-0.5 pl-6 text-sm">
                {e.topicos.map((t, k) => (
                  <label key={t.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-realce">
                    <input type="checkbox" className="accent-tinta" checked={t.usar} onChange={() => mudar(i, (x) => ({ ...x, topicos: x.topicos.map((y, z) => (z === k ? { ...y, usar: !y.usar } : y)) }))} />
                    <span className="flex-1">{t.especialidade} › {t.nome}</span>
                    {t.linha && <span className="max-w-[45%] truncate text-xs text-apagado" title={t.linha}>“{t.linha}”</span>}
                  </label>
                ))}
                {e.novos.length > 0 && <p className="lbl pt-2">Sem tema no banco: marque para criar como tema novo</p>}
                {e.novos.map((n, k) => (
                  <label key={k} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-realce">
                    <input type="checkbox" className="accent-tinta" checked={n.usar} onChange={() => mudar(i, (x) => ({ ...x, novos: x.novos.map((y, z) => (z === k ? { ...y, usar: !y.usar } : y)) }))} />
                    <span className="flex-1 text-tinta-2">{n.nome}</span>
                  </label>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <Erro mensagem={erro} />
      <Botao disabled={!total} onClick={adicionar}>Adicionar {total} {total === 1 ? "matéria" : "matérias"} ao semestre</Botao>
    </section>
  );
}
