/** Grandes áreas: agrupam as especialidades da árvore de temas (só para organizar a tela). */
export const AREAS = ["Ciclo básico", "Clínica médica", "Cirurgia", "Pediatria", "Ginecologia e Obstetrícia", "Saúde mental e neuro", "Saúde coletiva e humanidades", "Urgência e outras"] as const;
export type Area = (typeof AREAS)[number];

const DAS_ESPECIALIDADES: Record<Area, string[]> = {
  "Ciclo básico": ["Anatomia", "Bioquímica", "Genética", "Biologia Celular e Histologia", "Embriologia", "Fisiologia", "Imunologia", "Farmacologia", "Microbiologia", "Parasitologia", "Patologia", "Diagnóstico por Imagem e Laboratório", "Semiologia"],
  "Clínica médica": ["Alergia e Imunologia", "Cardiologia", "Dermatologia", "Endocrinologia", "Gastroenterologia", "Hematologia", "Hepatologia", "Infectologia", "Nefrologia", "Pneumologia", "Reumatologia", "Geriatria e Cuidados Paliativos", "Oncologia Clínica"],
  Cirurgia: ["Cirurgia", "Oftalmologia", "Ortopedia", "Otorrinolaringologia"],
  Pediatria: ["Pediatria"],
  "Ginecologia e Obstetrícia": ["Ginecologia", "Obstetrícia"],
  "Saúde mental e neuro": ["Neurologia", "Psiquiatria"],
  "Saúde coletiva e humanidades": ["Medicina Preventiva", "Humanidades e Pesquisa"],
  "Urgência e outras": ["Urgência e Emergência"],
};
const PORNOME = new Map<string, Area>(Object.entries(DAS_ESPECIALIDADES).flatMap(([a, es]) => es.map((e) => [e.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(), a as Area] as const)));

/** Área de uma especialidade; as que não estão na lista (criadas pelo usuário) ficam em "Outras". */
export const areaDaEspecialidade = (nome: string): Area | "Outras" => PORNOME.get(nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()) ?? "Outras";

/** Agrupa itens por área, na ordem de AREAS (as áreas vazias somem). */
export function agruparPorArea<T>(itens: T[], nome: (t: T) => string): { area: string; itens: T[] }[] {
  const grupos = new Map<string, T[]>();
  for (const i of itens) { const a = areaDaEspecialidade(nome(i)); grupos.set(a, [...(grupos.get(a) ?? []), i]); }
  return [...AREAS, "Outras"].filter((a) => grupos.has(a)).map((a) => ({ area: a, itens: grupos.get(a)! }));
}
