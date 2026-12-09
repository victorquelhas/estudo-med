import type { Db } from "./tipos";
import { idInserido, normalizar } from "./repo";
import type { EventoAgenda } from "../agenda/ics";

export interface Horario {
  id: number; semestre_id: number; materia_id: number | null; titulo: string | null;
  dia_semana: number | null; data: string | null; inicio: string; fim: string | null; local: string | null;
}
export type HorarioNovo = Omit<Horario, "id">;

export const NOMES_DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

const hora = (h: string) => { if (!/^\d{1,2}:\d{2}$/.test(h.trim())) throw new Error("Informe a hora como 08:00."); return h.trim().padStart(5, "0"); };

export async function listarHorarios(db: Db, semestreId: number): Promise<(Horario & { materia_nome: string | null })[]> {
  return db.select(
    `SELECT h.*, m.nome AS materia_nome FROM horarios h LEFT JOIN materias m ON m.id = h.materia_id
      WHERE h.semestre_id = ? ORDER BY h.data IS NOT NULL, h.dia_semana, h.data, h.inicio`,
    [semestreId],
  );
}

export async function criarHorario(db: Db, h: HorarioNovo): Promise<number> {
  if (h.dia_semana === null && !h.data) throw new Error("Escolha o dia da semana ou a data.");
  if (!h.materia_id && !h.titulo?.trim()) throw new Error("Escolha a matéria ou dê um nome à aula.");
  const r = await db.execute(
    "INSERT INTO horarios (semestre_id, materia_id, titulo, dia_semana, data, inicio, fim, local) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [h.semestre_id, h.materia_id, h.titulo?.trim() || null, h.dia_semana, h.data || null, hora(h.inicio), h.fim?.trim() ? hora(h.fim) : null, h.local?.trim() || null],
  );
  return idInserido(db, r as { lastInsertId?: number });
}

export async function apagarHorario(db: Db, id: number): Promise<void> {
  await db.execute("DELETE FROM horarios WHERE id = ?", [id]);
}

/** Um compromisso do card "Próximas aulas", venha de onde vier. */
export interface ProximaAula {
  quando: Date;
  /** false: só a data (aula do plano de ensino ou evento de dia inteiro). */
  temHora: boolean;
  fim: Date | null;
  titulo: string;
  materia: string | null;
  local: string | null;
  origem: "horario" | "agenda" | "plano";
}

const emData = (dia: Date, hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), h, m); };
const dataIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Ocorrências dos horários cadastrados entre de e ate (inclusive o dia de ate). */
export function horariosEntre(hs: (Horario & { materia_nome: string | null })[], de: Date, ate: Date): ProximaAula[] {
  const saida: ProximaAula[] = [];
  const inicioDia = new Date(de.getFullYear(), de.getMonth(), de.getDate());
  for (let d = new Date(inicioDia); d <= ate; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    for (const h of hs) {
      if (h.data ? h.data !== dataIso(d) : h.dia_semana !== d.getDay()) continue;
      const quando = emData(d, h.inicio);
      const fim = h.fim ? emData(d, h.fim) : null;
      if ((fim ?? quando) < de) continue; // já acabou hoje
      saida.push({ quando, temHora: true, fim, titulo: h.titulo || h.materia_nome || "Aula", materia: h.materia_nome, local: h.local, origem: "horario" });
    }
  }
  return saida;
}

/** Evento da agenda ligado à matéria cujo nome aparece no título (ex.: "Aula de Pneumologia - Sala 3"). */
export function materiaDoEvento(titulo: string, materias: { nome: string }[]): string | null {
  const limpo = (x: string) => ` ${normalizar(x).replace(/[^a-z0-9]+/g, " ").trim()} `;
  const t = limpo(titulo);
  const achada = [...materias].sort((a, b) => b.nome.length - a.nome.length).find((m) => limpo(m.nome).trim().length >= 3 && t.includes(limpo(m.nome)));
  return achada?.nome ?? null;
}

export function eventosComoAulas(evs: EventoAgenda[], materias: { nome: string }[]): ProximaAula[] {
  return evs.map((e) => ({ quando: e.inicio, temHora: !e.diaInteiro, fim: e.fim, titulo: e.titulo || "Evento", materia: materiaDoEvento(e.titulo, materias), local: e.local || null, origem: "agenda" as const }));
}

/** Junta tudo em ordem; aula do plano no mesmo dia e matéria de um horário vira o assunto dele. */
export function juntarProximas(horarios: ProximaAula[], agenda: ProximaAula[], plano: ProximaAula[]): ProximaAula[] {
  const todos = [...horarios, ...agenda];
  const assunto: ProximaAula[] = [];
  for (const p of plano) {
    const par = todos.find((x) => x.materia && x.materia === p.materia && dataIso(x.quando) === dataIso(p.quando));
    if (par) par.titulo = par.titulo === par.materia ? p.titulo : `${par.titulo} · ${p.titulo}`;
    else assunto.push(p);
  }
  return [...todos, ...assunto].sort((a, b) => a.quando.getTime() - b.quando.getTime() || Number(b.temHora) - Number(a.temHora));
}
