-- Flashcards com agenda FSRS. Um "card" é o que se revisa; cards de lacuna da mesma nota
-- (c1, c2…) compartilham o guid e diferem no ord, como no Anki.
CREATE TABLE baralhos (
  id        INTEGER PRIMARY KEY,
  nome      TEXT NOT NULL,
  origem    TEXT NOT NULL DEFAULT 'usuario' CHECK (origem IN ('usuario','anki','erros','claude')),
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX ux_baralhos_nome ON baralhos(nome COLLATE NOCASE);

CREATE TABLE cards (
  id          INTEGER PRIMARY KEY,
  baralho_id  INTEGER NOT NULL REFERENCES baralhos(id) ON DELETE CASCADE,
  guid        TEXT NOT NULL,              -- id da nota (mantido do Anki ao importar)
  ord         INTEGER NOT NULL DEFAULT 0, -- 0 no básico; n-1 na lacuna cn
  tipo        TEXT NOT NULL CHECK (tipo IN ('basico','lacuna')),
  frente      TEXT NOT NULL,              -- básico: pergunta; lacuna: texto com {{c1::…}}
  verso       TEXT NOT NULL DEFAULT '',   -- básico: resposta; lacuna: extra
  topico_id   INTEGER REFERENCES topicos(id) ON DELETE SET NULL,
  origem      TEXT NOT NULL DEFAULT 'usuario' CHECK (origem IN ('usuario','anki','erro','claude')),
  questao_ref TEXT,                       -- questão de onde veio (cards de erro)
  tags        TEXT NOT NULL DEFAULT '',
  vence_em    TEXT NOT NULL,              -- ISO; quando revisar
  fsrs        TEXT NOT NULL,              -- estado do card no FSRS (JSON)
  suspenso    INTEGER NOT NULL DEFAULT 0,
  criado_em   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (guid, ord)
);
CREATE INDEX ix_cards_vence ON cards(baralho_id, vence_em);

CREATE TABLE revisoes (
  id           INTEGER PRIMARY KEY,
  card_id      INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  nota         INTEGER NOT NULL CHECK (nota BETWEEN 1 AND 4),  -- 1 errei, 2 difícil, 3 bom, 4 fácil
  revisado_em  TEXT NOT NULL,
  estado_antes TEXT NOT NULL
);
