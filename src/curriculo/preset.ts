import type { Db } from "../db/tipos";
import { criarMateria, listarTopicos, listarTopicosDaMateria, ligarTopico, normalizar, obterMateria } from "../db/repo";
import ufmg from "./ufmg-medicina.json";

/**
 * Presets de período: o currículo de um curso (disciplinas por período, com os temas de cada uma)
 * no formato de arquivo "estudo-med/presets-periodos". Aplicar um período cria as matérias do semestre
 * com os temas principais já ligados; os temas de apoio ficam como sugestão na aba Temas.
 */

export const FORMATO_PERIODOS = "estudo-med/presets-periodos";

export type Papel = "principal" | "apoio";
export interface TemaDaDisciplina { tema: string; papel: Papel }
export interface SubMateria { nome: string; temas: TemaDaDisciplina[] }
export interface Disciplina {
  codigo: string;
  nome: string;
  ch?: number;
  tipo: "obrigatoria" | "optativa" | "livre";
  ementa?: string;
  temas: TemaDaDisciplina[];
  /** Divisão por rodízio (ex.: Clínica Médica V em Cardiologia, Endocrinologia…). */
  submaterias?: SubMateria[];
}
export interface Periodo { numero: number; nome?: string; disciplinas: Disciplina[] }
export interface Curriculo {
  id: string;
  instituicao: string;
  curso: string;
  versao?: string;
  nome?: string;
  conferido_em?: string;
  fonte?: string;
}
export interface ArquivoPeriodos { formato: string; versao: number; curriculo: Curriculo; periodos: Periodo[]; optativas: Disciplina[] }
export interface PresetPeriodos extends ArquivoPeriodos { origem: "app" | "usuario" }

export const PRESETS_DO_APP: ArquivoPeriodos[] = [ufmg as ArquivoPeriodos];

export const nomeDoCurriculo = (c: Curriculo) => c.nome ?? [c.instituicao, c.curso, c.versao && `(${c.versao})`].filter(Boolean).join(" ");

const texto = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

function lerTemas(v: unknown): TemaDaDisciplina[] {
  if (!Array.isArray(v)) return [];
  return v.map((t) => (typeof t === "string" ? { tema: t, papel: "principal" as Papel } : { tema: texto((t as TemaDaDisciplina)?.tema), papel: (t as TemaDaDisciplina)?.papel === "apoio" ? "apoio" as Papel : "principal" as Papel }))
    .filter((t) => t.tema.includes("›")).map((t) => ({ ...t, tema: t.tema.normalize("NFC") }));
}

function lerDisciplina(v: unknown, tipoPadrao: Disciplina["tipo"]): Disciplina | null {
  const d = v as Partial<Disciplina> | null;
  const nome = texto(d?.nome);
  if (!nome) return null;
  const subs = Array.isArray(d?.submaterias) ? d!.submaterias.map((s) => ({ nome: texto(s?.nome), temas: lerTemas(s?.temas) })).filter((s) => s.nome) : undefined;
  return {
    codigo: texto(d?.codigo), nome, ch: typeof d?.ch === "number" ? d.ch : undefined,
    tipo: d?.tipo === "optativa" || d?.tipo === "livre" || d?.tipo === "obrigatoria" ? d.tipo : tipoPadrao,
    ementa: texto(d?.ementa) || undefined, temas: lerTemas(d?.temas), submaterias: subs?.length ? subs : undefined,
  };
}

/** Lê um arquivo de presets de período (JSON) e confere o mínimo: currículo com id e ao menos um período com disciplinas. */
export function lerArquivoPeriodos(conteudo: string): ArquivoPeriodos {
  let j: Partial<ArquivoPeriodos>;
  try { j = JSON.parse(conteudo); } catch { throw new Error("O arquivo não é um JSON válido."); }
  if (j.formato && j.formato !== FORMATO_PERIODOS) throw new Error(`Este arquivo é de outro tipo (${j.formato}), não um preset de período.`);
  const c = (j.curriculo ?? {}) as Partial<Curriculo>;
  const instituicao = texto(c.instituicao), curso = texto(c.curso) || "Medicina";
  const id = texto(c.id) || normalizar(`${instituicao} ${curso} ${texto(c.versao)}`).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!id) throw new Error("O preset precisa dizer a instituição (curriculo.instituicao).");
  const periodos = (Array.isArray(j.periodos) ? j.periodos : []).map((p) => ({
    numero: Number(p?.numero) || 0, nome: texto(p?.nome) || undefined,
    disciplinas: (Array.isArray(p?.disciplinas) ? p.disciplinas : []).map((d) => lerDisciplina(d, "obrigatoria")).filter((d): d is Disciplina => !!d),
  })).filter((p) => p.disciplinas.length);
  if (!periodos.length) throw new Error("O preset não tem nenhum período com disciplinas.");
  const optativas = (Array.isArray(j.optativas) ? j.optativas : []).map((d) => lerDisciplina(d, "optativa")).filter((d): d is Disciplina => !!d);
  return {
    formato: FORMATO_PERIODOS, versao: 1,
    curriculo: { id, instituicao, curso, versao: texto(c.versao) || undefined, nome: texto(c.nome) || undefined, conferido_em: texto(c.conferido_em) || undefined, fonte: texto(c.fonte) || undefined },
    periodos, optativas,
  };
}

/** Texto do arquivo para exportar (sem o campo origem, que é só do app). */
export function arquivoDePeriodos(p: ArquivoPeriodos): string {
  const { formato, versao, curriculo, periodos, optativas } = p;
  return JSON.stringify({ formato, versao, curriculo, periodos, optativas }, null, 1);
}

/** Presets do app e do usuário (o do usuário com o mesmo id substitui o do app na lista). */
export async function listarPresetsPeriodos(db: Db): Promise<PresetPeriodos[]> {
  const doUsuario = (await db.select<{ dados: string }>("SELECT dados FROM presets_periodos ORDER BY atualizado_em DESC"))
    .map((l) => ({ ...lerArquivoPeriodos(l.dados), origem: "usuario" as const }));
  const ids = new Set(doUsuario.map((p) => p.curriculo.id));
  return [...doUsuario, ...PRESETS_DO_APP.filter((p) => !ids.has(p.curriculo.id)).map((p) => ({ ...p, origem: "app" as const }))];
}

export async function salvarPresetPeriodos(db: Db, p: ArquivoPeriodos): Promise<void> {
  const limpo = lerArquivoPeriodos(arquivoDePeriodos(p));
  await db.execute(
    "INSERT INTO presets_periodos (chave, dados) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET dados = excluded.dados, atualizado_em = CURRENT_TIMESTAMP",
    [limpo.curriculo.id, arquivoDePeriodos(limpo)],
  );
}

export async function apagarPresetPeriodos(db: Db, id: string): Promise<void> {
  await db.execute("DELETE FROM presets_periodos WHERE chave = ?", [id]);
}

/** Todas as disciplinas de um preset (obrigatórias de todos os períodos e optativas), com o período de cada uma. */
export function disciplinasDoPreset(p: ArquivoPeriodos): (Disciplina & { periodo: number | null })[] {
  return [...p.periodos.flatMap((per) => per.disciplinas.map((d) => ({ ...d, periodo: per.numero }))), ...p.optativas.map((d) => ({ ...d, periodo: null }))];
}

/** Mapa caminho normalizado "especialidade|tema" → id do tópico no app. */
async function idsDosTemas(db: Db): Promise<Map<string, number>> {
  const todos = await listarTopicos(db);
  const raiz = new Map(todos.filter((t) => t.pai_id === null).map((t) => [t.id, t.nome]));
  return new Map(todos.filter((t) => t.pai_id !== null && raiz.has(t.pai_id)).map((t) => [`${normalizar(raiz.get(t.pai_id!)!)}|${normalizar(t.nome)}`, t.id]));
}
const chave = (caminho: string) => { const [e, t] = caminho.split("›").map((x) => x.trim()); return `${normalizar(e)}|${normalizar(t ?? "")}`; };

/** Quantos temas de uma lista existem na árvore do app (os outros são ignorados ao aplicar). */
export async function temasConhecidos(db: Db, temas: TemaDaDisciplina[]): Promise<TemaDaDisciplina[]> {
  const ids = await idsDosTemas(db);
  return temas.filter((t) => ids.has(chave(t.tema)));
}

export interface EscolhaDisciplina {
  disciplina: Disciplina;
  /** Criar uma matéria por rodízio (quando a disciplina tem submaterias). */
  dividir: boolean;
  /** Nome editado pelo usuário (opcional). */
  nome?: string;
}

/**
 * Cria as matérias escolhidas no semestre, com os temas principais ligados. Disciplinas com
 * rodízio podem virar uma matéria por rodízio ("Clínica Médica V – Cardiologia"). Devolve os ids criados.
 */
export async function aplicarDisciplinas(db: Db, semestreId: number, curriculoId: string, escolhas: EscolhaDisciplina[]): Promise<number[]> {
  const ids = await idsDosTemas(db);
  const raizes = new Map((await listarTopicos(db)).filter((t) => t.pai_id === null).map((t) => [normalizar(t.nome), t.id]));
  const criadas: number[] = [];
  const criar = async (nome: string, codigo: string, grupo: string | null, temas: TemaDaDisciplina[]) => {
    const principais = temas.filter((t) => t.papel === "principal");
    // Especialidade da matéria: a que tem mais temas principais.
    const conta = new Map<string, number>();
    for (const t of principais) { const e = normalizar(t.tema.split("›")[0]); conta.set(e, (conta.get(e) ?? 0) + 1); }
    const esp = [...conta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const id = await criarMateria(db, semestreId, nome, esp ? raizes.get(esp) ?? null : null);
    await db.execute("UPDATE materias SET codigo = ?, curriculo = ?, grupo = ? WHERE id = ?", [codigo || null, curriculoId, grupo, id]);
    for (const t of principais) { const tid = ids.get(chave(t.tema)); if (tid) await ligarTopico(db, id, tid); }
    criadas.push(id);
  };
  for (const { disciplina: d, dividir, nome } of escolhas) {
    const base = (nome ?? d.nome).trim() || d.nome;
    if (dividir && d.submaterias?.length) {
      const grupo = [d.codigo, base].filter(Boolean).join(" ");
      for (const s of d.submaterias) await criar(`${base} – ${s.nome}`, d.codigo, grupo, s.temas);
    } else await criar(base, d.codigo, null, d.temas);
  }
  return criadas;
}

/** Temas de apoio da disciplina da matéria que ainda não estão ligados (a lista "Sugeridos" da aba Temas). */
export async function sugestoesDaMateria(db: Db, materiaId: number): Promise<{ topicoId: number; caminho: string }[]> {
  const m = await obterMateria(db, materiaId);
  if (!m?.codigo) return [];
  const preset = (await listarPresetsPeriodos(db)).find((p) => p.curriculo.id === m.curriculo) ?? (await listarPresetsPeriodos(db))[0];
  const d = preset && disciplinasDoPreset(preset).find((x) => x.codigo === m.codigo);
  if (!d) return [];
  // Numa sub-matéria, só os temas do rodízio dela.
  const sub = m.grupo ? d.submaterias?.find((s) => m.nome.endsWith(`– ${s.nome}`)) : undefined;
  const temas = sub ? sub.temas : d.temas;
  const ids = await idsDosTemas(db);
  const ligados = new Set((await listarTopicosDaMateria(db, materiaId)).map((t) => t.topico_id));
  return temas.filter((t) => t.papel === "apoio").map((t) => ({ topicoId: ids.get(chave(t.tema)) ?? 0, caminho: t.tema }))
    .filter((t) => t.topicoId && !ligados.has(t.topicoId));
}

/**
 * Transforma as matérias de um semestre num preset do usuário (um período), para guardar a
 * versão personalizada e reaplicar ou exportar depois.
 */
export async function presetDoSemestre(db: Db, semestreId: number, curriculo: Curriculo, numero: number): Promise<ArquivoPeriodos> {
  const materias = await db.select<{ id: number; nome: string; codigo: string | null; grupo: string | null }>(
    "SELECT id, nome, codigo, grupo FROM materias WHERE semestre_id = ? ORDER BY nome COLLATE NOCASE", [semestreId]);
  const disciplinas: Disciplina[] = [];
  const grupos = new Map<string, Disciplina>();
  for (const m of materias) {
    const temas = (await listarTopicosDaMateria(db, m.id)).filter((t) => t.caminho.includes(" › ")).map((t) => ({ tema: t.caminho, papel: "principal" as Papel }));
    if (m.grupo) {
      const [cod, ...resto] = m.grupo.split(" ");
      let g = grupos.get(m.grupo);
      if (!g) { g = { codigo: m.codigo ?? cod, nome: m.codigo ? resto.join(" ") : m.grupo, tipo: "obrigatoria", temas: [], submaterias: [] }; grupos.set(m.grupo, g); disciplinas.push(g); }
      g.submaterias!.push({ nome: m.nome.split("– ").pop()!.trim(), temas });
      g.temas.push(...temas.filter((t) => !g!.temas.some((x) => x.tema === t.tema)));
    } else disciplinas.push({ codigo: m.codigo ?? "", nome: m.nome, tipo: m.codigo ? "obrigatoria" : "livre", temas });
  }
  return { formato: FORMATO_PERIODOS, versao: 1, curriculo, periodos: [{ numero, disciplinas }], optativas: [] };
}

/** Junta um período novo a um preset do usuário (substitui o período de mesmo número). */
export function comPeriodo(base: ArquivoPeriodos, novo: Periodo): ArquivoPeriodos {
  const periodos = [...base.periodos.filter((p) => p.numero !== novo.numero), novo].sort((a, b) => a.numero - b.numero);
  return { ...base, periodos };
}


/**
 * Guarda o período montado pelo usuário dentro do preset base: as disciplinas que vieram do
 * currículo mantêm a ementa, a carga horária e os temas de apoio (que alimentam os "Sugeridos").
 */
export function mesclarComBase(base: ArquivoPeriodos, novo: Periodo): ArquivoPeriodos {
  const porCodigo = new Map(disciplinasDoPreset(base).filter((d) => d.codigo).map((d) => [d.codigo, d]));
  const juntar = (temas: TemaDaDisciplina[], daBase: TemaDaDisciplina[] | undefined) =>
    [...temas, ...(daBase ?? []).filter((t) => t.papel === "apoio" && !temas.some((x) => x.tema === t.tema))];
  const disciplinas = novo.disciplinas.map((d) => {
    const b = porCodigo.get(d.codigo);
    if (!b) return d;
    return {
      ...d, tipo: b.tipo, ch: b.ch, ementa: b.ementa,
      temas: juntar(d.temas, b.temas),
      submaterias: d.submaterias?.map((s) => ({ ...s, temas: juntar(s.temas, b.submaterias?.find((x) => x.nome === s.nome)?.temas) })),
    };
  });
  return comPeriodo(base, { ...novo, disciplinas });
}
