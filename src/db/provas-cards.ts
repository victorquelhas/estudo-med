import type { Db } from "./tipos";
import type { ProvaDoCalendario } from "../agenda/provas";
import { cardsDaMateria } from "./materias";
import { listarMaterias, obterSemestreAtual, normalizar, obterAjustes } from "./repo";
import type { Intensidade } from "./repo";
import { listarHorarios } from "./agenda";
import { pareceProva, provasDoTexto } from "../agenda/provas";

/** Retenção-alvo de cada intensidade de revisão. */
export const RETENCAO_POR_INTENSIDADE: Record<Intensidade, number> = { leve: 0.85, padrao: 0.9, intensiva: 0.94 };
export const retencaoDaIntensidade = (i: Intensidade | undefined) => RETENCAO_POR_INTENSIDADE[i ?? "padrao"] ?? 0.9;

/**
 * Ajuste do agendamento perto de uma prova. Nas 8 semanas antes sobe a retenção-alvo (92%; 95% nas
 * 2 últimas) e o intervalo máximo vira 20% do tempo que falta (mínimo 1 dia), para o card passar
 * várias vezes antes da prova. Passada a prova, ou com mais de um ano pela frente, nada muda.
 */
export function ajusteDaProva(diasAteProva: number, retencaoBase: number): { retencao: number; intervaloMaximo: number } | null {
  if (diasAteProva < 1 || diasAteProva > 365) return null;
  const retencao = diasAteProva <= 14 ? Math.max(retencaoBase, 0.95) : diasAteProva <= 56 ? Math.max(retencaoBase, 0.92) : retencaoBase;
  return { retencao, intervaloMaximo: Math.max(1, Math.round(diasAteProva * 0.2)) };
}

const CHAVE = "provas_calendario";

export async function provasGuardadas(db: Db): Promise<ProvaDoCalendario[]> {
  const [c] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = ?", [CHAVE]);
  return c ? (JSON.parse(c.valor) as ProvaDoCalendario[]) : [];
}

async function guardarProvas(db: Db, provas: ProvaDoCalendario[]): Promise<void> {
  await db.execute("INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", [CHAVE, JSON.stringify(provas)]);
}

const dataIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const diasEntre = (hoje: Date, iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return Math.round((new Date(a, m - 1, d).getTime() - new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()).getTime()) / 86400000);
};

/**
 * Procura as provas dos próximos 12 meses na Google Agenda (.ics) e nos horários cadastrados do semestre
 * atual e guarda o resultado. Sem internet, usa a última cópia da agenda; sem agenda, só os horários.
 */
export async function atualizarProvasDoCalendario(db: Db, agora = new Date(), lerAgenda: (url: string) => Promise<{ texto: string } | null> = async (url) => (await import("../agenda/leitura")).textoDaAgenda(url)): Promise<ProvaDoCalendario[]> {
  const semestre = await obterSemestreAtual(db);
  const materias = semestre ? await listarMaterias(db, semestre.id) : [];
  const ate = new Date(agora.getFullYear() + 1, agora.getMonth(), agora.getDate());
  const provas: ProvaDoCalendario[] = [];
  const { calendarioIcs } = await obterAjustes(db);
  if (calendarioIcs) {
    try {
      const r = await lerAgenda(calendarioIcs);
      if (r) provas.push(...provasDoTexto(r.texto, new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()), ate, materias));
    } catch { /* sem agenda agora: ficam as provas dos horários */ }
  }
  if (semestre) {
    for (const h of await listarHorarios(db, semestre.id)) {
      const nome = h.titulo || h.materia_nome || "";
      if (h.data && pareceProva(nome) && h.data >= dataIso(agora) && !provas.some((p) => p.data === h.data && p.materia === h.materia_nome)) {
        provas.push({ data: h.data, titulo: nome, materia: h.materia_nome ?? materias.find((m) => normalizar(nome).includes(normalizar(m.nome)))?.nome ?? null });
      }
    }
  }
  provas.sort((a, b) => a.data.localeCompare(b.data));
  await guardarProvas(db, provas);
  return provas;
}

/** A prova mais próxima (ainda por vir) de uma matéria que tem o card, e quantos dias faltam. */
export async function provaDoCard(db: Db, guid: string, agora = new Date()): Promise<{ prova: ProvaDoCalendario; dias: number } | null> {
  const futuras = (await provasGuardadas(db)).filter((p) => p.materia && diasEntre(agora, p.data) >= 1);
  if (!futuras.length) return null;
  const materias = await db.select<{ id: number; nome: string }>("SELECT id, nome FROM materias");
  const cache = new Map<number, Set<string>>();
  for (const p of futuras) {
    for (const m of materias.filter((x) => normalizar(x.nome) === normalizar(p.materia!))) {
      let guids = cache.get(m.id);
      if (!guids) { guids = new Set((await cardsDaMateria(db, m.id)).map((c) => c.guid)); cache.set(m.id, guids); }
      if (guids.has(guid)) return { prova: p, dias: diasEntre(agora, p.data) };
    }
  }
  return null;
}
