-- Currículo da faculdade: matérias que vieram de um preset de período guardam o código da disciplina,
-- o currículo de origem e, nas sub-matérias por rodízio, a disciplina-mãe.
ALTER TABLE materias ADD COLUMN codigo TEXT;
ALTER TABLE materias ADD COLUMN curriculo TEXT;
ALTER TABLE materias ADD COLUMN grupo TEXT;

-- Presets de período do usuário (arquivo estudo-med/presets-periodos). Os do app vêm de src/curriculo/.
CREATE TABLE presets_periodos (
  id            INTEGER PRIMARY KEY,
  chave         TEXT NOT NULL UNIQUE,
  dados         TEXT NOT NULL,
  atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
