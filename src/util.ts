/** Porcentagem inteira de a em f (0 quando f é 0). */
export const pct = (a: number, f: number) => (f ? Math.round((a / f) * 100) : 0);

/** "1 matéria", "3 matérias". */
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Avisa a barra lateral e o App que o semestre ou as matérias mudaram. */
export const avisarSemestreMudou = () => window.dispatchEvent(new Event("semestre-mudou"));
