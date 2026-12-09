-- Horários das aulas do semestre, cadastrados à mão.
-- dia_semana (0 = domingo … 6 = sábado) para aula que se repete toda semana; data (AAAA-MM-DD) para aula avulsa.
CREATE TABLE horarios (
  id          INTEGER PRIMARY KEY,
  semestre_id INTEGER NOT NULL REFERENCES semestres(id) ON DELETE CASCADE,
  materia_id  INTEGER REFERENCES materias(id) ON DELETE CASCADE,
  titulo      TEXT,
  dia_semana  INTEGER,
  data        TEXT,
  inicio      TEXT NOT NULL,   -- HH:MM
  fim         TEXT,            -- HH:MM
  local       TEXT,
  CHECK (dia_semana IS NOT NULL OR data IS NOT NULL)
);
CREATE INDEX horarios_semestre ON horarios (semestre_id);
