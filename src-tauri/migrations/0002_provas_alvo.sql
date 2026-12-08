-- Provas-alvo (presets de residência e provas criadas pelo usuário) e análises de incidência.
CREATE TABLE provas_alvo (
  id          INTEGER PRIMARY KEY,
  chave       TEXT NOT NULL UNIQUE,          -- 'enamed', 'usp-sp'… ou 'usuario-N'
  nome        TEXT NOT NULL,
  instituicao TEXT,
  origem      TEXT NOT NULL CHECK (origem IN ('preset','usuario')),
  perfil      TEXT NOT NULL,                 -- JSON: áreas, temas, destaques, bancas irmãs
  criado_em   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE analises_incidencia (
  id        INTEGER PRIMARY KEY,
  prova_id  INTEGER NOT NULL REFERENCES provas_alvo(id) ON DELETE CASCADE,
  titulo    TEXT NOT NULL,
  periodo   TEXT,
  arquivo   TEXT,                            -- nome do PDF enviado
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
