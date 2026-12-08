-- Etapa 1: semestres, matérias e a árvore única de tópicos.

CREATE TABLE topicos (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  pai_id INTEGER REFERENCES topicos(id) ON DELETE CASCADE,
  -- 'semente' = veio da lista da Estratégia; 'usuario' = criado por você
  origem TEXT NOT NULL DEFAULT 'usuario' CHECK (origem IN ('semente', 'usuario')),
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_topicos_pai ON topicos(pai_id);
-- Nomes únicos entre irmãos (ignorando maiúsculas); a raiz usa pai 0.
CREATE UNIQUE INDEX idx_topicos_nome_irmaos ON topicos(COALESCE(pai_id, 0), nome COLLATE NOCASE);

CREATE TABLE semestres (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  inicio TEXT,
  fim TEXT,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE materias (
  id INTEGER PRIMARY KEY,
  semestre_id INTEGER NOT NULL REFERENCES semestres(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  -- especialidade = um tópico raiz (Cardiologia, Pediatria...); opcional
  especialidade_id INTEGER REFERENCES topicos(id) ON DELETE SET NULL,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_materias_semestre ON materias(semestre_id);

CREATE TABLE materia_topicos (
  materia_id INTEGER NOT NULL REFERENCES materias(id) ON DELETE CASCADE,
  topico_id INTEGER NOT NULL REFERENCES topicos(id) ON DELETE CASCADE,
  data_aula TEXT,
  PRIMARY KEY (materia_id, topico_id)
);
CREATE INDEX idx_materia_topicos_topico ON materia_topicos(topico_id);

CREATE TABLE config (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
