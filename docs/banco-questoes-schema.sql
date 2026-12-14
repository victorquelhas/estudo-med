-- Esquema proposto para o banco de questões (SQLite)
PRAGMA foreign_keys = ON;

CREATE TABLE materias (
  id    INTEGER PRIMARY KEY,
  nome  TEXT NOT NULL UNIQUE              -- ex.: Cardiologia (pasta)
);

CREATE TABLE topicos (
  id         INTEGER PRIMARY KEY,
  materia_id INTEGER NOT NULL REFERENCES materias(id),
  nome       TEXT NOT NULL,               -- ex.: Síncope (nome do PDF da matéria)
  UNIQUE (materia_id, nome)
);

CREATE TABLE fontes (                      -- cada PDF (ou lote) importado
  id        INTEGER PRIMARY KEY,
  tipo      TEXT NOT NULL CHECK (tipo IN ('prova','materia','area','usuario','web')),
  arquivo   TEXT NOT NULL,                -- caminho relativo à pasta do banco
  sha256    TEXT NOT NULL UNIQUE,         -- detecta duplicatas (ex.: arquivos *_1.pdf)
  banca     TEXT,                         -- só para tipo = 'prova' (ex.: ENARE)
  ano       INTEGER,
  variante  TEXT,                         -- R1, OBJETIVA, DESCRITIVA, GINECO, MÃOS...
  topico_id INTEGER REFERENCES topicos(id), -- só para tipo = 'materia'
  area      TEXT,                         -- só para tipo = 'area' (Cirurgia, Pediatria...)
  paginas   INTEGER,
  importado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE questoes (
  id            INTEGER PRIMARY KEY,      -- id interno
  codigo_ext    TEXT UNIQUE,              -- id Estratégia (ex.: 4000181679); NULL para questões próprias
  enunciado     TEXT NOT NULL,
  tipo          TEXT NOT NULL CHECK (tipo IN ('multipla_escolha','certo_errado','discursiva')),
  gabarito      TEXT,                     -- 'A'..'E'; NULL = discursiva/anulada/sem gabarito
  banca         TEXT,                     -- herdado da prova quando conhecido
  ano           INTEGER,
  area          TEXT,                     -- grande área (Cirurgia, Clínica Médica, GO, Pediatria, Preventiva...)
  tem_imagem    INTEGER NOT NULL DEFAULT 0,
  comentario_no_site INTEGER NOT NULL DEFAULT 0, -- PDF só avisa que existe; o texto não vem
  origem        TEXT NOT NULL DEFAULT 'estrategia', -- estrategia | usuario | claude | web
  revisada      INTEGER NOT NULL DEFAULT 0,       -- 1 = conferida manualmente
  criado_em     TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_questoes_banca_ano ON questoes(banca, ano);

CREATE TABLE alternativas (
  questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
  letra      TEXT NOT NULL,
  texto      TEXT NOT NULL,
  PRIMARY KEY (questao_id, letra)
);

-- Uma questão pode estar em vários tópicos (o mesmo id aparece em PDFs de matérias diferentes)
CREATE TABLE questao_topicos (
  questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
  topico_id  INTEGER NOT NULL REFERENCES topicos(id),
  confianca  TEXT NOT NULL DEFAULT 'arquivo' CHECK (confianca IN ('arquivo','tag','manual','claude','similaridade','automatica')),
  margem     REAL,  -- só nas automáticas: folga do classificador
  PRIMARY KEY (questao_id, topico_id)
);

-- Etiquetas que aparecem ao lado de "Questão N" (subtópicos finos: "Tilt Test", "Diagnóstico"...)
CREATE TABLE tags (
  id   INTEGER PRIMARY KEY,
  nome TEXT NOT NULL UNIQUE
);
CREATE TABLE questao_tags (
  questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
  tag_id     INTEGER NOT NULL REFERENCES tags(id),
  PRIMARY KEY (questao_id, tag_id)
);

-- Onde cada questão foi vista (rastreabilidade e reimportação)
CREATE TABLE questao_fontes (
  questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
  fonte_id   INTEGER NOT NULL REFERENCES fontes(id),
  numero     INTEGER,                     -- número da questão naquele PDF
  pagina     INTEGER,
  PRIMARY KEY (questao_id, fonte_id)
);

-- Figuras (ECG, imagens clínicas): o PDF guarda a posição; o PNG é recortado depois
CREATE TABLE imagens (
  id         INTEGER PRIMARY KEY,
  questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
  fonte_id   INTEGER NOT NULL REFERENCES fontes(id),
  pagina     INTEGER NOT NULL,
  x0 REAL, y0 REAL, x1 REAL, y1 REAL,    -- caixa em pontos PDF
  caminho_png TEXT
);

-- Comentários/resoluções: não vêm nos PDFs; o app pode gerar (Claude) ou o usuário escrever
CREATE TABLE comentarios (
  id         INTEGER PRIMARY KEY,
  questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
  autor      TEXT NOT NULL CHECK (autor IN ('usuario','claude','web')),
  texto      TEXT NOT NULL,
  criado_em  TEXT NOT NULL DEFAULT (datetime('now')),
  -- Explicações escritas por IA com base numa fonte (tipo 'ia_com_fonte'): o app mostra a fonte como link.
  tipo             TEXT,
  fonte_titulo     TEXT,
  fonte_url        TEXT,
  fonte_consultada INTEGER  -- 1 = a IA abriu o documento; 0 = citou sem conferir
);

-- Questões mantidas no banco com aviso: o gabarito oficial não bate mais com as fontes atuais.
-- O app mostra o aviso (motivo e fonte depois de responder) e deixa o usuário ocultá-las.
CREATE TABLE questao_avisos (
  questao_id INTEGER PRIMARY KEY REFERENCES questoes(id),
  tipo       TEXT NOT NULL CHECK (tipo IN ('gabarito_desatualizado','gabarito_discutivel')),
  motivo     TEXT NOT NULL,
  fonte      TEXT,
  criado_em  TEXT DEFAULT (datetime('now'))
);

-- Busca de texto completo
CREATE VIRTUAL TABLE questoes_fts USING fts5(enunciado, alternativas, tags, content='');

-- Ganchos para o resto do app (desempenho -> flashcards de erros)
CREATE TABLE tentativas (
  id          INTEGER PRIMARY KEY,
  questao_id  INTEGER NOT NULL REFERENCES questoes(id),
  resposta    TEXT,
  acertou     INTEGER NOT NULL,
  respondida_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Inéditas geradas por IA (origem = 'claude'): as questões reais em que cada uma se baseou
CREATE TABLE questao_sementes (questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
  semente_id INTEGER NOT NULL REFERENCES questoes(id), PRIMARY KEY (questao_id, semente_id));
-- Resolução às cegas por um revisor separado
CREATE TABLE verificacoes (questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
  metodo TEXT NOT NULL, resposta TEXT, concordou INTEGER NOT NULL, confianca TEXT, observacao TEXT,
  feita_em TEXT NOT NULL DEFAULT (datetime('now')));
