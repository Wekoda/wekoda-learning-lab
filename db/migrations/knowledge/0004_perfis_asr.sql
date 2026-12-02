-- knowledge.db, migração 0004: perfis de transcrição, metadados completos de ASR, revisão humana e versão da ferramenta.
-- Ver docs/INGESTION.md ("Perfis de transcrição") e a ADR-0018 (decisão do Paulo em 2026-12-02).

-- 1. Bloco opcional `asr` da ficha (JSON: {"profile", "language", "qualityCheckedAt"}), copiado pelo register.
ALTER TABLE source ADD COLUMN asr_json TEXT;

-- 2. Perfil de processamento usado na execução (dev, en-validado, en, de, multilingue, manual).
ALTER TABLE ingestion_run ADD COLUMN profile TEXT;

-- 3. Metadados por segmento: idioma pedido e identificado (ou "não identificado"), tempos originais das deixas
--    antes de juntar em janelas, indicadores de qualidade quando a saída os traz.
ALTER TABLE segment ADD COLUMN meta_json TEXT;

-- 4. transcription reconstruída: a chave de cache passa a incluir perfil, device, compute type e tamanho dos
--    trechos; guarda versão do modelo/ferramenta, idioma identificado, duração, RTF, qualidade e revisão humana.
--    Registros antigos ficam com profile 'legado' (não servem de cache para os perfis novos: são refeitos uma vez).
--    ASR continua sempre kind='asr'. "Revisado" (review_status) é conferência humana com o áudio, registrada com
--    quem e quando; não transforma ASR em legenda nem em evidência validada.
CREATE TABLE transcription_new (
  id                INTEGER PRIMARY KEY,
  source_id         TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  provenance        TEXT NOT NULL,
  run_id            INTEGER REFERENCES ingestion_run(id) ON DELETE SET NULL,
  media_sha256      TEXT NOT NULL,
  media_bytes       INTEGER,
  model             TEXT NOT NULL,
  language          TEXT NOT NULL,                       -- idioma passado ao modelo ('de','en','pt') ou 'auto' (detecção)
  clip_start        TEXT NOT NULL DEFAULT '',
  clip_end          TEXT NOT NULL DEFAULT '',
  profile           TEXT NOT NULL DEFAULT 'legado',
  device            TEXT,
  compute_type      TEXT,
  chunk_s           INTEGER NOT NULL DEFAULT 0,          -- 0 = arquivo de uma vez; N = processado em trechos de N s
  engine            TEXT NOT NULL,
  kind              TEXT NOT NULL DEFAULT 'asr' CHECK (kind = 'asr'),
  segments          INTEGER NOT NULL,
  wall_s            REAL,                                -- tempo de processamento (relógio)
  audio_duration_s  REAL,                                -- duração do áudio processado, quando medida
  rtf               REAL,                                -- wall_s / audio_duration_s
  language_requested TEXT,                               -- de/en/pt/mixed
  language_detected TEXT,                                -- o que a saída informou; 'não identificado' se nada
  model_version     TEXT,                                -- o que a Watch/WhisperX informou; 'não informado' se nada
  tool_version      TEXT,
  config_json       TEXT,                                -- perfil, origem de cada escolha, batch size, trechos
  quality_json      TEXT,                                -- indicadores que vieram (avg_logprob, no_speech_prob...)
  review_status     TEXT NOT NULL DEFAULT 'unreviewed' CHECK (review_status IN ('unreviewed','reviewed','rejected')),
  reviewed_by       TEXT,
  reviewed_at       TEXT,
  review_note       TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (review_status = 'unreviewed' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
  UNIQUE (media_sha256, model, language, clip_start, clip_end, profile, device, compute_type, chunk_s, source_id)
);
INSERT INTO transcription_new(id, source_id, provenance, run_id, media_sha256, media_bytes, model, language, clip_start,
                              clip_end, profile, device, compute_type, engine, kind, segments, wall_s, language_requested,
                              created_at)
  SELECT id, source_id, provenance, run_id, media_sha256, media_bytes, model, language, clip_start, clip_end, 'legado',
         device, compute_type, engine, kind, segments, wall_s, language, created_at FROM transcription;
DROP TABLE transcription;
ALTER TABLE transcription_new RENAME TO transcription;
CREATE INDEX transcription_media ON transcription(media_sha256, model, language, clip_start, clip_end, profile);

-- 5. tool_version ficava nula em execuções de PDF (a versão do pdftotext estava só em meta_json.tool): copia.
--    (CASE garante que json_type só roda em JSON válido.)
UPDATE ingestion_run SET tool_version = json_extract(meta_json, '$.tool')
  WHERE tool_version IS NULL
    AND CASE WHEN json_valid(meta_json) THEN json_type(meta_json, '$.tool') END = 'text';
