import { normalizar } from "../db/repo";
import { eventosEntre } from "./ics";
import { materiaDoEvento } from "../db/agenda";

/** Uma prova do semestre achada no calendário (ou nos horários cadastrados). */
export interface ProvaDoCalendario {
  /** AAAA-MM-DD */
  data: string;
  titulo: string;
  /** Matéria cujo nome aparece no título; sem ela a prova não guia nenhum card. */
  materia: string | null;
}

const PALAVRAS_DE_PROVA = /\b(prova|avaliacao|exame|teste|osce|recuperacao|segunda chamada|p[1-4]|ap[1-4])\b/;

/** O título do evento parece uma prova? ("Prova de Pneumologia", "P2 Cardio", "Avaliação final") */
export const pareceProva = (titulo: string) => PALAVRAS_DE_PROVA.test(normalizar(titulo).replace(/[^a-z0-9]+/g, " "));

const dataIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Provas entre duas datas num texto .ics. Cada prova aparece uma vez por dia. */
export function provasDoTexto(texto: string, de: Date, ate: Date, materias: { nome: string }[]): ProvaDoCalendario[] {
  const vistas = new Set<string>();
  const provas: ProvaDoCalendario[] = [];
  for (const e of eventosEntre(texto, de, ate)) {
    if (!pareceProva(e.titulo)) continue;
    const data = dataIso(e.inicio);
    const chave = `${data}|${e.titulo}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    provas.push({ data, titulo: e.titulo, materia: materiaDoEvento(e.titulo, materias) });
  }
  return provas.sort((a, b) => a.data.localeCompare(b.data));
}
