import { useCallback, useEffect, useState } from "react";
import * as ag from "../db/agenda";
import * as repo from "../db/repo";
import { eventosEntre, linkDaAgenda } from "../agenda/ics";
import { lerTextoUrl } from "../db/tauri";
import { useAcao, useBanco } from "../contexto";
import { Botao, Campo, Erro, Selecao } from "./ui";

const CACHE = "agenda-ics";

/** Texto da agenda: baixa no máximo a cada 30 min; sem internet, usa a última cópia. */
async function textoDaAgenda(url: string, forcar = false): Promise<{ texto: string; quando: number } | null> {
  const guardado = JSON.parse(localStorage.getItem(CACHE) ?? "null") as { url: string; texto: string; quando: number } | null;
  const valido = guardado?.url === url ? guardado : null;
  if (valido && !forcar && Date.now() - valido.quando < 30 * 60000) return valido;
  try {
    const texto = await lerTextoUrl(linkDaAgenda(url));
    if (!/BEGIN:VCALENDAR/.test(texto)) throw new Error("O link não devolveu uma agenda (.ics). Use o \"Endereço secreto no formato iCal\".");
    const novo = { url, texto, quando: Date.now() };
    localStorage.setItem(CACHE, JSON.stringify(novo));
    return novo;
  } catch (e) {
    if (valido && !forcar) return valido;
    throw e;
  }
}

const rotuloDia = (d: Date, hoje: Date) => {
  const dias = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()).getTime()) / 86400000);
  if (dias === 0) return "Hoje";
  if (dias === 1) return "Amanhã";
  const t = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const hhmm = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Card "Próximas aulas" do Início: horários cadastrados, Google Agenda e datas do plano de ensino. */
export function ProximasAulas({ semestreId, materias, plano, aoContar }: {
  semestreId: number; materias: { id: number; nome: string }[]; plano: ag.ProximaAula[]; aoContar?: (n: number) => void;
}) {
  const db = useBanco();
  const [itens, setItens] = useState<ag.ProximaAula[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);

  const carregar = useCallback(async (forcar = false) => {
    const agora = new Date();
    const ate = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 7, 23, 59);
    const horarios = ag.horariosEntre(await ag.listarHorarios(db, semestreId), agora, ate);
    let agenda: ag.ProximaAula[] = [];
    const { calendarioIcs } = await repo.obterAjustes(db);
    setAviso(null);
    if (calendarioIcs) {
      try {
        const r = await textoDaAgenda(calendarioIcs, forcar);
        if (r) agenda = ag.eventosComoAulas(eventosEntre(r.texto, new Date(agora.getTime() - 3 * 3600000), ate), materias)
          .filter((e) => (e.fim ?? e.quando) >= agora || (!e.temHora && e.quando.toDateString() === agora.toDateString()));
      } catch (e) {
        setAviso(`Não consegui ler a Google Agenda: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const tudo = ag.juntarProximas(horarios, agenda, plano.map((p) => ({ ...p })));
    setItens(tudo);
    aoContar?.(tudo.length);
  }, [db, semestreId, materias, plano]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void carregar(); }, [carregar]);

  const hoje = new Date();
  const lista = (itens ?? []).slice(0, 8);
  return (
    <section className="rounded-2xl border border-linha bg-superficie p-5">
      <div className="mb-3 flex items-center justify-between">
        <p className="lbl">Próximas aulas</p>
        <button className="text-xs font-medium text-tinta-2 hover:underline" onClick={() => setEditando(true)}>Horários</button>
      </div>
      {aviso && <p className="mb-2 text-xs text-acento-texto">{aviso}</p>}
      {itens && !lista.length ? (
        <div className="text-sm text-apagado">
          <p>Nenhuma aula nos próximos 7 dias.</p>
          <button className="mt-3 h-9 rounded-lg bg-tinta px-3 text-sm font-medium text-superficie" onClick={() => setEditando(true)}>Adicionar horários</button>
          <p className="mt-2 text-xs">Cadastre a grade da semana ou ligue a Google Agenda. As datas do plano de ensino também aparecem aqui.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {lista.map((t, i) => (
            <li key={i} className="flex gap-3">
              <span className="w-[78px] shrink-0 whitespace-nowrap text-xs leading-tight">
                <span className="block font-semibold text-acento-texto">{rotuloDia(t.quando, hoje)}</span>
                {t.temHora && <span className="num block text-apagado">{hhmm(t.quando)}{t.fim ? `–${hhmm(t.fim)}` : ""}</span>}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{t.titulo}</span>
                <span className="block truncate text-xs text-apagado">
                  {[t.materia && t.materia !== t.titulo ? t.materia : null, t.local, t.origem === "agenda" ? "Google Agenda" : null].filter(Boolean).join(" · ") || (t.origem === "plano" ? "Plano de ensino" : "")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editando && <EditorHorarios semestreId={semestreId} materias={materias} aoFechar={() => { setEditando(false); void carregar(true); }} />}
    </section>
  );
}

/** Janela para cadastrar a grade de aulas e ligar a Google Agenda. */
function EditorHorarios({ semestreId, materias, aoFechar }: { semestreId: number; materias: { id: number; nome: string }[]; aoFechar: () => void }) {
  const db = useBanco();
  const { erro, rodar } = useAcao();
  const [lista, setLista] = useState<Awaited<ReturnType<typeof ag.listarHorarios>>>([]);
  const [materia, setMateria] = useState<string>(materias[0] ? String(materias[0].id) : "outra");
  const [titulo, setTitulo] = useState("");
  const [repete, setRepete] = useState(true);
  const [dia, setDia] = useState(1);
  const [data, setData] = useState("");
  const [inicio, setInicio] = useState("08:00");
  const [fim, setFim] = useState("10:00");
  const [local, setLocal] = useState("");
  const [ics, setIcs] = useState("");
  const [estadoIcs, setEstadoIcs] = useState<string | null>(null);

  const carregar = useCallback(async () => setLista(await ag.listarHorarios(db, semestreId)), [db, semestreId]);
  useEffect(() => { void carregar(); void repo.obterAjustes(db).then((a) => setIcs(a.calendarioIcs)); }, [carregar, db]);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === "Escape") aoFechar(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [aoFechar]);

  const adicionar = () => rodar(async () => {
    await ag.criarHorario(db, { semestre_id: semestreId, materia_id: materia === "outra" ? null : Number(materia), titulo: materia === "outra" ? titulo : null, dia_semana: repete ? dia : null, data: repete ? null : data, inicio, fim, local });
    setLocal(""); setTitulo("");
    await carregar();
  });
  const salvarIcs = () => rodar(async () => {
    const url = ics.trim();
    await repo.salvarAjustes(db, { calendarioIcs: url });
    if (!url) { setEstadoIcs("Google Agenda desligada."); return; }
    setEstadoIcs("Lendo a agenda…");
    try {
      const r = await textoDaAgenda(url, true);
      const n = r ? eventosEntre(r.texto, new Date(), new Date(Date.now() + 7 * 86400000)).length : 0;
      setEstadoIcs(`Agenda ligada: ${n} ${n === 1 ? "evento" : "eventos"} nos próximos 7 dias.`);
    } catch (e) {
      setEstadoIcs(null);
      throw e;
    }
  });

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-6" onClick={aoFechar}>
      <div role="dialog" aria-modal="true" aria-label="Horários das aulas" className="max-h-full w-full max-w-2xl overflow-y-auto rounded-2xl border border-linha bg-superficie p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">Horários das aulas</h2>
            <p className="text-sm text-apagado">Aparecem em "Próximas aulas", no Início. Valem para este semestre.</p>
          </div>
          <Botao variante="fantasma" onClick={aoFechar}>Fechar</Botao>
        </div>

        <p className="lbl mb-2">Grade da semana</p>
        {lista.length ? (
          <ul className="mb-4 divide-y divide-linha-suave rounded-xl border border-linha">
            {lista.map((h) => (
              <li key={h.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-28 shrink-0 font-medium">{h.data ? h.data.split("-").reverse().join("/") : ag.NOMES_DIAS[h.dia_semana!]}</span>
                <span className="num w-24 shrink-0 text-apagado">{h.inicio}{h.fim ? `–${h.fim}` : ""}</span>
                <span className="min-w-0 flex-1 truncate">{h.titulo || h.materia_nome}{h.local ? <span className="text-apagado"> · {h.local}</span> : null}</span>
                <button className="text-xs text-apagado hover:text-acento-texto" onClick={() => rodar(async () => { await ag.apagarHorario(db, h.id); await carregar(); })}>Remover</button>
              </li>
            ))}
          </ul>
        ) : <p className="mb-4 text-sm text-apagado">Nenhum horário ainda.</p>}

        <div className="mb-6 grid grid-cols-6 gap-2 rounded-xl bg-lateral p-3">
          <Selecao className="col-span-3" value={materia} onChange={(e) => setMateria(e.target.value)} aria-label="Matéria">
            {materias.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            <option value="outra">Outra (monitoria, prova, ambulatório…)</option>
          </Selecao>
          {materia === "outra" ? <Campo className="col-span-3" placeholder="Nome" value={titulo} onChange={(e) => setTitulo(e.target.value)} /> : <Campo className="col-span-3" placeholder="Local (opcional)" value={local} onChange={(e) => setLocal(e.target.value)} />}
          <Selecao className="col-span-2" value={repete ? "semana" : "data"} onChange={(e) => setRepete(e.target.value === "semana")} aria-label="Repetição">
            <option value="semana">Toda semana</option>
            <option value="data">Só uma vez</option>
          </Selecao>
          {repete
            ? <Selecao className="col-span-2" value={dia} onChange={(e) => setDia(Number(e.target.value))} aria-label="Dia da semana">{ag.NOMES_DIAS.map((n, i) => <option key={i} value={i}>{n}</option>)}</Selecao>
            : <Campo className="col-span-2" type="date" value={data} onChange={(e) => setData(e.target.value)} aria-label="Data" />}
          <Campo className="col-span-1" type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} aria-label="Começa" />
          <Campo className="col-span-1" type="time" value={fim} onChange={(e) => setFim(e.target.value)} aria-label="Termina" />
          {materia === "outra" && <Campo className="col-span-4" placeholder="Local (opcional)" value={local} onChange={(e) => setLocal(e.target.value)} />}
          <Botao className={materia === "outra" ? "col-span-2" : "col-span-6"} onClick={adicionar}>Adicionar horário</Botao>
        </div>

        <p className="lbl mb-2">Google Agenda</p>
        <p className="mb-2 text-sm text-tinta-2">
          Na Google Agenda do computador: Configurações › clique na agenda das aulas › "Integrar agenda" › copie o <b>Endereço secreto no formato iCal</b> e cole aqui.
          Os eventos dos próximos 7 dias aparecem no Início, ligados à matéria quando o nome dela está no título.
        </p>
        <div className="flex gap-2">
          <Campo className="flex-1" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" value={ics} onChange={(e) => setIcs(e.target.value)} />
          <Botao variante="secundario" onClick={salvarIcs}>{ics.trim() ? "Ligar e sincronizar" : "Salvar"}</Botao>
        </div>
        {estadoIcs && <p className="mt-2 text-xs text-apagado">{estadoIcs}</p>}
        <p className="mt-1 text-xs text-apagado">O endereço secreto dá acesso de leitura à agenda: ele fica só neste computador.</p>
        <Erro mensagem={erro} />
      </div>
    </div>
  );
}
