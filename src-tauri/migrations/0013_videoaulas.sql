-- Videoaulas gratuitas por tema (catálogo em src/videoaulas/catalogo.json, atualizado pela internet).
-- Aqui ficam só os dados do usuário: quanto viu de cada aula, a opinião dele e as aulas que escondeu.

-- Quanto de cada aula foi visto. `fracao` é a maior fração já alcançada (0 a 1); `posicao`, onde parou.
CREATE TABLE videoaulas_vistas (
  video_id      TEXT PRIMARY KEY,
  posicao       REAL NOT NULL DEFAULT 0,
  duracao       REAL,
  fracao        REAL NOT NULL DEFAULT 0,
  aberta_em     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Cada opinião dada (ajudou = 1, mais ou menos = 0, não ajudou = -1), com quanto da aula tinha sido visto.
CREATE TABLE videoaulas_opinioes (
  id        INTEGER PRIMARY KEY,
  video_id  TEXT NOT NULL,
  caminho   TEXT,
  nota      INTEGER NOT NULL CHECK (nota IN (-1, 0, 1)),
  motivo    TEXT,
  fracao    REAL NOT NULL DEFAULT 0,
  criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX videoaulas_opinioes_video ON videoaulas_opinioes (video_id);

-- Aulas marcadas como ruins: somem da lista até o usuário trazer de volta em Ajustes.
CREATE TABLE videoaulas_ocultas (
  video_id    TEXT PRIMARY KEY,
  motivo      TEXT,
  ocultada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
