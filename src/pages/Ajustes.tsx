import { useEffect, useState } from "react";
import { SecaoVideoaulas } from "../videoaulas/SecaoVideoaulas";
import * as repo from "../db/repo";
import * as bq from "../db/questoes";
import type { Ajustes } from "../db/repo";
import { useBanco, useBancoQuestoes } from "../contexto";
import { Importar } from "./Importar";
import { SecaoApendices, SecaoBanco } from "../components/AtualizarBanco";
import { salvarTema, temaSalvo, type Tema } from "../tema";
import { SecaoAtualizacaoApp } from "../components/AtualizarApp";
import { Botao } from "../components/ui";
import { Tour } from "../tutoriais/Tour";
import { PASSOS } from "../tutoriais/PrimeiroUso";
import type { ProvaDoCalendario } from "../agenda/provas";
import { atualizarProvasDoCalendario, provasGuardadas, RETENCAO_POR_INTENSIDADE } from "../db/provas-cards";

/** Ajustes do app. `importar` abre direto a tela de importar questões (parte do banco de questões). */
export function PaginaAjustes({ importar = false }: { importar?: boolean }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const [a, setA] = useState<Ajustes | null>(null);
  const [importando, setImportando] = useState(importar);
  useEffect(() => { void repo.obterAjustes(db).then(setA); }, [db]);
  if (importando && banco) return <Importar banco={banco} aoVoltar={() => setImportando(false)} />;
  if (!a) return null;
  return (
    <div className="mx-auto max-w-4xl p-8">
      <h1 className="mb-6 text-[32px] font-semibold leading-tight tracking-tight">Ajustes</h1>
      <Aparencia />
      <section className="mb-5 rounded-xl border border-linha bg-superficie p-5">
        <p className="lbl mb-3">Tela de entrada</p>
        <label className="flex items-center gap-3 px-2 text-sm">
          <span className="font-medium">Como te chamar</span>
          <input className="h-9 w-56 rounded-lg border border-borda-campo bg-superficie px-3" placeholder="Seu nome" defaultValue={a.nome}
            onBlur={async (e) => setA(await repo.salvarAjustes(db, { nome: e.target.value.trim() }))} />
        </label>
      </section>
      <section className="mb-5 rounded-xl border border-linha bg-superficie p-5">
        <p className="lbl mb-3">Meta do dia</p>
        <label className="flex items-center gap-3 px-2 text-sm">
          <span className="font-medium">Questões por dia</span>
          <input type="number" min={0} max={500} className="h-9 w-24 rounded-lg border border-borda-campo bg-superficie px-3" value={a.metaQuestoes}
            onChange={async (e) => setA(await repo.salvarAjustes(db, { metaQuestoes: Math.max(0, Math.min(500, Number(e.target.value) || 0)) }))} />
          <span className="text-apagado">O anel do Início soma essa meta aos cards que vencem no dia.</span>
        </label>
      </section>
      <section className="mt-5 rounded-xl border border-linha bg-superficie p-5">
        <p className="lbl mb-3">Flashcards</p>
        <label className="flex cursor-pointer gap-3 rounded-lg px-2 py-2.5 hover:bg-realce">
          <input type="checkbox" className="mt-1 accent-tinta" checked={a.cardsDosErros} onChange={async (e) => setA(await repo.salvarAjustes(db, { cardsDosErros: e.target.checked }))} />
          <span><span className="block font-medium">Criar flashcard das questões que eu errar</span>
            <span className="text-sm text-apagado">Vai para o baralho "Erros de questões". Desligado, você ainda pode criar o card de um erro pelo botão na própria questão. Nos simulados, os cards são criados no fim.</span></span>
        </label>
        <label className="mt-2 flex items-center gap-3 px-2 py-2.5 text-sm">
          <span className="font-medium">Cards novos por dia</span>
          <input type="number" min={0} max={500} className="h-9 w-24 rounded-lg border border-borda-campo bg-superficie px-3" value={a.novosPorDia}
            onChange={async (e) => setA(await repo.salvarAjustes(db, { novosPorDia: Math.max(0, Math.min(500, Number(e.target.value) || 0)) }))} />
        </label>
      </section>
      <SecaoRevisao a={a} setA={setA} />
      <SecaoOcultas a={a} setA={setA} />
      <SecaoVideoaulas />
      <SecaoBanco aoImportar={banco ? () => setImportando(true) : undefined} />
      <SecaoApendices />
      <SecaoAtualizacaoApp />
      <Tutoriais />
    </div>
  );
}

/** Questões com aviso de gabarito (desatualizado ou discutível) e as que o usuário ocultou uma a uma. */
function SecaoOcultas({ a, setA }: { a: Ajustes; setA: (x: Ajustes) => void }) {
  const db = useBanco();
  const banco = useBancoQuestoes();
  const [contagem, setContagem] = useState<{ desatualizadas: number; discutiveis: number } | null>(null);
  const [manuais, setManuais] = useState(0);
  useEffect(() => {
    if (banco) void bq.refsComAviso(banco).then((m) => {
      const tipos = [...m.values()];
      setContagem({ desatualizadas: tipos.filter((t) => t === "gabarito_desatualizado").length, discutiveis: tipos.filter((t) => t === "gabarito_discutivel").length });
    });
    void bq.questoesOcultadas(db).then((l) => setManuais(l.length));
  }, [db, banco]);
  const opcoes: { chave: "ocultarDesatualizadas" | "ocultarDiscutiveis"; nome: string; dica: string; n?: number }[] = [
    { chave: "ocultarDesatualizadas", nome: "Ocultar questões com gabarito desatualizado", n: contagem?.desatualizadas,
      dica: "O gabarito oficial era certo na época, mas a conduta ou a lei mudou (por exemplo, calendário vacinal antigo)." },
    { chave: "ocultarDiscutiveis", nome: "Ocultar questões com gabarito discutível", n: contagem?.discutiveis,
      dica: "O gabarito parece contrariar a fonte atual, ou a questão é ambígua." },
  ];
  return (
    <section className="mt-5 rounded-xl border border-linha bg-superficie p-5">
      <p className="lbl mb-3">Questões com aviso de gabarito</p>
      <p className="mb-2 px-2 text-sm text-apagado">Por padrão, essas questões aparecem com um aviso que explica o motivo e cita a fonte atual. Ocultas, elas saem das listas, simulados e revisões.</p>
      {opcoes.map((o) => (
        <label key={o.chave} className="flex cursor-pointer gap-3 rounded-lg px-2 py-2.5 hover:bg-realce">
          <input type="checkbox" className="mt-1 accent-tinta" checked={a[o.chave]} onChange={async (e) => setA(await repo.salvarAjustes(db, { [o.chave]: e.target.checked }))} />
          <span><span className="block font-medium">{o.nome}{o.n !== undefined && <span className="num font-normal text-apagado"> · {o.n} no banco</span>}</span>
            <span className="text-sm text-apagado">{o.dica}</span></span>
        </label>
      ))}
      <div className="mt-2 flex items-center gap-3 px-2 text-sm">
        <span className="text-apagado">{manuais === 0 ? "Nenhuma questão ocultada por você." : `${manuais} ${manuais === 1 ? "questão ocultada" : "questões ocultadas"} por você, pelo botão "Ocultar esta questão".`}</span>
        {manuais > 0 && <Botao variante="secundario" onClick={async () => { await bq.reexibirTodas(db); setManuais(0); }}>Mostrar de novo</Botao>}
      </div>
    </section>
  );
}

const INTENSIDADES: { id: repo.Intensidade; nome: string; dica: string }[] = [
  { id: "leve", nome: "Leve", dica: "Lembra de cerca de 85% dos cards quando eles voltam. Menos revisões por dia, mais esquecimento." },
  { id: "padrao", nome: "Padrão", dica: "Cerca de 90%. Bom equilíbrio entre carga diária e retenção." },
  { id: "intensiva", nome: "Intensiva", dica: "Cerca de 94%. Mais revisões por dia; use quando a prova está perto ou você tem tempo de sobra." },
];

const dataBr = (iso: string) => iso.split("-").reverse().join("/");

/** Como o app agenda os flashcards: intensidade da revisão e, no semestre, as datas das provas do calendário. */
function SecaoRevisao({ a, setA }: { a: Ajustes; setA: (x: Ajustes) => void }) {
  const db = useBanco();
  const [provas, setProvas] = useState<ProvaDoCalendario[] | null>(null);
  useEffect(() => {
    if (!a.provasGuiamCards) { setProvas(null); return; }
    void provasGuardadas(db).then(setProvas);
    void atualizarProvasDoCalendario(db).then(setProvas).catch(() => undefined);
  }, [db, a.provasGuiamCards]);
  const hoje = repo.dataLocal(new Date());
  const futuras = (provas ?? []).filter((p) => p.data >= hoje);
  return (
    <section className="mt-5 rounded-xl border border-linha bg-superficie p-5">
      <p className="lbl mb-3">Ritmo da revisão</p>
      <div role="radiogroup" aria-label="Intensidade da revisão" className="grid grid-cols-3 gap-3">
        {INTENSIDADES.map((i) => (
          <button key={i.id} role="radio" aria-checked={a.intensidade === i.id} onClick={async () => setA(await repo.salvarAjustes(db, { intensidade: i.id }))}
            className={`rounded-xl border p-3 text-left ${a.intensidade === i.id ? "border-tinta ring-1 ring-tinta" : "border-linha hover:bg-lateral"}`}>
            <span className="block text-sm font-medium">{i.nome} <span className="num text-apagado">{Math.round(RETENCAO_POR_INTENSIDADE[i.id] * 100)}%</span></span>
            <span className="block text-xs text-apagado">{i.dica}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 px-1 text-xs text-apagado">Vale para todos os cards, no semestre e no treino. Na reta final da residência, suba para Intensiva; em semanas corridas, desça para Leve. Os cards já agendados mudam de prazo só na próxima vez que você os responder.</p>
      <label className="mt-4 flex cursor-pointer gap-3 rounded-lg px-2 py-2.5 hover:bg-realce">
        <input type="checkbox" className="mt-1 accent-tinta" checked={a.provasGuiamCards} onChange={async (e) => setA(await repo.salvarAjustes(db, { provasGuiamCards: e.target.checked }))} />
        <span><span className="block font-medium">Usar as datas das provas do semestre para guiar os cards</span>
          <span className="text-sm text-apagado">O app procura na Google Agenda (e nos horários cadastrados) eventos com "prova", "avaliação", "exame" ou "P1/P2" no título e o nome da matéria. Nas 8 semanas antes da prova, os cards dessa matéria sobem a retenção para 92% (95% nas últimas 2 semanas) e voltam a cada no máximo 20% do tempo que falta. Passada a prova, tudo volta ao normal.</span></span>
      </label>
      {a.provasGuiamCards && (
        <div className="mt-2 rounded-lg bg-lateral px-4 py-3 text-sm">
          {provas === null ? "Procurando provas…" : !futuras.length ? (
            <p className="text-apagado">Nenhuma prova encontrada. {a.calendarioIcs ? "Confira se o título do evento tem a palavra \"prova\" e o nome da matéria." : "Cole o endereço da Google Agenda na tela de Início (Horários) ou cadastre a prova como aula avulsa."}</p>
          ) : (
            <ul className="space-y-1">
              {futuras.slice(0, 8).map((p) => (
                <li key={`${p.data}${p.titulo}`} className="flex justify-between gap-3">
                  <span className="truncate">{p.titulo}</span>
                  <span className="num shrink-0 text-apagado">{dataBr(p.data)} · {p.materia ?? "sem matéria: não guia cards"}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Aparencia() {
  const [tema, setTema] = useState<Tema>(temaSalvo());
  const opcoes: [Tema, string, string][] = [["claro", "Claro", "Fundo cinza claro"], ["escuro", "Escuro", "Melhor à noite"], ["sistema", "Igual ao sistema", "Segue o Mac ou o Windows"]];
  return (
    <section className="mb-5 rounded-xl border border-linha bg-superficie p-5">
      <p className="lbl mb-3">Aparência</p>
      <div role="radiogroup" aria-label="Aparência" className="grid grid-cols-3 gap-3">
        {opcoes.map(([id, nome, dica]) => (
          <button key={id} role="radio" aria-checked={tema === id} onClick={() => { salvarTema(id); setTema(id); }}
            className={`rounded-xl border p-3 text-left ${tema === id ? "border-tinta ring-1 ring-tinta" : "border-linha hover:bg-lateral"}`}>
            <span className={`mb-2 flex h-14 overflow-hidden rounded-lg border border-linha`}>
              {id !== "escuro" && <span className="flex flex-1 items-end gap-1 bg-[#E9E8E3] p-2"><span className="h-6 w-3 rounded bg-[#FAFAF8]" /><span className="h-3 flex-1 rounded bg-[#1D1D1B]" /></span>}
              {id !== "claro" && <span className="flex flex-1 items-end gap-1 bg-[#191917] p-2"><span className="h-6 w-3 rounded bg-[#252523]" /><span className="h-3 flex-1 rounded bg-[#ECEAE4]" /></span>}
            </span>
            <span className="block text-sm font-medium">{nome}</span>
            <span className="block text-xs text-apagado">{dica}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Rever os tutoriais de primeiro uso (eles só aparecem sozinhos uma vez). */
function Tutoriais() {
  const [aberto, setAberto] = useState<repo.Tutorial | null>(null);
  const opcoes: [repo.Tutorial, string][] = [["geral", "Visão geral do app"], ["semestre", "Estudo do semestre"], ["treino", "Flashcards e questões"]];
  return (
    <section className="mt-5 rounded-xl border border-linha bg-superficie p-5">
      <h2 className="lbl">Tutoriais</h2>
      <p className="mt-2 text-sm text-apagado">Os tutoriais aparecem sozinhos só na primeira vez. Aqui dá para ver de novo quando quiser.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {opcoes.map(([id, nome]) => <Botao key={id} variante="secundario" onClick={() => setAberto(id)}>{nome}</Botao>)}
      </div>
      {aberto && <Tour passos={PASSOS[aberto]} aoFechar={() => setAberto(null)} />}
    </section>
  );
}
