-- progress.db: histórico do aluno (local, fora do Git).
-- Exposição (lesson_view) e domínio (attempt, review_log, concept_mastery) ficam separados de propósito.
-- Ver docs/LEARNING_DESIGN.md §5 e docs/DATA_MODEL.md.

CREATE TABLE study_session (
  id          INTEGER PRIMARY KEY,
  discipline  TEXT NOT NULL CHECK (discipline IN ('physics','german')),
  lesson_id   TEXT,
  started_at  TEXT NOT NULL,
  ended_at    TEXT,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- Exposição: abriu/leu/assistiu. NÃO conta para domínio.
CREATE TABLE lesson_view (
  id            INTEGER PRIMARY KEY,
  lesson_id     TEXT NOT NULL,
  section_id    TEXT,
  content_version INTEGER NOT NULL,
  viewed_at     TEXT NOT NULL
);

CREATE TABLE lesson_progress (
  lesson_id     TEXT PRIMARY KEY,
  status        TEXT NOT NULL CHECK (status IN ('locked','available','in_progress','completed')),
  last_section_id TEXT,
  content_version INTEGER NOT NULL,
  updated_at    TEXT NOT NULL
);

-- Evidência de desempenho.
CREATE TABLE attempt (
  id            INTEGER PRIMARY KEY,
  exercise_id   TEXT NOT NULL,
  concept_ids   TEXT NOT NULL,                  -- JSON array de ids de conceito
  context       TEXT NOT NULL CHECK (context IN ('quick_check','practice','assessment','interleaved')),
  answer        TEXT NOT NULL,                  -- JSON
  correct       INTEGER NOT NULL CHECK (correct IN (0,1)),
  confidence    INTEGER CHECK (confidence BETWEEN 1 AND 4),  -- autoavaliação antes do feedback
  duration_ms   INTEGER,
  content_version INTEGER NOT NULL,
  attempted_at  TEXT NOT NULL
);
CREATE INDEX attempt_exercise ON attempt(exercise_id, attempted_at);

-- Estado FSRS (ts-fsrs) por cartão.
CREATE TABLE card_state (
  card_id       TEXT PRIMARY KEY,
  due           TEXT NOT NULL,
  stability     REAL NOT NULL,
  difficulty    REAL NOT NULL,
  elapsed_days  REAL NOT NULL DEFAULT 0,
  scheduled_days REAL NOT NULL DEFAULT 0,
  reps          INTEGER NOT NULL DEFAULT 0,
  lapses        INTEGER NOT NULL DEFAULT 0,
  state         INTEGER NOT NULL,               -- 0 New, 1 Learning, 2 Review, 3 Relearning
  last_review   TEXT,
  suspended     INTEGER NOT NULL DEFAULT 0 CHECK (suspended IN (0,1))
);
CREATE INDEX card_due ON card_state(due) WHERE suspended = 0;

CREATE TABLE review_log (
  id            INTEGER PRIMARY KEY,
  card_id       TEXT NOT NULL,
  rating        INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),  -- 1 Again, 2 Hard, 3 Good, 4 Easy
  state_before  INTEGER NOT NULL,
  due_before    TEXT,
  stability_before REAL,
  difficulty_before REAL,
  elapsed_days  REAL NOT NULL,
  duration_ms   INTEGER,
  reviewed_at   TEXT NOT NULL
);
CREATE INDEX review_card ON review_log(card_id, reviewed_at);

-- Estimativa derivada (recalculável a partir de attempt + review_log).
CREATE TABLE concept_mastery (
  concept_id    TEXT PRIMARY KEY,
  state         TEXT NOT NULL CHECK (state IN ('unseen','exposed','practicing','mastered','retained')),
  score         REAL NOT NULL CHECK (score BETWEEN 0 AND 1),
  evidence_count INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL
);

-- Leitor do Deutsch Lab: estado de cada palavra (lema).
CREATE TABLE word_status (
  lemma         TEXT PRIMARY KEY,
  status        TEXT NOT NULL CHECK (status IN ('new','learning','known','ignored')),
  card_id       TEXT,
  updated_at    TEXT NOT NULL
);

CREATE TABLE goal (
  id            INTEGER PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('minutes_per_day','concepts_per_week','reviews_per_day')),
  discipline    TEXT CHECK (discipline IN ('physics','german')),
  target        REAL NOT NULL CHECK (target > 0),
  starts_on     TEXT NOT NULL,
  ends_on       TEXT
);

CREATE TABLE note (
  id            INTEGER PRIMARY KEY,
  lesson_id     TEXT,
  source_id     TEXT,
  body          TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
