-- Fase 6: ajustes do aluno, histórico de estados de domínio e autoavaliação das lições.

-- Ajustes simples (chave → valor JSON). Ex.: desired_retention = 0.9, review_cap = 60.
CREATE TABLE setting (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Cada mudança de estado de um conceito (para histórico e meta semanal de conceitos dominados).
CREATE TABLE mastery_event (
  id          INTEGER PRIMARY KEY,
  concept_id  TEXT NOT NULL,
  from_state  TEXT,
  to_state    TEXT NOT NULL CHECK (to_state IN ('unseen','exposed','practicing','mastered','retained')),
  at          TEXT NOT NULL
);
CREATE INDEX mastery_event_at ON mastery_event(at);

-- Autoavaliação ao concluir a lição (LEARNING_DESIGN §8: explicar os objetivos com as próprias palavras).
CREATE TABLE reflection (
  id          INTEGER PRIMARY KEY,
  lesson_id   TEXT NOT NULL,
  text        TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
  self_rating INTEGER NOT NULL CHECK (self_rating BETWEEN 1 AND 3),
  created_at  TEXT NOT NULL
);

CREATE INDEX attempt_at ON attempt(attempted_at);
CREATE INDEX review_at ON review_log(reviewed_at);
