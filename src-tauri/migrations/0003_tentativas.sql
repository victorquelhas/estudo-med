-- Respostas do usuário às questões. Ficam no estudo.db, separadas do banco de questões,
-- para que atualizar ou reinstalar o banco não apague o histórico.
CREATE TABLE tentativas (
  id            INTEGER PRIMARY KEY,
  questao_ref   TEXT NOT NULL,      -- código da Estratégia ou 'id:N' para questões sem código
  banca         TEXT,
  especialidade TEXT,
  resposta      TEXT,
  acertou       INTEGER NOT NULL,
  modo          TEXT,               -- tema, area, tudo, simulado
  respondida_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_tentativas_ref ON tentativas(questao_ref);
