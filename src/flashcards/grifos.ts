/**
 * Enunciado de questão pronto para a frente de um card no estilo Osler: texto limpo, com os dados
 * que decidem a questão grifados (<mark>) e a pergunta em negrito. Tudo por regras simples, sem IA.
 */

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Conserta o que a extração do PDF deixa no texto: "anti- inflamatório", espaço antes do ponto, espaços duplos. */
export function limparEnunciado(t: string): string {
  return t
    .replace(/\r/g, "")
    .replace(/([a-zà-ú])- (?=[a-zà-ú])/g, "$1-")
    .replace(/[ \t]+([.,;:?!])(?=\s|$)/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const UNIDADES = "mmHg|bpm|irpm|ipm|rpm|mg\\/dL|g\\/dL|mEq\\/L|mmol\\/L|U\\/L|UI\\/L|ng\\/mL|pg\\/mL|mcg\\/dL|µg\\/dL|mL\\/min|mL\\/h|mL\\/kg\\/h|cmH2O|°C|ºC|kg\\/m²|kg\\/m2|%|cm|mm|kg|g|mL|L|mg|mcg|UI|U|semanas?|mil\\/mm³|\\/mm³|\\/mm3";

/** Trechos que costumam decidir a questão. Cada regra pega o trecho inteiro a grifar. */
const REGRAS: RegExp[] = [
  // Idade e fase da vida.
  /\b\d{1,3}\s*(?:anos?|meses|mês|dias|semanas|horas)\s+(?:de\s+(?:idade|vida))\b/gi,
  /\b\d{1,3}\s*(?:anos?|meses)\b(?!\s+(?:atrás|antes|depois|após))/gi,
  /\b(?:rec[ée]m[- ]nascid[oa]|RN\b|lactente|pré-escolar|escolar|adolescente|idos[oa]|gestante|primigesta|primigrávida|multípara|nulípara|puérpera|primípara)\b/gi,
  /\b(?:idade gestacional|IG)\s*(?:de\s*)?\d{1,2}\s*(?:semanas|sem)(?:\s*e\s*\d\s*dias?)?/gi,
  /\b\d{1,2}\s*semanas(?:\s*e\s*\d\s*dias?)?\s+de\s+(?:gestação|gravidez|idade gestacional)/gi,
  /\b\d{1,2}\s*semanas(?:\s*e\s*\d\s*dias?)?/gi,
  /\bG\d+\s*P\d+(?:\s*A\d+)?\b/g,
  /\bsexo\s+(?:feminino|masculino)\b/gi,
  // Tempo de evolução.
  /\bhá\s+(?:\d+|um|uma|dois|duas|três|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta|cerca de \d+|mais de \d+|poucos|alguns)\s+(?:minutos|horas|dias|semanas|meses|anos|hora|dia|semana|mês|ano)\b/gi,
  // Sinais vitais e exames com valor.
  new RegExp(`\\b(?:PA|PAS|PAD|PAM|FC|FR|SatO2|SpO2|Sat|SO2|Tax|Temp|Tº|T|Hb|Ht|Hto|Plaquetas|Leucócitos|Glicemia|HbA1c|Creatinina|Cr|Ureia|K|Na|pH|PaO2|PaCO2|HCO3|BE|Lactato|PCR|VHS|TSH|T4L|INR|TTPa|Troponina|BNP|Albumina|Bilirrubinas?|BT|BD|AST|ALT|TGO|TGP|FA|GGT|Lipase|Amilase|IMC|Peso|Altura|Glasgow|ECG)\\s*(?:de|=|:)?\\s*[<>≥≤]?\\s*\\d+(?:[.,]\\d+)?(?:\\s*(?:x|×|\\/)\\s*\\d+(?:[.,]\\d+)?)?(?:\\s*(?:${UNIDADES}))?(?![\\w])`, "g"),
  new RegExp(`\\b(?:pressão arterial(?: sistólica| diastólica| média)?|frequência (?:cardíaca|respiratória)|saturação(?: de O2| de oxigênio| periférica de oxigênio)?|temperatura(?: axilar)?|glicemia(?: de jejum| capilar)?)\\s*(?:de|=|:)?\\s*[<>≥≤]?\\s*\\d+(?:[.,]\\d+)?(?:\\s*(?:x|×|\\/)\\s*\\d+(?:[.,]\\d+)?)?(?:\\s*(?:${UNIDADES}))?(?![\\w])`, "gi"),
  new RegExp(`\\b\\d+(?:[.,]\\d+)?(?:\\s*(?:x|×)\\s*\\d+(?:[.,]\\d+)?)?\\s*(?:mmHg|bpm|irpm|ipm|mg\\/dL|g\\/dL|mEq\\/L|mmol\\/L|U\\/L|UI\\/L|ng\\/mL|°C|ºC|kg\\/m²|mil\\/mm³|\\/mm³|cmH2O)(?![\\w])`, "gi"),
  // Comorbidades, hábitos e uso de remédio.
  /\b(?:portador[a]?|antecedentes?|hist[óo]ria(?:\s+(?:pr[ée]via|pessoal|familiar))?|diagn[óo]stico\s+pr[ée]vio|em uso(?:\s+contínuo|\s+regular)?)\s+de\s+[^.,;:()]{3,60}(?![\wà-úÀ-Ú])/gi,
  /\b(?:diab[ée]tic[oa]|hipertens[oa]|tabagista|ex-tabagista|fumante|etilista|ex-etilista|obes[oa]|cirr[óo]tic[oa]|asm[áa]tic[oa]|imunossuprimid[oa]|transplantad[oa]|usuári[oa] de (?:drogas|crack|cocaína|álcool)|HIV(?:\s*positivo|\+)?|soropositiv[oa]|dialític[oa]|em diálise|acamad[oa]|institucionalizad[oa])\b/gi,
  /\b(?:diabetes(?: mellitus)?(?: tipo [12I]+)?|DM\s?[12]?|HAS|DPOC|ICC|IC|DRC|doença renal crônica|insuficiência (?:cardíaca|renal|hepática)(?: crônica)?|cirrose|enxaqueca com aura|epilepsia|lúpus|LES|artrite reumatoide|fibrilação atrial|FA crônica|AVC prévio|IAM prévio|neoplasia|câncer de \w+)\b/g,
  /\b(?:carga tabágica|tabagismo)\s*(?:de|=)?\s*\d+[^.,;()]{0,20}/gi,
  // Negativas que mudam a resposta.
  /\b(?:EXCETO|INCORRETA|INCORRETO|FALSA|FALSO|NÃO)\b/g,
];

type Faixa = [number, number];

/** Faixas a grifar, sem sobreposição (a mais longa ganha). */
export function faixasDeGrifo(texto: string): Faixa[] {
  const todas: Faixa[] = [];
  for (const r of REGRAS) for (const m of texto.matchAll(r)) {
    const ini = m.index!, fim = ini + m[0].trimEnd().length;
    if (fim > ini) todas.push([ini, fim]);
  }
  todas.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const juntas: Faixa[] = [];
  for (const f of todas) {
    const ult = juntas[juntas.length - 1];
    if (ult && f[0] <= ult[1]) ult[1] = Math.max(ult[1], f[1]);
    else juntas.push([...f]);
  }
  return juntas;
}

/** Onde começa a pergunta: a última frase do enunciado (quando há mais de uma). */
export function inicioDaPergunta(texto: string): number {
  const corpo = texto.trimEnd();
  let inicio = 0;
  for (const m of corpo.matchAll(/[.?!:]["”)]?\s+(?=["“(]?[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9])/g)) {
    // Abreviação ("Sr. Oswaldo", "Dra. Ana") não é fim de frase.
    if (/\b(?:Sr|Sra|Dr|Dra|Prof|Profa|ex|vs|aprox)$/i.test(corpo.slice(Math.max(0, m.index! - 6), m.index!))) continue;
    const pos = m.index! + m[0].length;
    if (pos < corpo.length - 3) inicio = pos;
  }
  return inicio;
}

function grifar(texto: string, base: number, faixas: Faixa[]): string {
  let saida = "", pos = 0;
  for (const [a, b] of faixas) {
    const ini = a - base, fim = b - base;
    if (fim <= 0 || ini >= texto.length) continue;
    const i = Math.max(0, ini), f = Math.min(texto.length, fim);
    saida += esc(texto.slice(pos, i)) + `<mark>${esc(texto.slice(i, f))}</mark>`;
    pos = f;
  }
  return (saida + esc(texto.slice(pos))).replace(/\n+/g, "<br>");
}

/** Enunciado em HTML: dados-chave grifados e a pergunta (última frase) em negrito. */
export function enunciadoGrifado(enunciado: string): string {
  const texto = limparEnunciado(enunciado);
  const faixas = faixasDeGrifo(texto);
  const corte = inicioDaPergunta(texto);
  // Grifo que atravessa o começo da pergunta é cortado ali, para as tags ficarem bem aninhadas.
  const antes = faixas.filter(([a]) => a < corte).map(([a, b]): Faixa => [a, Math.min(b, corte)]);
  const depois = faixas.map(([a, b]): Faixa => [Math.max(a, corte), b]).filter(([a, b]) => b > a && a >= corte);
  const historia = grifar(texto.slice(0, corte), 0, antes).trimEnd();
  const pergunta = grifar(texto.slice(corte), corte, depois);
  if (!corte) return pergunta;
  return `${historia} <b>${pergunta}</b>`;
}

/** A pergunta pede a alternativa errada (EXCETO, INCORRETA, FALSA...)? */
export function perguntaNegativa(enunciado: string): boolean {
  const t = limparEnunciado(enunciado);
  return /\b(?:exceto|incorret[ao]s?|fals[ao]s?|não (?:é|está|corresponde|se aplica|representa|indica|deve)|errad[ao]s?)(?![\wà-ú])/i.test(t.slice(inicioDaPergunta(t)));
}

/**
 * Dá para responder sem ver as alternativas? Não quando a pergunta remete a elas
 * ("assinale a correta", "é correto o que se afirma", "qual das seguintes") ou pede a errada.
 */
export function precisaDasAlternativas(enunciado: string, alternativas: { texto: string }[]): boolean {
  const t = limparEnunciado(enunciado);
  const pergunta = t.slice(inicioDaPergunta(t));
  if (perguntaNegativa(enunciado)) return true;
  if (/\b(?:alternativas?|assinale|afirma(?:tivas?|ções|-se)?|abaixo|a seguir|seguintes?|itens|opções|corret[ao]s?|verdadeir[ao]s?|incorret)/i.test(pergunta)) return true;
  // Alternativas que só fazem sentido juntas: "I e II", "Todas as anteriores", "Nenhuma".
  if (alternativas.some((a) => /^(?:[IVX]+(?:\s*,\s*[IVX]+)*(?:\s*e\s*[IVX]+)?(?:,?\s*apenas)?\.?$|todas\b|nenhuma\b|apenas\s+[IVX])/i.test(a.texto.trim()))) return true;
  return false;
}
