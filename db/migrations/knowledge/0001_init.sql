-- knowledge.db: memória de evidências das fontes (local, fora do Git).
-- Ver docs/CONTENT_POLICY.md e docs/DATA_MODEL.md.

CREATE TABLE source (
  id            TEXT PRIMARY KEY,               -- ex.: "yt-dw-nicos-weg-ep01"
  url           TEXT NOT NULL UNIQUE,
  title         TEXT NOT NULL,
  author        TEXT,
  platform      TEXT NOT NULL CHECK (platform IN ('youtube','podcast','book','article','course','document','user','other')),
  language      TEXT NOT NULL,                  -- BCP 47: 'de', 'en', 'pt-BR'
  discipline    TEXT NOT NULL CHECK (discipline IN ('physics','german','general')),
  level         TEXT,                           -- CEFR (A1..C2) ou 'intro'|'intermediate'|'advanced'
  license       TEXT,                           -- ex.: 'CC BY 4.0', 'All rights reserved'
  usage_mode    TEXT NOT NULL DEFAULT 'link-only' CHECK (usage_mode IN ('embed','quote','link-only')),
  reliability   TEXT CHECK (reliability IN ('academic','institutional','creator','unknown')),
  duration_s    INTEGER,
  published_at  TEXT,
  retrieved_at  TEXT NOT NULL,
  rights_checked_at TEXT,
  notes         TEXT
);

-- Evidência segmentada: transcrição, texto de documento, nota visual.
CREATE TABLE segment (
  id          INTEGER PRIMARY KEY,
  source_id   TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('caption','asr','document','visual_note','user_text')),
  start_s     REAL,                             -- vídeo/áudio
  end_s       REAL,
  page        INTEGER,                          -- documento
  text        TEXT NOT NULL,
  provenance  TEXT NOT NULL,                    -- ex.: 'youtube-captions:de', 'whisperx-small', 'watch-0.3.2'
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (start_s IS NULL OR end_s IS NULL OR end_s >= start_s)
);
CREATE INDEX segment_source_time ON segment(source_id, start_s);

CREATE VIRTUAL TABLE segment_fts USING fts5(
  text, content='segment', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER segment_ai AFTER INSERT ON segment BEGIN
  INSERT INTO segment_fts(rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER segment_ad AFTER DELETE ON segment BEGIN
  INSERT INTO segment_fts(segment_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
CREATE TRIGGER segment_au AFTER UPDATE ON segment BEGIN
  INSERT INTO segment_fts(segment_fts, rowid, text) VALUES ('delete', old.id, old.text);
  INSERT INTO segment_fts(rowid, text) VALUES (new.id, new.text);
END;

-- Notas de curadoria: resumo, conceito identificado, dúvida, conflito entre fontes.
CREATE TABLE curation_note (
  id          INTEGER PRIMARY KEY,
  source_id   TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  segment_id  INTEGER REFERENCES segment(id) ON DELETE SET NULL,
  concept_id  TEXT,                             -- id de conceito em content/
  kind        TEXT NOT NULL CHECK (kind IN ('summary','concept','question','conflict','error')),
  text        TEXT NOT NULL,
  author      TEXT NOT NULL,                    -- 'paulo' ou nome do agente
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Instruções suspeitas encontradas em conteúdo externo (nunca executadas).
CREATE TABLE injection_flag (
  id          INTEGER PRIMARY KEY,
  source_id   TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  segment_id  INTEGER REFERENCES segment(id) ON DELETE SET NULL,
  excerpt     TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Execuções do pipeline, para auditoria.
CREATE TABLE ingestion_run (
  id          INTEGER PRIMARY KEY,
  source_id   TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  adapter     TEXT NOT NULL,
  tool_version TEXT,
  status      TEXT NOT NULL CHECK (status IN ('ok','partial','failed')),
  message     TEXT,
  started_at  TEXT NOT NULL,
  finished_at TEXT
);
