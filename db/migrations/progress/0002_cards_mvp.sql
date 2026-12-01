-- Fase 4 (MVP): cartões guardados no progress.db e campo learning_steps do ts-fsrs 6.
-- Cartões de lição vêm de content/ (copiados aqui ao entrar na revisão); cartões de palavra nascem no leitor do Deutsch Lab.

ALTER TABLE card_state ADD COLUMN learning_steps INTEGER NOT NULL DEFAULT 0;

CREATE TABLE card (
  card_id     TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('lesson','word')),
  discipline  TEXT NOT NULL CHECK (discipline IN ('physics','german')),
  lesson_id   TEXT,
  concept_ids TEXT NOT NULL DEFAULT '[]',   -- JSON array; cartões de palavra podem não ter conceito
  front       TEXT NOT NULL,
  back        TEXT NOT NULL,
  context     TEXT NOT NULL,
  lang        TEXT,                          -- 'de' quando a frente é em alemão
  created_at  TEXT NOT NULL
);
