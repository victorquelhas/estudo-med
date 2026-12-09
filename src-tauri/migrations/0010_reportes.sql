-- Erros reportados nas questões (sobretudo nas inéditas geradas por IA). Uma questão reportada sai dos simulados.
CREATE TABLE reportes (
  id          INTEGER PRIMARY KEY,
  questao_ref TEXT NOT NULL,
  motivo      TEXT NOT NULL,
  texto       TEXT,
  criado_em   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX reportes_ref ON reportes (questao_ref);
