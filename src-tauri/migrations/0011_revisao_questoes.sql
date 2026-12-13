-- Questões erradas que voltam em intervalos espaçados (1 dia, 7 dias, 30 dias).
-- Uma linha por questão que ainda precisa ser revista; ao acertar o último passo, a linha some.
CREATE TABLE questoes_revisao (
  questao_ref TEXT PRIMARY KEY,   -- código da Estratégia ou 'id:N', como em tentativas
  estagio     INTEGER NOT NULL DEFAULT 0,  -- 0 = revê em 1 dia; 1 = em 7 dias; 2 = em 30 dias
  proxima_em  TEXT NOT NULL,      -- ISO
  atualizada_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_questoes_revisao_prox ON questoes_revisao(proxima_em);
