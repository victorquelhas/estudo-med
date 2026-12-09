-- Biblioteca: arquivos guardados na pasta do app, resumos escritos no app e links.
CREATE TABLE materiais (
  id            INTEGER PRIMARY KEY,
  titulo        TEXT NOT NULL,
  tipo          TEXT NOT NULL CHECK (tipo IN ('arquivo', 'resumo', 'link')),
  arquivo       TEXT,                        -- nome do arquivo na pasta biblioteca/ do app
  nome_original TEXT,
  tamanho       INTEGER,
  url           TEXT,
  conteudo      TEXT,                        -- resumo (Markdown simples)
  texto         TEXT,                        -- texto extraído do PDF, para a busca
  criado_em     TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE material_topicos (
  material_id INTEGER NOT NULL REFERENCES materiais(id) ON DELETE CASCADE,
  topico_id   INTEGER NOT NULL REFERENCES topicos(id) ON DELETE CASCADE,
  PRIMARY KEY (material_id, topico_id)
);

CREATE TABLE material_materias (
  material_id INTEGER NOT NULL REFERENCES materiais(id) ON DELETE CASCADE,
  materia_id  INTEGER NOT NULL REFERENCES materias(id) ON DELETE CASCADE,
  PRIMARY KEY (material_id, materia_id)
);
