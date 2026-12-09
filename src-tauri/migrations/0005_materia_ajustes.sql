-- Ajustes manuais do conteúdo de cada matéria: questões e cards tirados (incluir = 0)
-- ou acrescentados (incluir = 1) além dos que vêm pelos temas da matéria.
CREATE TABLE materia_questoes (
  materia_id  INTEGER NOT NULL REFERENCES materias(id) ON DELETE CASCADE,
  questao_ref TEXT NOT NULL,
  incluir     INTEGER NOT NULL CHECK (incluir IN (0, 1)),
  PRIMARY KEY (materia_id, questao_ref)
);
CREATE TABLE materia_cards (
  materia_id INTEGER NOT NULL REFERENCES materias(id) ON DELETE CASCADE,
  card_guid  TEXT NOT NULL,           -- a nota inteira (todas as lacunas)
  incluir    INTEGER NOT NULL CHECK (incluir IN (0, 1)),
  PRIMARY KEY (materia_id, card_guid)
);
