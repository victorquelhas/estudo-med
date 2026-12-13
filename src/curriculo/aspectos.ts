/**
 * Aspectos: agrupam as tags finas das questões ("Quadro clínico", "Apresentação Clínica",
 * "Tratamento medicamentoso"…) em poucos grupos, para filtrar sem depender da grafia de cada tag.
 * Tags que são só o nome de uma especialidade ou de um assunto específico ficam sem aspecto.
 */
export const ASPECTOS = ["Quadro clínico", "Diagnóstico", "Tratamento", "Prevenção", "Epidemiologia e fatores de risco", "Etiologia e fisiopatologia", "Classificação e definição", "Complicações e prognóstico", "Conduta e seguimento", "Saúde pública e políticas"] as const;
export type Aspecto = (typeof ASPECTOS)[number];

const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const REGRAS: [Aspecto, RegExp][] = [
  ["Tratamento", /\b(tratamento|terapeutic|terapia|medicamento|farmacolog|cirurgico|indicac|contraindicac|profilaxia)/],
  ["Diagnóstico", /\b(diagnostic|exames? |exame$|complementares|criterios|propedeutic|estadiamento|rastreamento)/],
  ["Quadro clínico", /\b(quadro clinico|apresentacao clinica|manifestac|sinais|sintomas|exame fisico)/],
  ["Complicações e prognóstico", /\b(complicac|prognostico|sequela)/],
  ["Etiologia e fisiopatologia", /\b(etiolog|fisiopatolog|agentes etiologicos|patogenese|causas)/],
  ["Epidemiologia e fatores de risco", /\b(epidemiolog|fatores? de risco|incidencia|prevalencia)/],
  ["Prevenção", /\b(prevencao|vacina|imunizac)/],
  ["Classificação e definição", /\b(classificac|definic|conceito|introducao)/],
  ["Conduta e seguimento", /\b(conduta|seguimento|manejo|acompanhamento)/],
  ["Saúde pública e políticas", /\b(sus\b|atencao primaria|aps\b|pnab|vigilancia|politica nacional|saude da familia)/],
];

/** Aspecto de uma tag, ou null quando ela não é de nenhum aspecto. */
export function aspectoDaTag(tag: string): Aspecto | null {
  const t = sem(tag);
  return REGRAS.find(([, re]) => re.test(t))?.[0] ?? null;
}

/** Aspectos presentes numa lista de tags, na ordem de ASPECTOS. */
export const aspectosDasTags = (tags: string[]): Aspecto[] => ASPECTOS.filter((a) => tags.some((t) => aspectoDaTag(t) === a));
