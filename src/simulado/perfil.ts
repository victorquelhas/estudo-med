/** Perfil de incidência de uma prova-alvo (formato de src/db/presets-provas.json). */
export interface Tema { nome: string; percentual: number; especialidade?: string }
export interface Area {
  area: string;
  peso: number;                 // % da prova (soma das áreas é normalizada)
  especialidades: string[];     // nomes das especialidades-raiz da árvore de tópicos
  temas: Tema[];
  assuntosTop: string[];
}
export interface Destaque {
  nome: string;
  especialidade: string;
  palavras: string[];           // trechos (sem acento) que identificam o tema; "" = a especialidade toda
  tipo: "incidencia" | "acimaMedia" | "menosIncidente";
  valor: number;                // % da prova, % acima da média nacional, ou % da prova (baixo)
}
export interface BancaIrma { sigla: string; nome: string; similaridade: number | null; motivo: string }
export interface Fonte { titulo: string; periodo: string; arquivo: string }
export interface PerfilProva {
  id: string;
  nome: string;
  instituicao: string;
  siglasNoBanco: string[];
  fontes: Fonte[];
  areas: Area[];
  destaques: Destaque[];
  bancasIrmas: BancaIrma[];
  notas: string[];
  /** Peso nacional de cada especialidade, para dividir o que o guia da prova não detalha. */
  pesoBase?: Record<string, number>;
  /** Simulado de várias provas: os perfis originais, para os pesos por tema. */
  componentes?: PerfilProva[];
}
