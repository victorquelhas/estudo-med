// Como os baralhos do Osler ("薬 Medicina::Clínica Médica::Cardiologia::Valvopatias::Estenose Aórtica")
// se ligam às especialidades e aos temas do banco de questões. Revisado à mão a partir da árvore
// de baralhos do Osler 2026. Os caminhos são comparados sem acento e em minúsculas.

/**
 * Temas que o banco não tinha e que o Osler cobre bem (nome da matéria como no banco).
 * Especialidades novas: Anatomia, Semiologia, Alergia e Imunologia.
 */
export const TEMAS_NOVOS = {
  Anatomia: [
    "Conceitos Básicos de Anatomia", "Sistema Cardiovascular", "Sistema Digestório", "Sistema Esquelético",
    "Sistema Muscular", "Sistema Nervoso", "Sistema Reprodutor", "Sistema Respiratório", "Sistema Urinário",
    "Sistema Linfático", "Órgãos dos Sentidos",
  ],
  Semiologia: ["Semiologia Geral e Sinais Vitais", "Semiologia Abdominal", "Exame da Cabeça e Pescoço"],
  "Alergia e Imunologia": ["Sistema Imune e Hipersensibilidade", "Urticária e Angioedema", "Imunizações do Adulto"],
  Cirurgia: [
    "Trauma: Avaliação Inicial (ATLS)", "Trauma Torácico", "Trauma Abdominal e Pélvico", "Trauma Cervical, de Face e Raquimedular",
    "Queimaduras e Acidentes Ambientais", "Hérnias da Parede Abdominal", "Pré e Pós-operatório", "Princípios de Técnica Cirúrgica",
    "Doenças das Vias Biliares", "Abdome Agudo Inflamatório", "Urologia", "Anestesiologia",
  ],
  "Medicina Preventiva": ["Ética Médica", "Medicina Legal e Declaração de Óbito"],
  Cardiologia: ["Dislipidemia"],
  Pneumologia: ["Tromboembolismo Pulmonar", "Doenças Pulmonares Intersticiais"],
};

/**
 * Regras por caminho do baralho, da mais específica para a mais geral; vale a primeira que casa.
 * materia: força a especialidade; tema: força também o tema. Sem tema, o tema sai do nome do
 * baralho ou do texto, dentro da especialidade.
 */
export const REGRAS = [
  // Anatomia básica
  [/clinica medica::anatomia::(orelha|sistema visual)/, "Anatomia", "Órgãos dos Sentidos"],
  [/clinica medica::anatomia::conceitos basicos/, "Anatomia", "Conceitos Básicos de Anatomia"],
  [/clinica medica::anatomia::sistema cardiovascular/, "Anatomia", "Sistema Cardiovascular"],
  [/clinica medica::anatomia::sistema digestorio/, "Anatomia", "Sistema Digestório"],
  [/clinica medica::anatomia::sistema esqueletico/, "Anatomia", "Sistema Esquelético"],
  [/clinica medica::anatomia::sistema muscular/, "Anatomia", "Sistema Muscular"],
  [/clinica medica::anatomia::sistema nervoso/, "Anatomia", "Sistema Nervoso"],
  [/clinica medica::anatomia::sistema reprodutor/, "Anatomia", "Sistema Reprodutor"],
  [/clinica medica::anatomia::sistema respiratorio/, "Anatomia", "Sistema Respiratório"],
  [/clinica medica::anatomia::sistema urinario/, "Anatomia", "Sistema Urinário"],
  [/clinica medica::anatomia::sistema linfatico/, "Anatomia", "Sistema Linfático"],
  [/clinica medica::anatomia/, "Anatomia"],
  // Semiologia: a de cada sistema vai para a especialidade; o resto, para Semiologia
  [/semiologia::cardiovascular/, "Cardiologia", "Semiologia Cardíaca"],
  [/semiologia::(neurologica|marchas)/, "Neurologia", "Anatomia Fisiologia e Semiologia Neurológica"],
  [/semiologia::osteoarticular/, "Ortopedia", "Conceitos Básicos de Anatomia e Semiologia"],
  [/semiologia::respiratoria/, "Pneumologia", "Introdução à Pneumologia"],
  [/semiologia::lesoes de pele/, "Dermatologia", "Lesões Ele. e Hist"],
  [/semiologia::exame da cabeca/, "Semiologia", "Exame da Cabeça e Pescoço"],
  [/semiologia (::)?abdominal/, "Semiologia", "Semiologia Abdominal"],
  [/clinica medica::semiologia/, "Semiologia", "Semiologia Geral e Sinais Vitais"],
  // Alergia e Imunologia do adulto (a pediátrica fica na Pediatria)
  [/clinica medica::alergia e imunologia::urticaria/, "Alergia e Imunologia", "Urticária e Angioedema"],
  [/clinica medica::alergia e imunologia::imunizac/, "Alergia e Imunologia", "Imunizações do Adulto"],
  [/clinica medica::alergia e imunologia/, "Alergia e Imunologia", "Sistema Imune e Hipersensibilidade"],
  // Trauma
  [/(trauma|tce).*cranioencefalico|traumatismo cranioencefalico/, "Neurologia", "Traumatismo Cranioencefálico"],
  [/trauma.*(torac|torax)/, "Cirurgia", "Trauma Torácico"],
  [/trauma.*(abdom|pelv|fast)|::e-fast/, "Cirurgia", "Trauma Abdominal e Pélvico"],
  [/trauma.*(vertebral|raquimedular|cervical|face)/, "Cirurgia", "Trauma Cervical, de Face e Raquimedular"],
  [/trauma.*extremidades/, "Ortopedia", "Politrauma Ortopédico"],
  [/trauma.*\burolog/, "Cirurgia", "Urologia"],
  [/intoxica/, "Psiquiatria", "Intoxicações Exógenas"],
  [/mordedura/, "Infectologia", "Raiva Tétano Mordedura e Arranhadura Animal"],
  [/saude do trabalhador/, "Medicina Preventiva", "Saúde do Trabalhador"],
  [/pediatric advanced life support|pals\b/, "Pediatria", "Emergências Pediátricas"],
  [/queimadura|choque eletrico|acidentes ambientais|exposicoes ambientais/, "Cirurgia", "Queimaduras e Acidentes Ambientais"],
  [/trauma.*choque|abdome agudo::choque hemorragico/, "Cirurgia", "Choque"],
  [/clinica cirurgica::trauma|cirurgia vol\. 2::(cirurgia - )?trauma|multimidia\+?::trauma/, "Cirurgia", "Trauma: Avaliação Inicial (ATLS)"],
  // Cirurgia geral
  [/hernia/, "Cirurgia", "Hérnias da Parede Abdominal"],
  [/principios de cirurgia::(avaliacao pre-operatoria|complicacoes pos-operatorias|antibioticoterapia)/, "Cirurgia", "Pré e Pós-operatório"],
  [/principios de cirurgia/, "Cirurgia", "Princípios de Técnica Cirúrgica"],
  [/colecistite|colangite|vesicula|vias biliares|colelit/, "Cirurgia", "Doenças das Vias Biliares"],
  [/diverticulite/, "Gastroenterologia", "Divertículos Colônicos e Divertículo de Meckel"],
  [/apendicite/, "Cirurgia", "Apendicite Aguda"],
  [/abdome agudo inflamatorio/, "Cirurgia", "Abdome Agudo Inflamatório"],
  [/cirurgia infantil|cirurgia pediatrica/, "Cirurgia"],
  [/\burolog/, "Cirurgia", "Urologia"],
  [/anestesiologia/, "Cirurgia", "Anestesiologia"],
  [/cirurgia do aparelho digestivo::cirurgia bariatrica/, "Endocrinologia", "Cirurgia Bariátrica e Metabólica"],
  [/cirurgia do aparelho digestivo::lesoes focais/, "Hepatologia", "Tumores Hepáticos"],
  [/cirurgia do aparelho digestivo|gastroenterologia vol\. 3|coloproctologia|diverticulos esofagicos|gastroparesia|pancreatite aguda e cronica|doencas inflamatorias intestinais|polipos e neoplasias intestinais/, "Gastroenterologia"],
  // Clínica médica: o que não tem especialidade própria
  [/hepatites::hepatite [a-e]\b|hepatites virais/, "Hepatologia", "Hepatites Virais"],
  [/hepatite autoimune/, "Hepatologia", "Hepatopatias autoimunes"],
  [/hepatite (alcoolica|medicamentosa)/, "Hepatologia", "Outras hepatopatias"],
  [/encefalopatia hepatica|hipertensao portal/, "Hepatologia", "Complicações da Cirrose Hepática"],
  [/kawasaki|sim-p|inflamatoria multissistemica/, "Reumatologia", "Reumatologia pediatria"],
  [/disturbios do potassio/, "Nefrologia", "Distúrbios do Potássio"],
  [/cancer de tireoide|nodulos tireoidianos/, "Otorrinologia", "Manejo dos Nódulos Tireoidianos Câncer de tireoide e tireoidectomia"],
  [/insuficiencia adrenal/, "Endocrinologia", "Hipocortisolismo"],
  [/disturbios da vitamina d/, "Endocrinologia", "Vitamina D e Osteomalacia"],
  [/dm 2 - (tratamento sem insulina|clinica)/, "Endocrinologia", "Diabetes Mellitus Tipo 2"],
  // Cardiologia
  [/sindrome coronariana aguda|iam e angina/, "Cardiologia", ["IAMCSST", "SCASSST Síndrome Coronária Aguda sem Supra"]],
  [/sindrome coronariana cronica|angiografia coronaria|doenca arterial coronariana$/, "Cardiologia", "Doença Arterial Coronariana Estáve"],
  [/dor toracica/, "Cardiologia", ["Doença Arterial Coronariana Estáve", "SCASSST Síndrome Coronária Aguda sem Supra", "IAMCSST", "Síndromes Aórticas Agudas", "Pericardiopatias"]],
  [/hipertensao - tratamento|has parte ii/, "Cardiologia", "HAS Parte II Tratamento"],
  [/hipertensao - diagnostico|hipertensao no adulto|has \(atualizacao|has parte i$/, "Cardiologia", "HAS Parte I"],
  [/hipertensao - urgencias|hipertensao renovascular|feocromocitoma|hiperaldosteronismo|hipertensao arterial sistemica pt/, "Cardiologia", "HAS Parte III Secundária e Crise Hipertensiva"],
  [/insuficiencia cardiaca descompensada/, "Cardiologia", "Insuficiência Cardíaca Aguda"],
  [/insuficiencia cardiaca ambulatorial|temas avancados de insuficiencia|cardiologia - icc/, "Cardiologia", ["Insuficiência Cardíaca Parte 1 Classificação fisiopatologia diagnostico e exames complemantares", "IC Parte II Tratamento"]],
  [/dislipidemia/, "Cardiologia", "Dislipidemia"],
  [/bls-acls|life support|\bacls\b|\bbls\b/, "Cardiologia", "Parada Cardiorrespiratória PCR"],
  [/pericardite/, "Cardiologia", "Pericardiopatias"],
  [/estenose de carotidas/, "Cirurgia", "Cirurgia Vascular"],
  // Hematologia
  [/anemia ferropriva|anemia sideroblastica|talassemia/, "Hematologia", "Anemias Microciticas"],
  [/g6pd|doenca falciforme|hemoglobinopatias|esferocitose|anemias autoimunes/, "Hematologia", "Anemias Hemolíticas"],
  [/neutropenia febril/, "Infectologia", "Neutropenia e FOI"],
  [/linfomas|trombocitemia|policitemia|mielofibrose|mielodisplas|leucemias mieloides/, "Hematologia", "Leucemias Crônicas Linfomas Mielodisplasias e mieloproliferações"],
  [/civd|coagulacao intravascular/, "Hematologia", "Hemostasia II Doenças Hemostáticas"],
  // Infectologia que o banco põe em outras especialidades
  [/hanseniase/, "Dermatologia", "Hanseníase"],
  [/herpes::herpes|esporotricose/, "Dermatologia", "Derma. infecciosas"],
  [/faringoamigdalite/, "Otorrinologia", "Faringites"],
  [/otite/, "Otorrinologia", "Otites Laingites e Linfadenites Cervicais"],
  [/rinossinusite|resfriado/, "Otorrinologia", "Rinossinusites Rinite Alérgica Epistaxe e CE"],
  [/mononucleose/, "Infectologia", "Hepatoesplenomegalias infecciosas"],
  [/ulceras genitais|cancroide|donovanose|linfogranuloma|lipschutz/, "Ginecologia", "Úlceras Genitais"],
  [/infectologia\+?::infeccao do trato urinario/, "Nefrologia", "Infecções do Trato Urinário"],
  // Pneumologia, Neurologia e Reumatologia
  [/apneia obstrutiva do sono/, "Otorrinologia", "Laringologia Apneia do Sono e SRO"],
  [/tromboembolismo pulmonar|\btep\b/, "Pneumologia", "Tromboembolismo Pulmonar"],
  [/doencas pulmonares intersticiais|fibrose pulmonar/, "Pneumologia", "Doenças Pulmonares Intersticiais"],
  [/escala de coma de glasgow/, "Neurologia", "Coma e alterações"],
  [/lupus eritematoso|esclerose sistemica|sjogren/, "Reumatologia", "Doenças inflamatórias do tecido conjutivo parte I"],
  [/::gota$/, "Reumatologia", "Outras Artropatias Inflamatórias"],
  [/fibromialgia/, "Reumatologia", "Miscelânea reumato"],
  [/medicina intensiva/, "Pneumologia", "Pneumologia Intensiva"],
  [/codigo de etica|etica medica/, "Medicina Preventiva", "Ética Médica"],
  [/medicina legal|declaracao de obito/, "Medicina Preventiva", "Medicina Legal e Declaração de Óbito"],
  [/multimidia::abuso sexual/, "Ginecologia", "Assistência a Vítima de Violência Sexual"],
  [/geriatria/, "Medicina Preventiva", "Saúde do Idoso"],
  [/clinica medica::radiologia/, "Pneumologia"],
  [/cardiologia pediatrica/, "Pediatria", "Cardiopatias Congênitas"],
  [/ortopedia pediatrica/, "Ortopedia"],
  [/preventiva/, "Medicina Preventiva"],
];

/** Especialidade indicada por cada parte do caminho (nomes do Osler → matéria do banco). */
export const AREAS = [
  [/^ginecologia e obstetricia\+?$/, ["Ginecologia", "Obstetricia"]],
  [/^clinica cirurgica$|^cirurgia\+?$|^cirurgia vascular$|^cirurgia toracica$|^cirurgia plastica$|^midia - cirurgia geral$/, ["Cirurgia"]],
  [/^(pediatria|neonatologia|puericultura|pbls-pals)\b/, ["Pediatria"]],
  [/^cardio(logia)?\b/, ["Cardiologia"]],
  [/^dermato(logia)?\b/, ["Dermatologia"]],
  [/^endocrino(logia)?\b/, ["Endocrinologia"]],
  [/^gastro(enterologia|logia)?\b/, ["Gastroenterologia"]],
  [/^gineco(logia)?\b/, ["Ginecologia"]],
  [/^obstetricia\b/, ["Obstetricia"]],
  [/^hemato(logia)?\b/, ["Hematologia"]],
  [/^hepato(logia)?\b/, ["Hepatologia"]],
  [/^infecto(logia)?\b/, ["Infectologia"]],
  [/^nefro(logia)?\b/, ["Nefrologia"]],
  [/^neuro(logia)?\b/, ["Neurologia"]],
  [/^oftalmo(logia)?\b/, ["Oftalmologia"]],
  [/^ortopedia\b/, ["Ortopedia"]],
  [/^otorrino(logia|laringologia)?\b/, ["Otorrinologia"]],
  [/^pneumo(logia)?\b/, ["Pneumologia"]],
  [/^psiquiatria\b/, ["Psiquiatria"]],
  [/^reumato(logia)?\b/, ["Reumatologia"]],
];

/** Partes do caminho que não dizem nada do conteúdo (o texto da nota decide). */
export const GENERICOS = /^(medicina|clinica medica|multimidia\+?|!!! atualizacoes 2026 !!!|atualizacoes|outros importantes|miscelanea|alfabeto medico|revisao|.*vol\. \d.*)$/;
