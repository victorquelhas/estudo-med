-- Questões que o usuário tirou do estudo de um tema (continuam valendo nos simulados).
CREATE TABLE tema_questoes_fora (
  caminho     TEXT NOT NULL,                 -- "Especialidade › Tópico"
  questao_ref TEXT NOT NULL,
  PRIMARY KEY (caminho, questao_ref)
);
