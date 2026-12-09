import { useState, type DragEvent } from "react";
import * as repo from "../db/repo";
import * as bq from "../db/questoes";
import type { Db } from "../db/tipos";
import { useAcao, useBanco } from "../contexto";
import { Botao, Campo, Erro } from "../components/ui";
import { lerTextoColado, normalizarBanca, type QuestaoNova } from "../importar/colar";
import { bancaAnoDoArquivo, lerPaginas } from "../importar/estrategia";
import { linhasDoPdf } from "../importar/pdf";

type Aba = "pdf" | "colar" | "formulario" | "print";
type Tema = { especialidade: string; topico: string };

/** Tela "Importar questões": PDF, texto colado ou formulário. Tudo entra com origem = usuário. */
export function Importar({ banco, aoVoltar }: { banco: Db; aoVoltar: () => void }) {
  const { erro, setErro, rodar } = useAcao();
  const [aba, setAba] = useState<Aba>("pdf");
  const [lidas, setLidas] = useState<QuestaoNova[]>([]);
  const [fonte, setFonte] = useState("");
  const [banca, setBanca] = useState("");
  const [ano, setAno] = useState("");
  const [temas, setTemas] = useState<Tema[]>([]);
  const [resultado, setResultado] = useState<bq.ResultadoImportacao | null>(null);
  const [lendo, setLendo] = useState(false);

  const definirLidas = (qs: QuestaoNova[], nomeFonte: string, b?: string | null, a?: number | null) => {
    setLidas(qs); setFonte(nomeFonte); setResultado(null);
    setBanca(b ?? qs.find((q) => q.banca)?.banca ?? ""); setAno(String(a ?? qs.find((q) => q.ano)?.ano ?? ""));
    if (!qs.length) setErro("Não encontrei questões nesse conteúdo.");
  };

  const lerPdf = (arq: File) => rodar(async () => {
    setLendo(true);
    try {
      const { banca: b, ano: a } = bancaAnoDoArquivo(arq.name);
      const qs = lerPaginas(await linhasDoPdf(await arq.arrayBuffer()), b, a);
      definirLidas(qs, arq.name, b, a);
    } finally { setLendo(false); }
  });

  const importar = () => rodar(async () => {
    const b = banca.trim() ? normalizarBanca(banca) : null;
    const a = /^\d{4}$/.test(ano.trim()) ? Number(ano) : null;
    const qs = lidas.map((q) => ({ ...q, banca: q.banca ?? b, ano: q.ano ?? a }));
    // Banca e ano digitados valem para todas, mesmo as que vieram com outro valor do arquivo.
    if (b || a) for (const q of qs) { if (b) q.banca = b; if (a) q.ano = a; }
    setResultado(await bq.importarQuestoes(banco, qs, { fonte: fonte || aba, topicos: temas }));
    setLidas([]);
  });

  const comGabarito = lidas.filter((q) => q.gabarito).length;

  return (
    <div className="mx-auto max-w-4xl p-8">
      <div className="mb-4"><Botao variante="fantasma" onClick={aoVoltar}>← Questões</Botao></div>
      <h1 className="text-[32px] font-semibold leading-tight tracking-tight">Importar questões</h1>
      <p className="mb-5 text-sm text-apagado">As questões entram no seu banco marcadas como suas. Questões que já existem (mesmo código ou mesmo enunciado) são puladas.</p>

      <div className="mb-4 flex gap-2">
        {([["pdf", "PDF"], ["colar", "Colar texto"], ["formulario", "Formulário"], ["print", "Print"]] as [Aba, string][]).map(([id, r]) => (
          <button key={id} onClick={() => { setAba(id); setLidas([]); setResultado(null); setErro(null); }} aria-pressed={aba === id}
            className={`h-9 rounded-full px-4 text-sm ${aba === id ? "bg-tinta text-superficie" : "border border-borda-campo hover:bg-realce"}`}>{r}</button>
        ))}
      </div>

      <div className="rounded-xl border border-linha bg-superficie p-5">
        {aba === "pdf" && <AreaPdf lendo={lendo} aoArquivo={lerPdf} />}
        {aba === "colar" && <AreaColar aoLer={(t) => definirLidas(lerTextoColado(t), "colado")} />}
        {aba === "formulario" && <Formulario aoPronto={(q) => definirLidas([q], "formulário")} />}
        {aba === "print" && (
          <p className="text-sm text-apagado">
            Ler questões de um print precisa do Claude (internet e uma chave da API). Fica para quando a chave estiver configurada em Ajustes; o resto desta tela funciona sem internet.
          </p>
        )}
        <div className="mt-3"><Erro mensagem={erro} /></div>
      </div>

      {lidas.length > 0 && (
        <div className="mt-5 space-y-4 rounded-xl border border-linha bg-superficie p-5">
          <p className="font-semibold">{lidas.length} {lidas.length === 1 ? "questão encontrada" : "questões encontradas"} <span className="font-normal text-apagado">· {comGabarito} com gabarito</span></p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm"><span className="lbl">Banca</span><Campo value={banca} onChange={(e) => setBanca(e.target.value)} placeholder="ex.: USP RP" /></label>
            <label className="flex items-center gap-2 text-sm"><span className="lbl">Ano</span><Campo className="w-24" value={ano} onChange={(e) => setAno(e.target.value)} placeholder="2024" /></label>
          </div>
          <div>
            <p className="lbl mb-1">Tema (opcional, vale para todas)</p>
            <BuscaTema temas={temas} setTemas={setTemas} />
          </div>
          <ol className="max-h-80 space-y-2 overflow-auto text-sm">
            {lidas.map((q, i) => (
              <li key={i} className="rounded-lg border border-linha-suave px-3 py-2">
                <p className="line-clamp-2">{q.enunciado}</p>
                <p className="mt-1 text-xs text-apagado">{q.alternativas.length ? `${q.alternativas.length} alternativas` : "Discursiva"} · gabarito {q.gabarito ?? "—"}{q.codigoExt ? ` · código ${q.codigoExt}` : ""}</p>
              </li>
            ))}
          </ol>
          <Botao variante="acento" onClick={importar}>Importar {lidas.length} {lidas.length === 1 ? "questão" : "questões"}</Botao>
        </div>
      )}

      {resultado && (
        <p className="mt-5 rounded-xl border border-acerto/30 bg-acerto/10 px-4 py-3 text-sm">
          {resultado.novas} {resultado.novas === 1 ? "questão nova entrou" : "questões novas entraram"} no banco{resultado.duplicadas ? `; ${resultado.duplicadas} já existiam e foram puladas` : ""}.
        </p>
      )}
    </div>
  );
}

function AreaPdf({ lendo, aoArquivo }: { lendo: boolean; aoArquivo: (f: File) => void }) {
  const [sobre, setSobre] = useState(false);
  const soltar = (e: DragEvent) => {
    e.preventDefault(); setSobre(false);
    const f = [...e.dataTransfer.files].find((x) => x.name.toLowerCase().endsWith(".pdf"));
    if (f) aoArquivo(f);
  };
  return (
    <label onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)} onDrop={soltar}
      className={`flex h-40 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed text-sm ${sobre ? "border-tinta bg-realce" : "border-borda-campo text-apagado"}`}>
      {lendo ? "Lendo o PDF…" : <>Arraste um PDF aqui ou <span className="font-medium text-tinta underline">escolha o arquivo</span>
        <span className="mt-1 text-xs">Cadernos da Estratégia são lidos com gabarito e código; outros PDFs, pelo texto.</span></>}
      <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => e.target.files?.[0] && aoArquivo(e.target.files[0])} />
    </label>
  );
}

function AreaColar({ aoLer }: { aoLer: (t: string) => void }) {
  const [t, setT] = useState("");
  return (
    <div className="space-y-3">
      <textarea value={t} onChange={(e) => setT(e.target.value)} rows={10}
        placeholder={"(USP-RP 2023)\nEnunciado da questão…\nA) primeira alternativa\nB) segunda\n…\nGabarito: B\n\nVárias questões: separe com \"Questão 2\" ou duas linhas em branco."}
        className="w-full rounded-lg border border-borda-campo bg-superficie p-3 text-sm outline-none focus:border-tinta" />
      <Botao disabled={!t.trim()} onClick={() => aoLer(t)}>Ler questões</Botao>
    </div>
  );
}

function Formulario({ aoPronto }: { aoPronto: (q: QuestaoNova) => void }) {
  const [enunciado, setEnunciado] = useState("");
  const [alts, setAlts] = useState(["", "", "", "", ""]);
  const [gabarito, setGabarito] = useState<string | null>(null);
  const letras = ["A", "B", "C", "D", "E"];
  const alternativas = alts.map((texto, i) => ({ letra: letras[i], texto: texto.trim() })).filter((a) => a.texto);
  return (
    <div className="space-y-3">
      <textarea value={enunciado} onChange={(e) => setEnunciado(e.target.value)} rows={5} placeholder="Enunciado"
        className="w-full rounded-lg border border-borda-campo bg-superficie p-3 text-sm outline-none focus:border-tinta" />
      {alts.map((a, i) => (
        <div key={i} className="flex items-center gap-2">
          <button title="Marcar como certa" onClick={() => setGabarito(letras[i])}
            className={`h-8 w-8 shrink-0 rounded-full text-sm font-semibold ${gabarito === letras[i] ? "bg-acerto text-white" : "border border-borda-campo"}`}>{letras[i]}</button>
          <Campo className="flex-1" value={a} onChange={(e) => setAlts(alts.map((x, k) => (k === i ? e.target.value : x)))} placeholder={i < 2 ? "Alternativa" : "Alternativa (opcional)"} />
        </div>
      ))}
      <p className="text-xs text-apagado">Toque na letra para marcar o gabarito. Sem alternativas, a questão entra como discursiva.</p>
      <Botao disabled={!enunciado.trim()} onClick={() => aoPronto({ enunciado: enunciado.trim(), alternativas, gabarito, banca: null, ano: null })}>Revisar</Botao>
    </div>
  );
}

export function BuscaTema({ temas, setTemas }: { temas: Tema[]; setTemas: (t: Tema[]) => void }) {
  const db = useBanco();
  const [termo, setTermo] = useState("");
  const [res, setRes] = useState<{ id: number; nome: string; caminho: string; pai_id: number | null }[]>([]);
  const buscar = async (v: string) => { setTermo(v); setRes(v.trim().length < 2 ? [] : await repo.buscarTopicos(db, v, 10)); };
  return (
    <div>
      <Campo className="w-full" placeholder="Buscar tema ou especialidade (ex.: arritmias, cardiologia)" value={termo} onChange={(e) => void buscar(e.target.value)} />
      {res.length > 0 && (
        <ul className="mt-1 rounded-lg border border-linha bg-superficie p-1 text-sm">
          {res.map((t) => (
            <li key={t.id}>
              <button className="w-full rounded-md px-2 py-1.5 text-left hover:bg-realce" onClick={() => {
                const [especialidade, topico = ""] = t.caminho.split(" › ");
                if (!temas.some((x) => x.especialidade === especialidade && x.topico === topico)) setTemas([...temas, { especialidade, topico }]);
                setTermo(""); setRes([]);
              }}>{t.caminho}{t.pai_id === null && <span className="text-apagado"> (especialidade inteira)</span>}</button>
            </li>
          ))}
        </ul>
      )}
      {temas.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {temas.map((t) => (
            <span key={t.especialidade + t.topico} className="inline-flex h-8 items-center gap-2 rounded-full bg-tinta pl-3.5 pr-2 text-sm text-superficie">
              {t.topico || t.especialidade} {t.topico && <span className="opacity-60">{t.especialidade}</span>}
              <button aria-label="Tirar" className="h-5 w-5 rounded-full hover:bg-tinta-2" onClick={() => setTemas(temas.filter((x) => x !== t))}>×</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
