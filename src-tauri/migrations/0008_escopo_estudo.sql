-- A escolha das questões que entram no estudo passa a valer por escopo:
-- 0 = modo treino (flashcards e questões); id do semestre = modo estudo do semestre.
-- As escolhas antigas valem para o treino e para cada semestre que já existe.
CREATE TABLE tema_questoes_fora_novo (
  escopo      INTEGER NOT NULL DEFAULT 0,
  caminho     TEXT NOT NULL,
  questao_ref TEXT NOT NULL,
  PRIMARY KEY (escopo, caminho, questao_ref)
);
INSERT INTO tema_questoes_fora_novo (escopo, caminho, questao_ref) SELECT 0, caminho, questao_ref FROM tema_questoes_fora;
INSERT INTO tema_questoes_fora_novo (escopo, caminho, questao_ref) SELECT s.id, f.caminho, f.questao_ref FROM tema_questoes_fora f CROSS JOIN semestres s;
DROP TABLE tema_questoes_fora;
ALTER TABLE tema_questoes_fora_novo RENAME TO tema_questoes_fora;

-- Ao apagar um semestre, as escolhas dele vão junto.
CREATE TRIGGER semestre_apagado_escopo AFTER DELETE ON semestres
BEGIN
  DELETE FROM tema_questoes_fora WHERE escopo = OLD.id;
END;
